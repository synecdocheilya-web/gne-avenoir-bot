require('dotenv').config();
const { Telegraf, Markup } = require('telegraf');
const db = require('./db');
const { formatBalance, formatHistory, formatHistoryEntry, TYPE_LABELS } = require('./format');

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const ALLOWED_USER_IDS = (process.env.ALLOWED_USER_IDS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)
  .map(Number);

if (!BOT_TOKEN) {
  console.error('TELEGRAM_BOT_TOKEN не задан в .env');
  process.exit(1);
}

const bot = new Telegraf(BOT_TOKEN);

// ---- доступ только для своих ----
bot.use((ctx, next) => {
  const id = ctx.from && ctx.from.id;
  if (!id || (ALLOWED_USER_IDS.length && !ALLOWED_USER_IDS.includes(id))) {
    if (ctx.from) console.log(`Отказано в доступе: ${ctx.from.id} (${ctx.from.username || ctx.from.first_name})`);
    return ctx.reply ? ctx.reply('У вас нет доступа к этому боту.') : undefined;
  }
  return next();
});

// ---- in-memory состояние диалога добавления записи, по user id ----
const sessions = new Map();

function resetSession(userId) {
  sessions.set(userId, { stage: 'idle' });
}

function getSession(userId) {
  if (!sessions.has(userId)) resetSession(userId);
  return sessions.get(userId);
}

// ---- клавиатуры ----
const mainKeyboard = Markup.keyboard([
  ['➕ Добавить'],
  ['💰 Баланс', '📜 История'],
  ['↩️ Отменить последнюю'],
]).resize();

function typeKeyboard() {
  return Markup.inlineKeyboard([
    [Markup.button.callback(TYPE_LABELS.courier, 'type:courier')],
    [Markup.button.callback(TYPE_LABELS.expense, 'type:expense')],
    [Markup.button.callback(TYPE_LABELS.transfer_to_gne, 'type:transfer_to_gne')],
    [Markup.button.callback(TYPE_LABELS.transfer_from_gne, 'type:transfer_from_gne')],
  ]);
}

function currencyKeyboard() {
  return Markup.inlineKeyboard([
    [
      Markup.button.callback('🇰🇿 KZT', 'currency:KZT'),
      Markup.button.callback('🇺🇸 USD', 'currency:USD'),
      Markup.button.callback('🇰🇷 KRW', 'currency:KRW'),
    ],
  ]);
}

function commentKeyboard() {
  return Markup.inlineKeyboard([[Markup.button.callback('Пропустить', 'comment:skip')]]);
}

function confirmKeyboard() {
  return Markup.inlineKeyboard([
    [Markup.button.callback('✅ Сохранить', 'confirm:yes'), Markup.button.callback('❌ Отмена', 'confirm:no')],
  ]);
}

function summaryText(s) {
  const lines = [
    'Проверь и подтверди:',
    '',
    `Тип: ${TYPE_LABELS[s.type]}`,
    `Влияет на баланс с GNE: ${s.affectsBalance ? 'да' : 'нет'}`,
    `Сумма: ${s.amount} ${s.currency}`,
    `Комментарий: ${s.comment || '—'}`,
  ];
  return lines.join('\n');
}

function parseAmount(text) {
  const cleaned = text.replace(/[\s_]/g, '').replace(/,/g, '');
  const value = parseFloat(cleaned);
  if (Number.isNaN(value) || value <= 0) return null;
  return value;
}

function userLabel(ctx) {
  return ctx.from.username ? `@${ctx.from.username}` : ctx.from.first_name;
}

// ---- команды / кнопки главного меню ----
bot.start((ctx) => {
  resetSession(ctx.from.id);
  return ctx.reply(
    'Бот учёта взаиморасчётов AVENOIR ↔ GNE.\n\nИспользуй кнопки ниже.',
    mainKeyboard
  );
});

bot.hears('➕ Добавить', startAdd);
bot.command('add', startAdd);

function startAdd(ctx) {
  resetSession(ctx.from.id);
  const s = getSession(ctx.from.id);
  s.stage = 'awaiting_type';
  return ctx.reply('Выбери тип операции:', typeKeyboard());
}

bot.hears('💰 Баланс', showBalance);
bot.command('balance', showBalance);

async function showBalance(ctx) {
  const balance = await db.getBalance();
  return ctx.reply(formatBalance(balance));
}

bot.hears('📜 История', showHistory);
bot.command('history', showHistory);

async function showHistory(ctx) {
  const entries = await db.getHistory(10);
  return ctx.reply(formatHistory(entries));
}

bot.hears('↩️ Отменить последнюю', undoLast);
bot.command('undo', undoLast);

