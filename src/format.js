const TYPE_LABELS = {
  courier: '🚚 Курьер',
  expense: '💸 Расход Avenoir (другое)',
  transfer_to_gne: '➡️ Отправили в GNE',
  transfer_from_gne: '⬅️ Получили от GNE',
};

const CURRENCY_FLAGS = {
  KZT: '🇰🇿',
  USD: '🇺🇸',
  KRW: '🇰🇷',
};

function formatAmount(amount) {
  return Number(amount).toLocaleString('ru-RU');
}

function formatBalanceLine(currency, value) {
  const flag = CURRENCY_FLAGS[currency] || '';
  if (Math.abs(value) < 0.01) {
    return `${flag} ${currency}: 0`;
  }
  if (value > 0) {
    return `${flag} ${currency}: GNE должен AVENOIR ${formatAmount(value)}`;
  }
  return `${flag} ${currency}: AVENOIR должен GNE ${formatAmount(Math.abs(value))}`;
}

function formatBalance(balance) {
  const lines = ['💰 Баланс GNE ↔ AVENOIR:', ''];
  for (const currency of ['KZT', 'USD', 'KRW']) {
    lines.push(formatBalanceLine(currency, balance[currency] || 0));
  }
  return lines.join('\n');
}

function formatHistoryEntry(entry) {
  const date = new Date(entry.created_at).toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
  const label = TYPE_LABELS[entry.type] || entry.type;
  const balanceMark = entry.affects_balance ? '⚖️' : '';
  const comment = entry.comment ? ` — ${entry.comment}` : '';
  const who = entry.user_name ? ` (${entry.user_name})` : '';
  return `${date} ${label} ${balanceMark}\n${formatAmount(entry.amount)} ${entry.currency}${comment}${who}`;
}

function formatHistory(entries) {
  if (!entries.length) return 'Записей пока нет.';
  return entries.map(formatHistoryEntry).join('\n\n');
}

module.exports = {
  TYPE_LABELS,
  formatAmount,
  formatBalance,
  formatHistory,
  formatHistoryEntry,
};
