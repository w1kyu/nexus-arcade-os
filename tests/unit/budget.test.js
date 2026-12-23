import { describe, expect, it } from 'vitest';
import {
  computeAccountBalances,
  computeBudgetProgress,
  computeExpenseSplit,
  computeMonthlySpending,
  exportTransactionsCsv,
  formatCurrency,
  parseAmount,
  parseTransactionsCsv,
} from '../../src/apps/budget/model.js';

describe('Budget Model', () => {
  /** @type {import('../../src/apps/budget/model.js').Account[]} */
  const accounts = [
    { id: 'a1', name: 'Girokonto', type: 'bank', initialBalance: 1000, currency: 'EUR' },
    { id: 'a2', name: 'Cash', type: 'cash', initialBalance: 100, currency: 'EUR' },
  ];

  /** @type {import('../../src/apps/budget/model.js').Transaction[]} */
  const transactions = [
    { id: 't1', accountId: 'a1', type: 'income', amount: 800, category: 'Salary', date: '2026-11-01', createdAt: 1 },
    { id: 't2', accountId: 'a1', type: 'expense', amount: 50, category: 'Groceries', date: '2026-11-02', createdAt: 1 },
    {
      id: 't3',
      accountId: 'a1',
      targetAccountId: 'a2',
      type: 'transfer',
      amount: 50,
      category: 'Transfer',
      date: '2026-11-03',
      createdAt: 1,
    },
  ];

  it('computes account balances and total net worth correctly', () => {
    const { balances, netWorth } = computeAccountBalances(accounts, transactions);
    // Girokonto: 1000 + 800 - 50 - 50 = 1700
    expect(balances.a1).toBe(1700);
    // Cash: 100 + 50 = 150
    expect(balances.a2).toBe(150);
    // Net worth: 1700 + 150 = 1850
    expect(netWorth).toBe(1850);
  });

  it('computes monthly spending and category breakdown', () => {
    const summary = computeMonthlySpending(transactions, '2026-11');
    expect(summary.totalIncome).toBe(800);
    expect(summary.totalExpenses).toBe(50);
    expect(summary.netBalance).toBe(750);
    expect(summary.byCategory.Groceries).toBe(50);
  });

  it('tracks budget progress and over-budget states', () => {
    /** @type {import('../../src/apps/budget/model.js').CategoryBudget[]} */
    const budgets = [
      { id: 'b1', category: 'Groceries', monthlyLimit: 40 }, // spent 50 -> over budget
      { id: 'b2', category: 'Leisure', monthlyLimit: 100 }, // spent 0 -> 0%
    ];
    const progress = computeBudgetProgress(budgets, { Groceries: 50 });
    expect(progress[0].isOver).toBe(true);
    expect(progress[0].percent).toBe(125);
    expect(progress[1].isOver).toBe(false);
    expect(progress[1].percent).toBe(0);
  });

  it('splits group expenses with minimal settlement transactions', () => {
    // Alice paid 60 for dinner for Alice, Bob, and Carol (20 each)
    const payments = [{ person: 'Alice', paid: 60 }];
    const settlements = computeExpenseSplit(payments, ['Alice', 'Bob', 'Carol']);
    expect(settlements.length).toBe(2);
    // Bob owes Alice 20, Carol owes Alice 20
    const bob = settlements.find((s) => s.from === 'Bob');
    const carol = settlements.find((s) => s.from === 'Carol');
    expect(bob?.to).toBe('Alice');
    expect(bob?.amount).toBe(20);
    expect(carol?.to).toBe('Alice');
    expect(carol?.amount).toBe(20);
  });

  it('parses CSV bank statements and exports to CSV', () => {
    const bankCsv = `Datum;Betrag;Verwendungszweck\n05.11.2026;-34,50;Supermarkt\n06.11.2026;500,00;Stipendium`;
    const parsed = parseTransactionsCsv(bankCsv, { dateCol: 0, amountCol: 1, descCol: 2, delimiter: ';' }, 'a1');
    expect(parsed.length).toBe(2);
    expect(parsed[0].type).toBe('expense');
    expect(parsed[0].amount).toBe(34.5);
    expect(parsed[0].date).toBe('2026-11-05');
    expect(parsed[0].note).toBe('Supermarkt');

    expect(parsed[1].type).toBe('income');
    expect(parsed[1].amount).toBe(500);

    const exported = exportTransactionsCsv(parsed);
    expect(exported).toContain('2026-11-05');
    expect(exported).toContain('34.5');
  });

  it('reads quoted fields, thousands and short dates, and its own export', () => {
    const bankCsv = [
      '"Datum";"Betrag";"Text"',
      '"05.11.26";"-1.234,56 €";"Miete; November"',
      '"06.11.2026";"1.500,00";"Sagt ""Hallo"" "',
      '"kein Datum";"5,00";"x"',
    ].join('\r\n');
    const cols = { dateCol: 0, amountCol: 1, descCol: 2 };
    const parsed = parseTransactionsCsv(bankCsv, cols, 'a1');
    expect(parsed).toMatchObject([
      { type: 'expense', amount: 1234.56, date: '2026-11-05', note: 'Miete; November' },
      { type: 'income', amount: 1500, date: '2026-11-06', note: 'Sagt "Hallo"' },
    ]);

    const same = parsed.map(({ type, amount, category, date, note }) => ({ type, amount, category, date, note }));
    expect(parseTransactionsCsv(exportTransactionsCsv(parsed), cols, 'a1')).toMatchObject(same);

    expect(['12,50', '1,234.56', '1.234.567', '1.500', '0.125', 'abc'].map(parseAmount)).toEqual([
      12.5,
      1234.56,
      1234567,
      1500,
      0.125,
      NaN,
    ]);
  });

  it('reads transfers and the accounts back from its own export', () => {
    const cols = { dateCol: 0, amountCol: 1, descCol: 2 };
    const csv = exportTransactionsCsv(transactions);
    const read = (/** @type {string} */ text, /** @type {string[]} */ ...ids) =>
      parseTransactionsCsv(text, cols, ids[0], ids).map((t) => [t.type, t.accountId, t.targetAccountId]);
    expect(read(csv, 'a2', 'a1')).toEqual([
      ['income', 'a1', undefined],
      ['expense', 'a1', undefined],
      ['transfer', 'a1', 'a2'],
    ]);
    // Unknown accounts, or a file from before the account columns: the chosen account, and no money moves.
    expect(read(csv, 'new', 'a2')[2]).toEqual(['transfer', 'new', undefined]);
    const old = csv.replace(/,[^,]*,[^,]*$/gm, '');
    expect(old).toMatch(/^date,type,category,amount,note\n/);
    expect(read(old, 'a1', 'a2')[2]).toEqual(['transfer', 'a1', undefined]);
  });

  it('formats currency correctly via Intl', () => {
    const formatted = formatCurrency(42.5, 'EUR', 'en-US');
    expect(formatted).toContain('42.50');
  });
});
