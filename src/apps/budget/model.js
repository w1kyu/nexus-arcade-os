// @ts-check
// Budget model: account balances, monthly category spending & budget tracking,
// expense splitting ("who owes whom"), and CSV import/export.

import { guardFormula, parseCsv, unguardFormula } from '../../ui/csv.js';

const CSV_HEADER = 'date,type,category,amount,note';

/** The export also has the accounts (by id). Files without these columns come from older versions. */
const ACCOUNT_COLS = 'accountId,targetAccountId';

/**
 * @typedef {'bank' | 'cash' | 'savings' | 'credit'} AccountType
 * @typedef {'income' | 'expense' | 'transfer'} TransactionType
 */

/**
 * @typedef {object} Account
 * @property {string} id
 * @property {string} name
 * @property {AccountType} type
 * @property {number} initialBalance
 * @property {string} currency           e.g. 'EUR', 'USD'
 * @property {string} [color]
 */

/**
 * @typedef {object} Transaction
 * @property {string} id
 * @property {string} accountId
 * @property {string} [targetAccountId]  for transfer
 * @property {TransactionType} type
 * @property {number} amount             positive number (in cents or float, e.g. 12.50)
 * @property {string} category           e.g. 'Groceries', 'Rent', 'Salary', 'Leisure'
 * @property {string} date               'YYYY-MM-DD'
 * @property {string} [note]
 * @property {string[]} [tags]
 * @property {boolean} [isRecurring]
 * @property {'monthly' | 'yearly'} [recurringFreq]
 * @property {number} createdAt
 */

/**
 * @typedef {object} CategoryBudget
 * @property {string} id                 category name
 * @property {string} category
 * @property {number} monthlyLimit
 */

/**
 * @typedef {object} SavingsGoal
 * @property {string} id
 * @property {string} name
 * @property {number} targetAmount
 * @property {number} currentAmount
 * @property {string} [targetDate]       'YYYY-MM-DD'
 * @property {string} [color]
 */

/**
 * Formats a monetary value using Intl.NumberFormat.
 * @param {number} amount
 * @param {string} [currency]
 * @param {string} [locale]
 * @returns {string}
 */
export function formatCurrency(amount, currency = 'EUR', locale = 'de-DE') {
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
    }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}

/**
 * Computes balances for all accounts and total net worth.
 * @param {Account[]} accounts
 * @param {Transaction[]} transactions
 * @returns {{ balances: Record<string, number>, netWorth: number }}
 */
export function computeAccountBalances(accounts, transactions) {
  /** @type {Record<string, number>} */
  const balances = {};
  for (const acc of accounts) {
    balances[acc.id] = acc.initialBalance || 0;
  }

  for (const t of transactions) {
    if (t.type === 'income') {
      if (balances[t.accountId] !== undefined) balances[t.accountId] += t.amount;
    } else if (t.type === 'expense') {
      if (balances[t.accountId] !== undefined) balances[t.accountId] -= t.amount;
    } else if (t.type === 'transfer' && t.targetAccountId) {
      if (balances[t.accountId] !== undefined) balances[t.accountId] -= t.amount;
      if (balances[t.targetAccountId] !== undefined) balances[t.targetAccountId] += t.amount;
    }
  }

  let netWorth = 0;
  for (const b of Object.values(balances)) {
    netWorth += b;
  }

  return { balances, netWorth };
}

/**
 * Computes category spending, total income, total expenses, and balance for a month.
 * @param {Transaction[]} transactions
 * @param {string} monthStr 'YYYY-MM'
 * @returns {{
 *   byCategory: Record<string, number>,
 *   totalIncome: number,
 *   totalExpenses: number,
 *   netBalance: number
 * }}
 */
export function computeMonthlySpending(transactions, monthStr) {
  /** @type {Record<string, number>} */
  const byCategory = {};
  let totalIncome = 0;
  let totalExpenses = 0;

  for (const t of transactions) {
    if (!t.date.startsWith(monthStr)) continue;

    if (t.type === 'expense') {
      const cat = t.category || 'Other';
      byCategory[cat] = (byCategory[cat] || 0) + t.amount;
      totalExpenses += t.amount;
    } else if (t.type === 'income') {
      totalIncome += t.amount;
    }
  }

  return {
    byCategory,
    totalIncome,
    totalExpenses,
    netBalance: totalIncome - totalExpenses,
  };
}

/**
 * Compares actual spending against category budgets.
 * @param {CategoryBudget[]} budgets
 * @param {Record<string, number>} spendingByCategory
 * @returns {Array<{ category: string, limit: number, spent: number, percent: number, isOver: boolean }>}
 */
export function computeBudgetProgress(budgets, spendingByCategory) {
  return budgets.map((b) => {
    const spent = spendingByCategory[b.category] || 0;
    const percent = b.monthlyLimit > 0 ? Math.round((spent / b.monthlyLimit) * 100) : 0;
    return {
      category: b.category,
      limit: b.monthlyLimit,
      spent,
      percent,
      isOver: spent > b.monthlyLimit,
    };
  });
}

/**
 * "Who owes whom" expense splitting algorithm.
 * Takes individual payments made for a shared activity and settles debts with minimal transactions.
 * @param {Array<{ person: string, paid: number }>} payments
 * @param {string[]} participants
 * @returns {Array<{ from: string, to: string, amount: number }>}
 */