async function undoLast(ctx) {
  const entry = await db.getLastEntry();
  if (!entry) return ctx.reply('История пуста, отменять нечего.');
  return ctx.reply(
    `Удалить эту запись?\n\n${formatHistoryEntry(entry)}`,
    Markup.inlineKeyboard([
      [
        Markup.button.callback('✅ Да, удалить', `undo:${entry.id}`),
        Markup.button.callback('❌ Нет', 'undo:cancel'),
      ],
    ])
  );
}

bot.command('cancel', (ctx) => {
  resetSession(ctx.from.id);
  return ctx.reply('Окей, отменил.', mainKeyboard);
});

// ---- callback-кнопки ----
bot.action(/type:(.+)/, async (ctx) => {
  const s = getSession(ctx.from.id);
  if (s.stage !== 'awaiting_type') return ctx.answerCbQuery();
  const type = ctx.match[1];
  s.type = type;
  await ctx.answerCbQuery();

  if (type === 'courier' || type === 'expense') {
    s.affectsBalance = false;
    s.direction = null;
  } else if (type === 'transfer_to_gne') {
    s.affectsBalance = true;
    s.direction = 'to_gne';
  } else if (type === 'transfer_from_gne') {
    s.affectsBalance = true;
    s.direction = 'from_gne';
  }
  s.stage = 'awaiting_currency';
  await ctx.editMessageText(`Тип: ${TYPE_LABELS[type]}`);
  return ctx.reply('Валюта:', currencyKeyboard());
});

bot.action(/currency:(KZT|USD|KRW)/, async (ctx) => {
  const s = getSession(ctx.from.id);
  if (s.stage !== 'awaiting_currency') return ctx.answerCbQuery();
  s.currency = ctx.match[1];
  s.stage = 'awaiting_amount';
  await ctx.answerCbQuery();
  await ctx.editMessageText(`Валюта: ${s.currency}`);
  return ctx.reply('Введи сумму (просто число, например 500000):');
});

bot.action('comment:skip', async (ctx) => {
  const s = getSession(ctx.from.id);
  if (s.stage !== 'awaiting_comment') return ctx.answerCbQuery();
  s.comment = null;
  s.stage = 'awaiting_confirm';
  await ctx.answerCbQuery();
  await ctx.editMessageText('Комментарий: —');
  return ctx.reply(summaryText(s), confirmKeyboard());
});

bot.action('confirm:yes', async (ctx) => {
  const s = getSession(ctx.from.id);
  if (s.stage !== 'awaiting_confirm') return ctx.answerCbQuery();
  await ctx.answerCbQuery();

  try {
    await db.insertEntry({
      userId: ctx.from.id,
      userName: userLabel(ctx),
      type: s.type,
      affectsBalance: s.affectsBalance,
      direction: s.direction,
      currency: s.currency,
      amount: s.amount,
      comment: s.comment,
    });
    const balance = await db.getBalance();
    await ctx.editMessageText('Сохранено ✅');
    await ctx.reply(formatBalance(balance), mainKeyboard);
  } catch (err) {
    console.error(err);
    await ctx.reply('Ошибка при сохранении, попробуй ещё раз.');
  }
  resetSession(ctx.from.id);
});

bot.action('confirm:no', async (ctx) => {
  const s = getSession(ctx.from.id);
  if (s.stage !== 'awaiting_confirm') return ctx.answerCbQuery();
  await ctx.answerCbQuery();
  await ctx.editMessageText('Отменено ❌');
  resetSession(ctx.from.id);
});

bot.action(/undo:(.+)/, async (ctx) => {
  const value = ctx.match[1];
  await ctx.answerCbQuery();
  if (value === 'cancel') {
    return ctx.editMessageText('Окей, не трогаю.');
  }
  try {
    await db.softDeleteEntry(Number(value));
    const balance = await db.getBalance();
    await ctx.editMessageText('Запись удалена 🗑');
    await ctx.reply(formatBalance(balance), mainKeyboard);
  } catch (err) {
    console.error(err);
    await ctx.reply('Не получилось удалить, попробуй ещё раз.');
  }
});

// ---- текстовые сообщения: сумма / комментарий внутри сценария ----
bot.on('text', async (ctx, next) => {
  const s = getSession(ctx.from.id);
  const text = ctx.message.text.trim();

  if (s.stage === 'awaiting_amount') {
    const amount = parseAmount(text);
    if (amount === null) {
      return ctx.reply('Не понял сумму, введи просто число, например 500000');
    }
    s.amount = amount;
    s.stage = 'awaiting_comment';
    return ctx.reply('Комментарий (например "аванс товар Корея" или имя клиента), или нажми "Пропустить":', commentKeyboard());
  }

  if (s.stage === 'awaiting_comment') {
    s.comment = text;
    s.stage = 'awaiting_confirm';
    return ctx.reply(summaryText(s), confirmKeyboard());
  }

  return next();
});

bot.launch().then(() => console.log('Бот запущен'));

process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));
