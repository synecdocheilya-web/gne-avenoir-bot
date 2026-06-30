const { createClient } = require('@supabase/supabase-js');

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);

const TABLE = 'intercompany_ledger';

async function insertEntry({ userId, userName, type, affectsBalance, direction, currency, amount, comment }) {
  const { data, error } = await supabase
    .from(TABLE)
    .insert({
      user_id: userId,
      user_name: userName,
      type,
      affects_balance: affectsBalance,
      direction,
      currency,
      amount,
      comment: comment || null,
    })
    .select()
    .single();

  if (error) throw error;
  return data;
}

// Баланс по каждой валюте: положительное число = GNE должен AVENOIR,
// отрицательное = AVENOIR должен GNE
async function getBalance() {
  const { data, error } = await supabase
    .from(TABLE)
    .select('currency, amount, direction')
    .eq('affects_balance', true)
    .eq('deleted', false);

  if (error) throw error;

  const balance = { KZT: 0, USD: 0, KRW: 0 };
  for (const row of data) {
    const sign = row.direction === 'to_gne' ? 1 : -1;
    balance[row.currency] = (balance[row.currency] || 0) + sign * Number(row.amount);
  }
  return balance;
}

async function getHistory(limit = 10) {
  const { data, error } = await supabase
    .from(TABLE)
    .select('*')
    .eq('deleted', false)
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) throw error;
  return data;
}

async function getLastEntry() {
  const { data, error } = await supabase
    .from(TABLE)
    .select('*')
    .eq('deleted', false)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw error;
  return data;
}

async function softDeleteEntry(id) {
  const { error } = await supabase
    .from(TABLE)
    .update({ deleted: true })
    .eq('id', id);

  if (error) throw error;
}

module.exports = {
  insertEntry,
  getBalance,
  getHistory,
  getLastEntry,
  softDeleteEntry,
};