export function computeExpenseSplit(payments, participants) {
  if (participants.length === 0) return [];

  // Calculate total spent
  let totalPaid = 0;
  /** @type {Record<string, number>} */
  const paidMap = {};
  for (const p of participants) paidMap[p] = 0;

  for (const item of payments) {
    paidMap[item.person] = (paidMap[item.person] || 0) + item.paid;
    totalPaid += item.paid;
  }

  const sharePerPerson = totalPaid / participants.length;

  // Net balances: positive means they should receive, negative means they owe
  const debtors = [];
  const creditors = [];

  for (const p of participants) {
    const diff = Number(((paidMap[p] || 0) - sharePerPerson).toFixed(2));
    if (diff < -0.009) {
      debtors.push({ person: p, amount: -diff });
    } else if (diff > 0.009) {
      creditors.push({ person: p, amount: diff });
    }
  }

  /** @type {Array<{ from: string, to: string, amount: number }>} */
  const settlements = [];

  let dIdx = 0;
  let cIdx = 0;

  while (dIdx < debtors.length && cIdx < creditors.length) {
    const debtor = debtors[dIdx];
    const creditor = creditors[cIdx];
    const amountToSettle = Math.min(debtor.amount, creditor.amount);

    settlements.push({
      from: debtor.person,
      to: creditor.person,
      amount: Number(amountToSettle.toFixed(2)),
    });

    debtor.amount -= amountToSettle;
    creditor.amount -= amountToSettle;

    if (debtor.amount <= 0.009) dIdx++;
    if (creditor.amount <= 0.009) cIdx++;
  }

  return settlements;
}

/**
 * Parses bank CSV lines with custom column mapping.
 * @param {string} csvText
 * @param {{
 *   dateCol: number,
 *   amountCol: number,
 *   descCol: number,
 *   categoryCol?: number,
 *   delimiter?: string,
 *   hasHeader?: boolean
 * }} mapping
 * @param {string} accountId  for the rows that name no known account
 * @param {string[]} [knownIds]  the ids of all accounts
 * @returns {Transaction[]}
 */
export function parseTransactionsCsv(csvText, mapping, accountId, knownIds = []) {
  const firstLine = csvText.split('\n', 1)[0];
  const rows = parseCsv(csvText, mapping.delimiter || (firstLine.includes(';') ? ';' : ','));
  // Our own export says what each column is, and the type: its amounts have no sign.
  const own = [CSV_HEADER, `${CSV_HEADER},${ACCOUNT_COLS}`].includes(rows[0]?.join());
  const cols = own ? { dateCol: 0, categoryCol: 2, amountCol: 3, descCol: 4 } : mapping;
  const result = [];

  for (const row of mapping.hasHeader !== false ? rows.slice(1) : rows) {
    const field = (/** @type {number | undefined} */ col) => (col === undefined ? '' : (row[col] ?? '').trim());
    const amount = own ? Number(field(3)) : parseAmount(field(cols.amountCol));
    const date = parseDate(field(cols.dateCol));
    if (!amount || !date) continue;

    const ownType = ['expense', 'transfer'].includes(field(1)) ? field(1) : 'income';
    const [source, target] = own ? [field(5), field(6)].map((id) => knownIds.includes(id) && id) : [];
    const text = (/** @type {number | undefined} */ col) => (own ? unguardFormula(field(col)) : field(col));
    result.push({
      id: crypto.randomUUID(),
      accountId: source || accountId,
      // A transfer moves money only when both of its accounts are here.
      targetAccountId: (source && target) || undefined,
      type: /** @type {TransactionType} */ (own ? ownType : amount < 0 ? 'expense' : 'income'),
      amount: Math.abs(amount),
      category: text(cols.categoryCol) || 'Uncategorized',
      date,
      note: text(cols.descCol),
      createdAt: Date.now(),
    });
  }

  return result;
}

/**
 * Reads an amount in German or English notation: "1.234,56 €", "-1,234.56", "12,5".
 * @param {string} text
 * @returns {number} NaN when it is no amount
 */
export function parseAmount(text) {
  const t = text.replace(/[^\d.,+-]/g, '');
  const decimal = Math.max(t.lastIndexOf(','), t.lastIndexOf('.'));
  // Thousands and not cents: a mark that comes more than once ("1.234.567"), or three digits after it ("1.500").
  const isThousands = (decimal >= 0 && t.indexOf(t[decimal]) !== decimal) || /^[+-]?[1-9]\d{0,2}[.,]\d{3}$/.test(t);
  const whole = (decimal < 0 || isThousands ? t : t.slice(0, decimal)).replace(/[.,]/g, '');
  return /\d/.test(t) ? Number(decimal < 0 || isThousands ? whole : `${whole}.${t.slice(decimal + 1)}`) : NaN;
}

/**
 * @param {string} text  'YYYY-MM-DD', 'DD.MM.YYYY' or 'DD.MM.YY'
 * @returns {string} 'YYYY-MM-DD', or '' when it is no date
 */
function parseDate(text) {
  if (/^\d{4}-\d{2}-\d{2}/.test(text)) return text.slice(0, 10);
  const [, d, m, y] = /^(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})$/.exec(text) ?? [];
  return y ? `${y.padStart(4, '20')}-${m.padStart(2, '0')}-${d.padStart(2, '0')}` : '';
}

/**
 * Serializes transactions to CSV.
 * @param {Transaction[]} transactions
 * @returns {string}
 */
export function exportTransactionsCsv(transactions) {
  const rows = transactions.map(
    (t) =>
      `"${t.date}","${t.type}","${guardFormula(t.category).replace(/"/g, '""')}",${t.amount},"${guardFormula(t.note || '').replace(/"/g, '""')}",${t.accountId},${t.targetAccountId ?? ''}`,
  );
  return [`${CSV_HEADER},${ACCOUNT_COLS}`, ...rows].join('\n');
}
