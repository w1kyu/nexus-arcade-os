// @ts-check
// Nexus Budget: personal accounts, transactions, category budgets, reports,
// CSV bank import/export with column mapping, and expense splitting.
import { formatLocalDate } from '../../ui/dates.js';
import { button, h, icon, released, replace, replaceLong } from '../../ui/dom.js';
import { createAppFrame } from '../../ui/frame/app-frame.js';
import { notStored } from '../../ui/import.js';
import { openModal } from '../../ui/overlay.js';
import { createRecordForms } from '../../ui/record-form.js';
import {
  computeAccountBalances,
  computeBudgetProgress,
  computeExpenseSplit,
  computeMonthlySpending,
  exportTransactionsCsv,
  formatCurrency,
  parseAmount,
  parseTransactionsCsv,
} from './model.js';
import './styles.css';

/** @typedef {import('./model.js').Account} Account */
/** @typedef {import('./model.js').Transaction} Transaction */
/** @typedef {import('./model.js').CategoryBudget} CategoryBudget */

/**
 * An expense without a category is stored with one of two fixed names; the user sees them in their language.
 * @param {{ i18n: { t: (key: string) => string } }} ctx @param {string} name
 */
const categoryName = (ctx, name) =>
  name === 'Uncategorized' ? ctx.i18n.t('uncategorized') : name === 'Other' ? ctx.i18n.t('categoryOther') : name;

/**
 * Terminal command handler: `budget [balance | summary | add <amount> <category>]`.
 * @type {Record<string, (ctx: import('../../kernel/types').HeadlessContext, io: import('../../kernel/types').TerminalIo) => Promise<number>>}
 */
export const terminal = {
  async budget(ctx, io) {
    const accCol = /** @type {import('../../kernel/types').Collection<Account>} */ (ctx.storage.collection('accounts'));
    const transCol = /** @type {import('../../kernel/types').Collection<Transaction>} */ (
      ctx.storage.collection('transactions')
    );
    const accounts = await accCol.all();
    const transactions = await transCol.all();
    const sub = io.args[0] ?? 'balance';

    if (sub === 'balance') {
      const { balances, netWorth } = computeAccountBalances(accounts, transactions);
      io.out(`${ctx.i18n.t('cli.overview')}\n`);
      io.out(`${ctx.i18n.t('cli.netWorth', { amount: formatCurrency(netWorth) })}\n\n`);
      for (const a of accounts) {
        io.out(
          `• ${a.name} (${ctx.i18n.t(`type${a.type[0].toUpperCase()}${a.type.slice(1)}`)}): ${formatCurrency(balances[a.id] || 0, a.currency)}\n`,
        );
      }
      return 0;
    }

    if (sub === 'summary') {
      const curMonth = formatLocalDate().slice(0, 7);
      const { totalIncome, totalExpenses, netBalance, byCategory } = computeMonthlySpending(transactions, curMonth);
      io.out(`${ctx.i18n.t('cli.summary', { month: curMonth })}\n`);
      io.out(`${ctx.i18n.t('cli.income', { amount: formatCurrency(totalIncome) })}\n`);
      io.out(`${ctx.i18n.t('cli.expenses', { amount: formatCurrency(totalExpenses) })}\n`);
      io.out(`${ctx.i18n.t('cli.balance', { amount: formatCurrency(netBalance) })}\n\n`);
      io.out(`${ctx.i18n.t('cli.byCategory')}\n`);
      for (const [cat, spent] of Object.entries(byCategory)) {
        io.out(`  - ${categoryName(ctx, cat)}: ${formatCurrency(spent)}\n`);
      }
      return 0;
    }

    if (sub === 'add') {
      const amount = parseAmount(io.args[1] ?? '');
      const category = io.args.slice(2).join(' ') || 'Uncategorized';
      if (isNaN(amount) || amount <= 0) {
        io.err('Usage: budget add <amount> <category>\n');
        return 1;
      }
      const primaryAcc = accounts[0];
      if (!primaryAcc) {
        io.err(`${ctx.i18n.t('cli.noAccount')}\n`);
        return 1;
      }
      const today = formatLocalDate();
      await transCol.put({
        id: crypto.randomUUID(),
        accountId: primaryAcc.id,
        type: 'expense',
        amount,
        category,
        date: today,
        createdAt: Date.now(),
      });
      const spent = { amount: formatCurrency(amount), category: categoryName(ctx, category) };
      io.out(`${ctx.i18n.t('cli.added', spent)}\n`);
      return 0;
    }

    io.err(`Unknown subcommand "${sub}". Try: budget [balance | summary | add <amount> <category>]\n`);
    return 1;
  },
};

/** @type {import('../../kernel/types').AppModule['commands']} */
export const commands = {
  'budget.newTransaction': (ctx) =>
    ctx.commands.execute('shell.launchApp', { appId: 'nexus.budget', args: { intent: intent('newTransaction') } }),
  'budget.split': (ctx) =>
    ctx.commands.execute('shell.launchApp', { appId: 'nexus.budget', args: { intent: intent('split') } }),
};

/** An intent also reaches a window that is already open. */
const intent = (/** @type {string} */ action) => ({
  action: 'open',
  type: 'application/x-nexus-budget',
  data: { action },
});

/**
 * @param {HTMLElement} root
 * @param {import('../../kernel/types').AppContext} ctx
 * @param {import('../../kernel/types').LaunchArgs} args
 */
export async function mount(root, ctx, args = {}) {
  const frame = createAppFrame({
    label: ctx.i18n.t('appTitle'),
    locale: () => ctx.i18n.locale,
    sidebar: h('div'),
    content: h('div'),
    bare: true,
  });
  const accountsCol = /** @type {import('../../kernel/types').Collection<Account>} */ (
    ctx.storage.collection('accounts')
  );
  const transCol = /** @type {import('../../kernel/types').Collection<Transaction>} */ (
    ctx.storage.collection('transactions')
  );
  const budgetsCol = /** @type {import('../../kernel/types').Collection<CategoryBudget>} */ (
    ctx.storage.collection('budgets')
  );

  const forms = createRecordForms(ctx, {
    account: { col: accountsCol, open: showAccountModal },
    transaction: {
      col: transCol,
      // Without an account the form cannot open: the draft is dropped like a stored one.
      stored: async ({ id }) => (await transCol.get(id)) || !(await accountsCol.count()),
      open: async (_record, draft) => showTransactionModal(await accountsCol.all(), draft),
    },
    budget: {
      col: budgetsCol,
      open: showBudgetModal,
      stored: async ({ values: [category, limit] }) =>
        (await budgetsCol.get(String(category).trim()))?.monthlyLimit === Number(limit),
    },
    split: { open: (_record, draft) => showSplitModal(draft) },
  });

  /** @type {string | null} */
  let selectedAccountId = null; // null = all
  /** @type {'transactions' | 'budgets' | 'reports'} */
  let currentView = 'transactions';

  const container = h('div', { class: 'nx-budget' });
  replace(root, container);

  const typeName = (/** @type {import('./model.js').AccountType} */ type) =>
    ctx.i18n.t({ bank: 'typeBank', cash: 'typeCash', savings: 'typeSavings', credit: 'typeCredit' }[type]);

  async function render() {
    const accounts = await accountsCol.all();
    const transactions = await transCol.all();
    const budgets = await budgetsCol.all();
    if (await released(container)) return render();
    const curMonth = formatLocalDate().slice(0, 7);
    if (!accounts.some((a) => a.id === selectedAccountId)) selectedAccountId = null;

    const { balances, netWorth } = computeAccountBalances(accounts, transactions);
    const { byCategory, totalIncome, totalExpenses, netBalance } = computeMonthlySpending(transactions, curMonth);
    const budgetProgress = computeBudgetProgress(budgets, byCategory);

    // Toolbar
    const toolbar = h(
      'header',
      { class: 'nx-budget-toolbar' },
      h(
        'div',
        { class: 'nx-budget-toolbar-title' },
        icon('wallet', { size: 18 }),
        h('span', { text: ctx.i18n.t('appTitle') }),
      ),
      h(
        'div',
        { class: 'nx-budget-toolbar-actions' },
        button({
          label: ctx.i18n.t('newTransaction'),
          icon: 'plus',
          variant: 'primary',
          onClick: () => showTransactionModal(accounts),
        }),
        button({
          label: ctx.i18n.t('splitExpenses'),
          icon: 'users',
          onClick: () => showSplitModal(),
        }),
        button({
          label: ctx.i18n.t('csvImport'),
          icon: 'download',
          onClick: () => showCsvImportModal(accounts),
        }),
        button({
          label: ctx.i18n.t('csvExport'),
          icon: 'upload',
          onClick: () => {
            const csv = exportTransactionsCsv(transactions);
            const blob = new Blob([csv], { type: 'text/csv' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `transactions-${curMonth}.csv`;
            a.click();
            URL.revokeObjectURL(url);
          },
        }),
      ),
    );

    // Sidebar
    const accountItems = [
      h(
        'div',
        {
          class: `nx-budget-account-item${selectedAccountId === null ? ' is-selected' : ''}`,
          onClick: () => {
            selectedAccountId = null;
            render();
          },
        },
        h('span', { style: { fontWeight: '600' }, text: ctx.i18n.t('allAccounts') }),
        h('span', { style: { color: '#4ade80', fontWeight: '700' }, text: formatCurrency(netWorth) }),
      ),
      ...accounts.map((acc) => {
        const bal = balances[acc.id] || 0;
        const isSelected = selectedAccountId === acc.id;
        return h(
          'div',
          {
            class: `nx-budget-account-item${isSelected ? ' is-selected' : ''}`,
            onClick: () => {
              selectedAccountId = acc.id;
              render();
            },
          },
          h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: '2px' } },
            h('span', { style: { fontWeight: '500' }, text: acc.name }),
            h('span', {
              style: { fontSize: '11px', color: 'var(--nx-text-muted, #7d8590)' },
              text: typeName(acc.type),
            }),
          ),
          h('span', {
            style: { fontWeight: '700', color: bal >= 0 ? '#4ade80' : '#f87171' },
            text: formatCurrency(bal, acc.currency),
          }),
          button({
            icon: 'edit',
            title: `${ctx.i18n.t('editAccount')}: ${acc.name}`,
            variant: 'ghost',
            size: 'sm',
            onClick: (e) => {
              e.stopPropagation(); // the row selects the account
              showAccountModal(acc);
            },
          }),
        );
      }),
    ];

    const sidebar = h(
      'aside',
      { class: 'nx-budget-sidebar' },
      h(
        'div',
        { class: 'nx-budget-networth-card' },
        h('span', { class: 'nx-budget-networth-label', text: ctx.i18n.t('netWorth') }),
        h('span', { class: 'nx-budget-networth-val', text: formatCurrency(netWorth) }),
      ),
      h(
        'div',
        { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' } },
        h('span', {
          style: {
            fontSize: '12px',
            fontWeight: '600',
            textTransform: 'uppercase',
            color: 'var(--nx-text-muted, #7d8590)',
          },
          text: ctx.i18n.t('accounts'),
        }),
        button({
          icon: 'plus',
          title: ctx.i18n.t('newAccount'),
          size: 'small',
          onClick: () => showAccountModal(),
        }),
      ),
      h('div', { class: 'nx-budget-accounts-list' }, ...accountItems),
    );

    // Main Area
    const mainPane = h('main', { class: 'nx-budget-main' });

    // View Tabs
    const viewTabs = h(
      'div',
      {
        style: {
          display: 'flex',
          gap: '8px',
          borderBottom: '1px solid var(--nx-border, #2d3342)',
          paddingBottom: '8px',
        },
      },
      button({
        label: ctx.i18n.t('transactions'),
        variant: currentView === 'transactions' ? 'primary' : 'secondary',
        onClick: () => {
          currentView = 'transactions';
          render();
        },
      }),
      button({
        label: ctx.i18n.t('monthlyBudgets'),
        variant: currentView === 'budgets' ? 'primary' : 'secondary',
        onClick: () => {
          currentView = 'budgets';
          render();
        },
      }),
      button({
        label: ctx.i18n.t('reports'),
        variant: currentView === 'reports' ? 'primary' : 'secondary',
        onClick: () => {
          currentView = 'reports';
          render();
        },
      }),
    );

    mainPane.appendChild(viewTabs);

    if (currentView === 'transactions') {
      renderTransactionsView(mainPane, transactions, accounts);
    } else if (currentView === 'budgets') {
      renderBudgetsView(mainPane, budgetProgress);
    } else if (currentView === 'reports') {
      renderReportsView(mainPane, totalIncome, totalExpenses, netBalance, byCategory);
    }

    // App frame (phase 14.5): the sidebar becomes a sheet in narrow windows and on phones.
    frame.setSidebar(sidebar);
    frame.setContent(mainPane);
    const content = h('div', { class: 'nx-budget-content' }, frame.root);
    replace(container, toolbar, content);
  }

  /**
   * @param {HTMLElement} host
   * @param {Transaction[]} allTrans
   * @param {Account[]} accounts
   */
  function renderTransactionsView(host, allTrans, accounts) {
    const filtered = selectedAccountId
      ? allTrans.filter((t) => t.accountId === selectedAccountId || t.targetAccountId === selectedAccountId)
      : allTrans;

    filtered.sort((a, b) => b.date.localeCompare(a.date));

    if (filtered.length === 0) {
      host.appendChild(
        h(
          'div',
          { style: { textAlign: 'center', padding: '40px', color: 'var(--nx-text-muted, #7d8590)' } },
          h('p', { text: ctx.i18n.t('noTransactionsYet') }),
        ),
      );
      return;
    }

    const row = (/** @type {Transaction} */ t) => {
      const acc = accounts.find((a) => a.id === t.accountId);
      const isExp = t.type === 'expense';
      const isInc = t.type === 'income';
      const sign = isExp ? '-' : isInc ? '+' : '';
      const amountClass = isExp ? 'nx-budget-amount-expense' : isInc ? 'nx-budget-amount-income' : '';

      return h(
        'tr',
        {},
        h('td', { text: t.date }),
        h('td', { text: categoryName(ctx, t.category) }),
        h('td', { text: t.note || acc?.name || '' }),
        h('td', { class: amountClass, text: `${sign}${formatCurrency(t.amount)}` }),
        h(
          'td',
          {},
          button({
            icon: 'trash',
            title: ctx.i18n.t('deleteTransaction'),
            size: 'small',
            onClick: async () => {
              if (await ctx.dialog.confirm(ctx.i18n.t('confirmDelete'))) {
                await transCol.delete(t.id);
              }
            },
          }),
        ),
      );
    };

    const body = h('tbody');
    replaceLong(host, body, filtered, row);
    const table = h(
      'table',
      { class: 'nx-budget-table' },
      h(
        'thead',
        {},
        h(
          'tr',
          {},
          h('th', { text: ctx.i18n.t('date') }),
          h('th', { text: ctx.i18n.t('category') }),
          h('th', { text: ctx.i18n.t('note') }),
          h('th', { text: ctx.i18n.t('amount') }),
          h('th', { text: '' }),
        ),
      ),
      body,
    );

    host.appendChild(table);
  }

  /**
   * @param {HTMLElement} host
   * @param {Array<{ category: string, limit: number, spent: number, percent: number, isOver: boolean }>} budgetProgress
   */
  function renderBudgetsView(host, budgetProgress) {
    const addBudgetBtn = button({
      label: ctx.i18n.t('newBudget'),
      icon: 'plus',
      variant: 'primary',
      size: 'small',
      onClick: () => showBudgetModal(),
    });

    const header = h(
      'div',
      { class: 'nx-budget-section-title' },
      h('span', { text: ctx.i18n.t('monthlyBudgets') }),
      addBudgetBtn,
    );
    host.appendChild(header);

    if (budgetProgress.length === 0) {
      host.appendChild(
        h(
          'div',
          { style: { padding: '30px', textAlign: 'center', color: 'var(--nx-text-muted, #7d8590)' } },
          ctx.i18n.t('newBudget'),
        ),
      );
      return;
    }

    const cards = budgetProgress.map((bp) => {
      const fillWidth = Math.min(100, bp.percent);
      return h(
        'div',
        { class: 'nx-budget-card' },
        h(
          'div',
          { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' } },
          h('strong', { text: bp.category }),
          h(
            'span',
            {
              style: {
                fontSize: '12px',
                fontWeight: '600',
                color: bp.isOver ? '#f87171' : 'var(--nx-text-primary, #e6edf3)',
              },
            },
            `${bp.percent}%`,
          ),
          button({
            icon: 'edit',
            title: `${ctx.i18n.t('editBudget')}: ${bp.category}`,
            variant: 'ghost',
            size: 'sm',
            onClick: () => showBudgetModal(bp),
          }),
        ),
        h(
          'div',
          { class: 'nx-budget-progress-track' },
          h('div', {
            class: `nx-budget-progress-fill${bp.isOver ? ' is-over' : ''}`,
            style: { width: `${fillWidth}%` },
          }),
        ),
        h(
          'div',
          {
            style: {
              display: 'flex',
              justifyContent: 'space-between',
              fontSize: '11px',
              color: 'var(--nx-text-muted, #7d8590)',
            },
          },
          h('span', {
            text: ctx.i18n.t('spent', { spent: formatCurrency(bp.spent), limit: formatCurrency(bp.limit) }),
          }),
          bp.isOver ? h('span', { style: { color: '#f87171', fontWeight: '600' }, text: '!' }) : h('span'),
        ),
      );
    });

    host.appendChild(h('div', { class: 'nx-budget-grid' }, ...cards));
  }

  /**
   * Reports view (Income vs Expense bar summary & category breakdown).
   */
  function renderReportsView(host, totalIncome, totalExpenses, netBalance, byCategory) {
    const summaryCard = h(
      'div',
      {
        style: {
          display: 'grid',
          gridTemplateColumns: 'repeat(3, 1fr)',
          gap: '12px',
          padding: '14px',
          background: 'var(--nx-bg-surface, #1a1d26)',
          borderRadius: '8px',
        },
      },
      h(
        'div',
        {},
        h('div', {
          style: { fontSize: '11px', color: 'var(--nx-text-muted, #7d8590)' },
          text: ctx.i18n.t('typeIncome'),
        }),
        h('div', {
          style: { fontSize: '18px', fontWeight: '700', color: '#4ade80' },
          text: `+${formatCurrency(totalIncome)}`,
        }),
      ),
      h(
        'div',
        {},
        h('div', {
          style: { fontSize: '11px', color: 'var(--nx-text-muted, #7d8590)' },
          text: ctx.i18n.t('typeExpense'),
        }),
        h('div', {
          style: { fontSize: '18px', fontWeight: '700', color: '#f87171' },
          text: `-${formatCurrency(totalExpenses)}`,
        }),
      ),
      h(
        'div',
        {},
        h('div', { style: { fontSize: '11px', color: 'var(--nx-text-muted, #7d8590)' }, text: ctx.i18n.t('balance') }),
        h('div', {
          style: { fontSize: '18px', fontWeight: '700', color: netBalance >= 0 ? '#4ade80' : '#f87171' },
          text: formatCurrency(netBalance),
        }),
      ),
    );

    const catRows = Object.entries(byCategory).map(([cat, amount]) => {
      const pct = totalExpenses > 0 ? Math.round((amount / totalExpenses) * 100) : 0;
      return h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: '4px' } },
        h(
          'div',
          { style: { display: 'flex', justifyContent: 'space-between', fontSize: '12px' } },
          h('span', { text: categoryName(ctx, cat) }),
          h('span', { style: { fontWeight: '600' }, text: `${formatCurrency(amount)} (${pct}%)` }),
        ),
        h(
          'div',
          {
            style: {
              width: '100%',
              height: '6px',
              background: 'var(--nx-bg-subtle, #212631)',
              borderRadius: '3px',
              overflow: 'hidden',
            },
          },
          h('div', { style: { height: '100%', width: `${pct}%`, background: '#38bdf8' } }),
        ),
      );
    });

    const categoryCard = h(
      'div',
      {
        style: {
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
          padding: '14px',
          background: 'var(--nx-bg-surface, #1a1d26)',
          borderRadius: '8px',
        },
      },
      h('span', { style: { fontSize: '13px', fontWeight: '600' }, text: ctx.i18n.t('spendingByCategory') }),
      ...catRows,
    );

    host.appendChild(summaryCard);
    host.appendChild(categoryCard);
  }

  /**
   * Modal for creating/editing an Account.
   * @param {Account} [account]
   * @param {import('../../ui/record-form.js').FormDraft} [draft]
   */
  function showAccountModal(account, draft) {
    let name = account?.name ?? '';
    let type = account?.type ?? 'bank';
    let balance = account?.initialBalance ?? 0;

    const nameIn = h('input', {
      type: 'text',
      class: 'nx-input',
      value: name,
      placeholder: ctx.i18n.t('accountPlaceholder'),
    });
    nameIn.addEventListener('input', (e) => {
      name = /** @type {HTMLInputElement} */ (e.target).value;
    });

    const typeSel = h(
      'select',
      { class: 'nx-select' },
      h('option', { value: 'bank', text: ctx.i18n.t('typeBank') }),
      h('option', { value: 'cash', text: ctx.i18n.t('typeCash') }),
      h('option', { value: 'savings', text: ctx.i18n.t('typeSavings') }),
      h('option', { value: 'credit', text: ctx.i18n.t('typeCredit') }),
    );
    typeSel.value = type;
    typeSel.addEventListener('change', (e) => {
      type = /** @type {import('./model.js').AccountType} */ (/** @type {HTMLSelectElement} */ (e.target).value);
    });

    const balIn = h('input', { type: 'number', step: '0.01', class: 'nx-input', value: String(balance) });
    balIn.addEventListener('input', (e) => {
      balance = parseFloat(/** @type {HTMLInputElement} */ (e.target).value) || 0;
    });

    const form = h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '10px', minWidth: '300px' } },
      h('label', { style: { fontSize: '12px' } }, ctx.i18n.t('accountName'), nameIn),
      h('label', { style: { fontSize: '12px' } }, ctx.i18n.t('accountType'), typeSel),
      h('label', { style: { fontSize: '12px' } }, ctx.i18n.t('initialBalance'), balIn),
    );

    const read = () => ({ name: name.trim(), type, initialBalance: balance });
    const edit = forms.track('account', { form, record: account, read, draft });
    void openModal({
      title: ctx.i18n.t(account ? 'editAccount' : 'newAccount'),
      body: form,
      actions: [
        ...(account ? [deleteAction('deleteAccount', () => deleteAccount(account.id))] : []),
        { label: ctx.i18n.t('cancel'), value: false },
        {
          label: ctx.i18n.t('save'),
          value: true,
          variant: 'primary',
          accept: async () => {
            if (!name.trim()) return false;
            return Boolean(await edit.save({ currency: 'EUR' }));
          },
        },
      ],
    }).then(edit.done);
  }

  /** @param {string} label @param {() => Promise<boolean>} accept */
  const deleteAction = (label, accept) => ({
    label: ctx.i18n.t(label),
    value: true,
    variant: /** @type {const} */ ('danger'),
    accept,
  });

  /**
   * Deletes an account with its transactions. A transfer from or to another account stays: it counts there.
   * @param {string} id
   * @returns {Promise<boolean>} false if the person says no
   */
  async function deleteAccount(id) {
    const others = (await accountsCol.all()).map((a) => a.id).filter((other) => other !== id);
    const gone = (await transCol.all()).filter((t) => {
      const ids = [t.accountId, t.targetAccountId ?? ''];
      return ids.includes(id) && !ids.some((other) => others.includes(other));
    });
    if (!(await ctx.dialog.confirm(ctx.i18n.t('confirmDeleteAccount', { count: gone.length })))) return false;
    for (const t of gone) await transCol.delete(t.id);
    await accountsCol.delete(id);
    return true;
  }

  /**
   * Modal for creating a Transaction.
   * @param {Account[]} accounts
   * @param {import('../../ui/record-form.js').FormDraft} [draft]
   */
  function showTransactionModal(accounts, draft) {
    if (accounts.length === 0) {
      void ctx.dialog.alert(ctx.i18n.t('noAccountsYet'));
      return;
    }

    let accId = accounts[0].id;
    let type = 'expense';
    let amount = 0;
    let category = ctx.i18n.t('categoryGroceries');
    let date = formatLocalDate();
    let note = '';

    const typeSel = h(
      'select',
      { class: 'nx-select' },
      h('option', { value: 'expense', text: ctx.i18n.t('typeExpense') }),
      h('option', { value: 'income', text: ctx.i18n.t('typeIncome') }),
    );
    typeSel.addEventListener('change', (e) => {
      type = /** @type {any} */ (/** @type {HTMLSelectElement} */ (e.target).value);
    });

    const accSel = h(
      'select',
      { class: 'nx-select' },
      ...accounts.map((a) => h('option', { value: a.id, text: a.name })),
    );
    accSel.addEventListener('change', (e) => {
      accId = /** @type {HTMLSelectElement} */ (e.target).value;
    });

    const amtIn = h('input', { type: 'number', step: '0.01', class: 'nx-input', placeholder: '0.00' });
    amtIn.addEventListener('input', (e) => {
      amount = parseFloat(/** @type {HTMLInputElement} */ (e.target).value) || 0;
    });

    const catIn = h('input', { type: 'text', class: 'nx-input', value: category });
    catIn.addEventListener('input', (e) => {
      category = /** @type {HTMLInputElement} */ (e.target).value;
    });

    const dateIn = h('input', { type: 'date', class: 'nx-input', value: date });
    dateIn.addEventListener('input', (e) => {
      date = /** @type {HTMLInputElement} */ (e.target).value;
    });

    const noteIn = h('input', { type: 'text', class: 'nx-input', placeholder: ctx.i18n.t('note') });
    noteIn.addEventListener('input', (e) => {
      note = /** @type {HTMLInputElement} */ (e.target).value;
    });

    const form = h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '10px', minWidth: '320px' } },
      h('label', { style: { fontSize: '12px' } }, ctx.i18n.t('accountType'), typeSel),
      h('label', { style: { fontSize: '12px' } }, ctx.i18n.t('selectAccount'), accSel),
      h('label', { style: { fontSize: '12px' } }, ctx.i18n.t('amount'), amtIn),
      h('label', { style: { fontSize: '12px' } }, ctx.i18n.t('category'), catIn),
      h('label', { style: { fontSize: '12px' } }, ctx.i18n.t('date'), dateIn),
      h('label', { style: { fontSize: '12px' } }, ctx.i18n.t('note'), noteIn),
    );

    const read = () => ({
      accountId: accId,
      type,
      amount,
      category: category.trim() || ctx.i18n.t('categoryOther'),
      date,
      note: note.trim() || undefined,
    });
    const edit = forms.track('transaction', { form, read, draft });
    void openModal({
      title: ctx.i18n.t('newTransaction'),
      body: form,
      actions: [
        { label: ctx.i18n.t('cancel'), value: false },
        {
          label: ctx.i18n.t('save'),
          value: true,
          variant: 'primary',
          accept: async () => {
            if (amount <= 0 || !date) return false;
            return Boolean(await edit.save({ createdAt: Date.now() }));
          },
        },
      ],
    }).then(edit.done);
  }

  /**
   * Modal to set or edit a Category Budget.
   * @param {{ category: string, limit: number }} [budget]
   * @param {import('../../ui/record-form.js').FormDraft} [draft]
   */
  function showBudgetModal(budget, draft) {
    let cat = budget?.category ?? '';
    let limit = budget?.limit ?? 100;

    const catIn = h('input', {
      type: 'text',
      class: 'nx-input',
      value: cat,
      placeholder: ctx.i18n.t('categoryGroceries'),
    });
    catIn.addEventListener('input', (e) => {
      cat = /** @type {HTMLInputElement} */ (e.target).value;
    });

    const limIn = h('input', { type: 'number', step: '10', class: 'nx-input', value: String(limit) });
    limIn.addEventListener('input', (e) => {
      limit = parseFloat(/** @type {HTMLInputElement} */ (e.target).value);
    });

    const form = h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '10px', minWidth: '280px' } },
      h('label', { style: { fontSize: '12px' } }, ctx.i18n.t('category'), catIn),
      h('label', { style: { fontSize: '12px' } }, ctx.i18n.t('monthlyLimit'), limIn),
    );

    const record = budget && { ...budget, id: budget.category };
    const edit = forms.track('budget', { form, record, read: () => ({ monthlyLimit: limit }), draft });
    void openModal({
      title: ctx.i18n.t(budget ? 'editBudget' : 'newBudget'),
      body: form,
      actions: [
        ...(budget
          ? [
              deleteAction('delete', async () => {
                if (!(await ctx.dialog.confirm(ctx.i18n.t('confirmDelete')))) return false;
                await budgetsCol.delete(budget.category);
                return true;
              }),
            ]
          : []),
        { label: ctx.i18n.t('cancel'), value: false },
        {
          label: ctx.i18n.t('save'),
          value: true,
          variant: 'primary',
          accept: async () => {
            if (!cat.trim() || !(limit >= 0)) return false;
            const name = { id: cat.trim(), category: cat.trim() };
            if (!budget) return Boolean(await budgetsCol.put({ ...name, monthlyLimit: limit }));
            const renamed = budget.category !== name.id;
            if (renamed && (await budgetsCol.get(name.id))) return false; // that category has its own budget
            const saved = await edit.save();
            if (!saved) return false;
            if (renamed) {
              await budgetsCol.put({ ...saved, ...name });
              await budgetsCol.delete(budget.category);
            }
            return true;
          },
        },
      ],
    }).then(edit.done);
  }

  /**
   * Expense Split Calculator Modal ("Who owes whom").
   * @param {import('../../ui/record-form.js').FormDraft} [draft]
   */
  function showSplitModal(draft) {
    /** @type {Record<string, string>} What each person paid, as typed. */
    const paid = { Alice: '60' };

    const partIn = h('input', { type: 'text', class: 'nx-input', value: 'Alice, Bob, Carol' });
    const paidBox = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } });
    const resultBox = h('div', {
      style: { padding: '10px', background: 'var(--nx-bg-surface, #1a1d26)', borderRadius: '6px', fontSize: '13px' },
    });

    const participants = () => [...new Set(partIn.value.split(',').map((p) => p.trim()))].filter(Boolean);

    function showPaid() {
      const fields = participants().map((person) => {
        const input = h('input', {
          type: 'number',
          min: '0',
          step: '0.01',
          class: 'nx-input',
          value: paid[person] ?? '',
          placeholder: '0',
        });
        input.addEventListener('input', () => {
          paid[person] = input.value;
          updateSplit();
        });
        return h('label', { style: { fontSize: '12px' } }, ctx.i18n.t('paidBy', { person }), input);
      });
      replace(paidBox, ...fields);
      updateSplit();
    }

    function updateSplit() {
      const parts = participants();
      const payments = parts.map((person) => ({ person, paid: parseFloat(paid[person]) || 0 }));
      const settlements = computeExpenseSplit(payments, parts);
      if (settlements.length === 0) {
        resultBox.textContent = ctx.i18n.t('allSettled');
      } else {
        resultBox.innerHTML = '';
        for (const s of settlements) {
          resultBox.appendChild(
            h('div', {
              style: { padding: '4px 0', color: '#ff8a3d' },
              text: ctx.i18n.t('owes', { debtor: s.from, creditor: s.to, amount: formatCurrency(s.amount) }),
            }),
          );
        }
      }
    }

    partIn.addEventListener('input', showPaid);
    showPaid();

    const form = h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '12px', minWidth: '340px' } },
      h('p', { style: { fontSize: '12px', color: 'var(--nx-text-muted, #7d8590)' }, text: ctx.i18n.t('splitDesc') }),
      h('label', { style: { fontSize: '12px' } }, ctx.i18n.t('participants'), partIn),
      paidBox,
      h('label', { style: { fontSize: '12px', fontWeight: '600' } }, ctx.i18n.t('settlements'), resultBox),
    );

    const edit = forms.track('split', { form, draft });
    void openModal({
      title: ctx.i18n.t('splitExpenses'),
      body: form,
    }).then(edit.done);
  }

  /**
   * CSV Import Modal with column mapping.
   * @param {Account[]} accounts
   */
  function showCsvImportModal(accounts) {
    if (accounts.length === 0) {
      void ctx.dialog.alert(ctx.i18n.t('noAccountsYet'));
      return;
    }
    let targetAcc = accounts[0].id;
    let csvText = '';
    let dCol = 0;
    let aCol = 1;
    let descCol = 2;

    const accSel = h(
      'select',
      { class: 'nx-select' },
      ...accounts.map((a) => h('option', { value: a.id, text: a.name })),
    );
    accSel.addEventListener('change', (e) => {
      targetAcc = /** @type {HTMLSelectElement} */ (e.target).value;
    });

    const ta = h('textarea', {
      class: 'nx-textarea',
      style: { width: '100%', height: '120px', fontFamily: 'monospace', fontSize: '11px' },
    });
    ta.addEventListener('input', (e) => {
      csvText = /** @type {HTMLTextAreaElement} */ (e.target).value;
    });

    const dIn = h('input', { type: 'number', class: 'nx-input', value: '0' });
    dIn.addEventListener('input', (e) => {
      dCol = parseInt(/** @type {HTMLInputElement} */ (e.target).value, 10);
    });

    const aIn = h('input', { type: 'number', class: 'nx-input', value: '1' });
    aIn.addEventListener('input', (e) => {
      aCol = parseInt(/** @type {HTMLInputElement} */ (e.target).value, 10);
    });

    const descIn = h('input', { type: 'number', class: 'nx-input', value: '2' });
    descIn.addEventListener('input', (e) => {
      descCol = parseInt(/** @type {HTMLInputElement} */ (e.target).value, 10);
    });

    const form = h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '10px', minWidth: '340px' } },
      h('label', { style: { fontSize: '12px' } }, ctx.i18n.t('selectAccount'), accSel),
      h('label', { style: { fontSize: '12px' } }, ctx.i18n.t('pasteCsv'), ta),
      h(
        'div',
        { style: { display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px' } },
        h('label', { style: { fontSize: '11px' } }, ctx.i18n.t('dateCol'), dIn),
        h('label', { style: { fontSize: '11px' } }, ctx.i18n.t('amountCol'), aIn),
        h('label', { style: { fontSize: '11px' } }, ctx.i18n.t('descCol'), descIn),
      ),
    );

    void openModal({
      title: ctx.i18n.t('csvImport'),
      body: form,
      actions: [
        { label: ctx.i18n.t('cancel'), value: false },
        {
          label: ctx.i18n.t('csvImport'),
          value: true,
          variant: 'primary',
          accept: async () => {
            if (!csvText.trim()) return false;
            const cols = { dateCol: dCol, amountCol: aCol, descCol };
            const ids = accounts.map((a) => a.id);
            const rows = parseTransactionsCsv(csvText, cols, targetAcc, ids);
            // Not the category: a person sorts the imported rows into categories.
            const imported = notStored(rows, await transCol.all(), (t) =>
              JSON.stringify([t.accountId, t.targetAccountId, t.date, t.type, t.amount, t.note ?? '']),
            );
            for (const t of imported) {
              await transCol.put(t);
            }
            const skipped = rows.length - imported.length;
            const body = ctx.i18n.t('csvImported', { count: imported.length, skipped });
            ctx.notify({ title: ctx.i18n.t('csvImport'), body });
            return rows.length > 0;
          },
        },
      ],
    });
  }

  accountsCol.onChange(() => void render());
  transCol.onChange(() => void render());
  budgetsCol.onChange(() => void render());
  await render();

  /** @param {import('../../kernel/types').Intent} request */
  async function onIntent({ data }) {
    const action = /** @type {{ action?: string } | undefined} */ (data)?.action;
    if (action === 'split') showSplitModal();
    else if (action === 'newTransaction') showTransactionModal(await accountsCol.all());
  }
  // Not again after a reload.
  if (args.intent && args.restoredState === undefined) void onIntent(args.intent);
  else void forms.restore();
  return { onIntent, saveState: () => ({}), unmount: forms.close };
}
