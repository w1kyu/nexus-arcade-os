// @vitest-environment jsdom
// The study and life apps, used as a person uses them: fill in a dialog, save, look at what is stored.
import { locks } from 'node:worker_threads';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { bootAllApps, stubBrowserGaps } from '../helpers/all-apps.js';

let system;
/** @type {HTMLElement} */
let host;
/** @type {any} */
let ctx;
beforeEach(async () => {
  stubBrowserGaps();
  Object.defineProperty(navigator, 'locks', { value: locks, configurable: true }); // jsdom has none
  ({ system } = await bootAllApps({ onMount: (_m, result, args) => (([host, ctx] = args), result) }));
  // The shell has this command; there is no shell here.
  const run = (/** @type {any} */ { appId, args }) => system.lifecycle.launch(appId, args);
  system.commands.register({ id: 'shell.launchApp', title: 'Open', run });
});
afterEach(async () => {
  await new Promise((r) => setTimeout(r, 100));
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await system?.stop();
  document.body.innerHTML = '';
});

/** Opens an app; its window and context are in `host` and `ctx` then. */
let last = '';
const open = async (app, args) => (last = await system.lifecycle.launch(`nexus.${app}`, args));
const close = () => system.lifecycle.close(last, { force: true });
const all = (name) => ctx.storage.collection(name).all();
const lastModal = () => /** @type {HTMLElement} */ ([...document.querySelectorAll('.nx-modal')].at(-1));
/** Clicks a button in `where()` by its text or label. */
const click = (text, where = () => host) =>
  vi.waitFor(() => {
    const found = [...(where()?.querySelectorAll('button') ?? [])].find((b) =>
      [b.textContent?.trim(), b.getAttribute('aria-label')].includes(text),
    );
    if (!found) throw new Error(`no button "${text}"`);
    found.click();
  });
/** Types into the nth field of the open dialog. */
const fill = (nth, value, where = lastModal) =>
  vi.waitFor(() => {
    const el = /** @type {HTMLInputElement} */ (where()?.querySelectorAll('input, select, textarea')[nth]);
    if (!el) throw new Error(`no field ${nth}`);
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
const save = (text = 'Save') => click(text, lastModal);

it('Habits: the dialog makes and edits a habit', async () => {
  await open('habits');
  await click('New Habit');
  await fill(0, 'Read');
  await save();
  await vi.waitFor(async () => expect(await all('habits')).toMatchObject([{ name: 'Read' }]));
  const [habit] = await all('habits');
  await ctx.storage.collection('habits').put({ ...habit, freq: 'n_per_week', targetPerWeek: 5 });
  await vi.waitFor(() => expect(host.textContent).toContain('5x'));
  await click('Edit Habit');
  await fill(0, 'Read more');
  await save();
  await vi.waitFor(async () => expect(await all('habits')).toMatchObject([{ name: 'Read more', targetPerWeek: 5 }]));
});

it('Habits: the dialog sets how many times per week', async () => {
  await open('habits');
  await click('New Habit');
  await fill(0, 'Run');
  const perWeek = () => /** @type {HTMLElement} */ (lastModal().querySelector('input[max="7"]')?.closest('label'));
  expect(perWeek().style.display).toBe('none');
  await fill(2, 'n_per_week');
  expect(perWeek().style.display).toBe('flex');
  await fill(3, '5');
  await save();
  await vi.waitFor(async () => expect(await all('habits')).toMatchObject([{ freq: 'n_per_week', targetPerWeek: 5 }]));
  await vi.waitFor(() => expect(host.textContent).toContain('5x'));
});

it('Budget: the dialogs make an account, a transaction and a budget', async () => {
  await open('budget');
  await click('New Account');
  await fill(0, 'Giro');
  await fill(2, '100');
  await save();
  await vi.waitFor(() => expect(host.textContent).toContain('Giro'));
  await click('New Transaction');
  await fill(2, '12.5');
  await save();
  await vi.waitFor(async () => expect(await all('transactions')).toMatchObject([{ type: 'expense', amount: 12.5 }]));
  await click('Monthly Budgets');
  await click('Set Category Budget');
  await fill(0, 'Food');
  await save();
  await vi.waitFor(async () => expect(await all('budgets')).toMatchObject([{ category: 'Food', monthlyLimit: 100 }]));
});

it('Budget: accounts and budgets can be changed and deleted, after a question', async () => {
  await open('budget');
  const base = { type: 'bank', initialBalance: 0, currency: 'USD' };
  await ctx.storage.collection('accounts').put({ ...base, id: 'a', name: 'Giro' });
  await ctx.storage.collection('accounts').put({ ...base, id: 'b', name: 'Cash' });
  const paid = { type: 'expense', amount: 5, category: 'Food', date: '2026-12-01', createdAt: 1 };
  await ctx.storage.collection('transactions').put({ ...paid, id: 'own', accountId: 'a' });
  const moved = { ...paid, id: 'moved', type: 'transfer', accountId: 'a', targetAccountId: 'b' };
  await ctx.storage.collection('transactions').put(moved);
  await ctx.storage.collection('budgets').put({ id: 'Food', category: 'Food', monthlyLimit: 100 });
  await vi.waitFor(() => expect(host.textContent).toContain('Cash'));
  const confirm = vi.fn(() => false);
  vi.stubGlobal('confirm', confirm);
  const closed = () => vi.waitFor(() => expect(document.querySelector('.nx-modal')).toBeNull());

  await click('Edit Account: Giro');
  await fill(0, 'Main');
  await save();
  await closed();
  expect(await ctx.storage.collection('accounts').get('a')).toEqual({ ...base, id: 'a', name: 'Main' });
  await click('Edit Account: Main');
  await save('Delete Account');
  await vi.waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
  expect(await all('accounts')).toHaveLength(2);
  confirm.mockReturnValue(true);
  await save('Delete Account');
  await closed();
  expect((await all('accounts')).map((a) => a.id)).toEqual(['b']);
  // The transfer still counts for the other account.
  expect((await all('transactions')).map((x) => x.id)).toEqual(['moved']);

  await click('Monthly Budgets');
  await click('Edit Budget: Food');
  await fill(0, 'Meals');
  await fill(1, '80');
  await save();
  await closed();
  expect(await all('budgets')).toEqual([{ id: 'Meals', category: 'Meals', monthlyLimit: 80 }]);
  await click('Edit Budget: Meals');
  await save('Delete');
  await closed();
  expect(await all('budgets')).toEqual([]);
});

it('Bookmarks: the dialog makes and edits a bookmark', async () => {
  await open('bookmarks');
  await click('New Bookmark');
  await fill(0, 'https://example.org');
  await save();
  await vi.waitFor(async () => expect(await all('bookmarks')).toMatchObject([{ url: 'https://example.org' }]));
  await click('Edit Bookmark');
  await fill(1, 'Example');
  await save();
  await vi.waitFor(async () => expect(await all('bookmarks')).toMatchObject([{ title: 'Example' }]));
});

it('Budget: importing the same CSV again adds only the new rows', async () => {
  await open('budget');
  await click('New Account');
  await fill(0, 'Giro');
  await save();
  await vi.waitFor(() => expect(host.textContent).toContain('Giro'));
  const importCsv = async (/** @type {string[]} */ ...rows) => {
    await click('Import Bank CSV');
    await fill(1, ['Date;Amount;Text', ...rows].join('\n'));
    await click('Import Bank CSV', lastModal);
    await vi.waitFor(() => expect(document.querySelector('.nx-modal')).toBeNull());
  };
  // Two equal payments on one day are two payments.
  const rows = ['05.11.2026;-2,50;Coffee', '05.11.2026;-2,50;Coffee', '06.11.2026;-9,00;Book'];
  await importCsv(...rows);
  expect(await all('transactions')).toHaveLength(3);
  const book = (await all('transactions')).find((x) => x.note === 'Book');
  await ctx.storage.collection('transactions').put({ ...book, category: 'Study' });
  await importCsv(...rows);
  expect(await all('transactions')).toHaveLength(3);
  await importCsv(...rows, '07.11.2026;-1,00;Bread');
  expect(await all('transactions')).toHaveLength(4);
});

it('Budget: two transfers that differ only in the target account are two transfers', async () => {
  await open('budget');
  for (const id of ['giro', 'cash', 'savings'])
    await ctx.storage.collection('accounts').put({ id, name: id, type: 'bank', initialBalance: 0, currency: 'EUR' });
  await vi.waitFor(() => expect(host.textContent).toContain('savings'));
  const row = '"2026-11-05","transfer","Transfer",50,"",giro,';
  const importCsv = async (/** @type {string[]} */ ...targets) => {
    await click('Import Bank CSV');
    const rows = targets.map((target) => row + target);
    await fill(1, ['date,type,category,amount,note,accountId,targetAccountId', ...rows].join('\n'));
    await click('Import Bank CSV', lastModal);
    await vi.waitFor(() => expect(document.querySelector('.nx-modal')).toBeNull());
  };
  await importCsv('cash');
  await importCsv('savings', 'cash');
  expect((await all('transactions')).map((x) => x.targetAccountId).sort()).toEqual(['cash', 'savings']);
});

it('Bookmarks: importing the same file again adds only the new links', async () => {
  await open('bookmarks');
  const importHtml = async (/** @type {string[]} */ ...urls) => {
    await click('Import HTML Bookmarks');
    await fill(0, `<DL>${urls.map((url) => `<DT><A HREF="${url}">x</A>`).join('')}</DL>`);
    await click('Import HTML Bookmarks', lastModal);
    await vi.waitFor(() => expect(document.querySelector('.nx-modal')).toBeNull());
  };
  const before = (await all('bookmarks')).length;
  await importHtml('https://a.example/', 'https://b.example/');
  await importHtml('https://a.example/', 'https://b.example/');
  expect(await all('bookmarks')).toHaveLength(before + 2);
  await importHtml('https://a.example/', 'https://c.example/');
  expect(await all('bookmarks')).toHaveLength(before + 3);
});

it('Exams and Flashcards: the edit dialog opens and changes the item', async () => {
  await open('exams');
  const before = (await all('exams')).length;
  await click('Edit Exam');
  await fill(0, 'Changed');
  await save();
  await vi.waitFor(async () => expect((await all('exams')).filter((e) => e.moduleName === 'Changed')).toHaveLength(1));
  expect(await all('exams')).toHaveLength(before);

  await open('flashcards');
  await click('Edit Card');
  await fill(1, 'Changed');
  await save();
  await vi.waitFor(async () => expect((await all('cards')).filter((c) => c.front === 'Changed')).toHaveLength(1));
});

it('Tasks, Calendar, Clipboard and Flashcards ask before they delete an item', async () => {
  const ask = vi.fn(() => false);
  vi.stubGlobal('confirm', ask);
  /** The delete button asks; only the answer "yes" deletes. */
  const deletesAfterYes = async (collection, press) => {
    const before = (await all(collection)).length;
    ask.mockClear();
    ask.mockReturnValue(false);
    await press();
    await vi.waitFor(() => expect(ask).toHaveBeenCalledOnce());
    await new Promise((r) => setTimeout(r, 20));
    expect(await all(collection)).toHaveLength(before);
    ask.mockReturnValue(true);
    await press();
    await vi.waitFor(async () => expect(await all(collection)).toHaveLength(before - 1));
  };

  await open('tasks');
  /** @type {HTMLElement} */ (host.querySelector('.nx-tasks-row')).click();
  await deletesAfterYes('tasks', () => click('Delete task'));

  await open('calendar');
  await click('New event');
  await deletesAfterYes('events', () => click('Delete'));

  await open('clipboard');
  await ctx.storage.collection('snippets').put({ id: 's', title: 'Mail', body: 'Hi', createdAt: 1 });
  await close();
  await open('clipboard');
  /** @type {HTMLElement} */ (host.querySelectorAll('.nx-cb-tab')[2]).click();
  await deletesAfterYes('snippets', () =>
    vi.waitFor(() => /** @type {HTMLElement} */ (host.querySelector('[title="Delete"]')).click()),
  );

  await open('flashcards');
  await click('Edit Card');
  await deletesAfterYes('cards', () => click('Delete', lastModal));
});

it('Tasks: projects and saved filters can be deleted after a question, and no task is lost', async () => {
  const ask = vi.fn(() => false);
  vi.stubGlobal('confirm', ask);
  await open('tasks');
  const [filters, tasks] = ['filters', 'tasks'].map((name) => ctx.storage.collection(name));
  await filters.put({ id: 'f', name: 'Uni tag', query: 'uni', nav: 'inbox' });
  const before = await tasks.all();
  const inUni = before.find((x) => x.projectId === 'uni');
  await tasks.put({ ...inUni, status: 'own-column' });
  await close();
  await open('tasks');
  const nav = (text) =>
    vi.waitFor(() =>
      /** @type {HTMLElement} */ (
        [...host.querySelectorAll('.nx-tasks-nav-item')].find((b) => b.textContent?.includes(text))
      ).click(),
    );

  await nav('Uni tag');
  await click('Delete filter');
  await vi.waitFor(() => expect(ask).toHaveBeenCalledOnce());
  expect(await filters.all()).toHaveLength(1);
  ask.mockReturnValue(true);
  await click('Delete filter');
  await vi.waitFor(async () => expect(await filters.all()).toEqual([]));

  ask.mockReturnValue(false);
  await nav('University');
  await click('Delete project');
  await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(3));
  expect(await all('projects')).toHaveLength(1);
  ask.mockReturnValue(true);
  await click('Delete project');
  await vi.waitFor(async () => expect(await all('projects')).toEqual([]));
  expect(await tasks.all()).toHaveLength(before.length);
  expect(await tasks.get(inUni.id)).toMatchObject({ projectId: 'inbox', sectionId: '', status: 'todo' });

  // The samples do not come back when the user has deleted everything.
  for (const item of await tasks.all()) await tasks.delete(item.id);
  await close();
  await open('tasks');
  await vi.waitFor(() => expect(host.querySelector('.nx-tasks-header')).not.toBeNull());
  expect(await tasks.all()).toEqual([]);
});

it('Vault: a new entry does not overwrite the first one, and the commands reach an open window', async () => {
  await open('vault');
  await fill(0, 'Correct-Horse-9!', () => host);
  await fill(1, 'Correct-Horse-9!', () => host);
  await click('Save');
  const main = () => /** @type {HTMLElement} */ (host.querySelector('.nx-vault-main'));
  for (const title of ['GitHub', 'Zoom']) {
    await click('New Entry');
    await vi.waitFor(() => expect(main().querySelector('input')?.value).toBe(''));
    await fill(0, title, main);
    await fill(4, 'JBSWY3DPEHPK3PXP', main);
    // A search does not throw away what is typed.
    await fill(0, 'x', () => host.querySelector('.nx-vault-sidebar'));
    await fill(0, '', () => host.querySelector('.nx-vault-sidebar'));
    void click('Save', main); // pressed twice: still one entry
    await click('Save', main);
    await vi.waitFor(() => expect(main().querySelector('h2')?.textContent).toBe(title));
  }
  expect((await all('credentials')).map((c) => c.title).sort()).toEqual(['GitHub', 'Zoom']);
  await vi.waitFor(() => expect(host.querySelector('.nx-vault-totp-token')?.textContent).toMatch(/^\d{6}$/));

  // Another entry shows at once. While it was decrypted again, Delete still removed the entry before it.
  await vi.waitFor(() => expect(host.querySelectorAll('.nx-vault-item')).toHaveLength(2));
  const deriveKey = vi.spyOn(crypto.subtle, 'deriveKey');
  host.querySelector('.nx-vault-item')?.dispatchEvent(new MouseEvent('click'));
  await vi.waitFor(() => expect(main().querySelector('h2')?.textContent).toBe('GitHub'));
  expect(deriveKey).not.toHaveBeenCalled();
  deriveKey.mockRestore();

  await system.commands.execute('vault.generate');
  await vi.waitFor(() => expect(lastModal()?.textContent).toContain('bits entropy'));
  // Lock while the window is still decrypting: the lock screen stays.
  host.querySelector('.nx-vault-item')?.dispatchEvent(new MouseEvent('click'));
  await system.commands.execute('vault.lock');
  await new Promise((r) => setTimeout(r, 500));
  expect(host.textContent).toContain('Vault is Locked');
});

it('Snippets: stores new, changed and deleted snippets, and the samples come once', async () => {
  await open('snippets');
  const titles = async () => (await all('snippets')).map((s) => s.title);
  await vi.waitFor(async () => expect(await titles()).toHaveLength(3));
  const main = () => /** @type {HTMLElement} */ (host.querySelector('.nx-snippets-main'));
  await fill(0, 'Changed', main);
  await click('Save');
  await vi.waitFor(async () => expect(await titles()).toContain('Changed'));
  await system.commands.execute('snippets.new');
  await vi.waitFor(async () => expect(await titles()).toHaveLength(4));

  // `snippet <name>` in the terminal finds it.
  const { terminal } = await import('../../src/apps/snippets/index.js');
  let printed = '';
  const out = (text) => (printed += text);
  expect(await terminal.snippet(ctx, { args: ['changed'], out, err: out })).toBe(0);
  expect(printed).toContain('fetchWithTimeout');

  vi.stubGlobal('confirm', () => true);
  for (let left = 4; left; left--) {
    const shown = main().querySelector('input')?.value;
    await click('Delete');
    await vi.waitFor(() => expect(main().querySelector('input')?.value).not.toBe(shown));
    expect(await titles()).toHaveLength(left - 1);
  }
  expect(host.querySelector('textarea')?.value).toBe('');
  await open('snippets');
  await new Promise((r) => setTimeout(r, 50));
  expect(await titles()).toEqual([]);
});

it('Snippets: unsaved text is dropped only after a question', async () => {
  const instance = await open('snippets');
  const main = () => /** @type {HTMLElement} */ (host.querySelector('.nx-snippets-main'));
  const code = () => host.querySelector('textarea')?.value;
  const items = () => /** @type {HTMLElement[]} */ ([...host.querySelectorAll('.nx-snippet-item')]);
  await vi.waitFor(() => expect(items()).toHaveLength(3));
  const confirm = vi.fn(() => false);
  vi.stubGlobal('confirm', confirm);
  items()[1].click();
  await vi.waitFor(() => expect(items()[1].classList.contains('active')).toBe(true));
  expect(confirm).not.toHaveBeenCalled(); // nothing was typed

  await fill(3, 'typed', main);
  items()[2].click();
  await vi.waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
  /** @type {HTMLElement} */ (host.querySelector('[title="New Snippet"]')).click();
  await vi.waitFor(() => expect(confirm).toHaveBeenCalledTimes(2));
  await system.lifecycle.close(instance);
  expect(confirm).toHaveBeenCalledTimes(3);
  expect(code()).toBe('typed');

  confirm.mockReturnValue(true);
  items()[2].click();
  await vi.waitFor(() => expect(code()).not.toBe('typed'));
  await fill(3, 'kept', main);
  await click('Save');
  await vi.waitFor(async () => expect((await all('snippets')).some((s) => s.code === 'kept')).toBe(true));
  confirm.mockClear();
  await system.lifecycle.close(instance);
  expect(confirm).not.toHaveBeenCalled();
});

it('Snippets: unsaved text comes back after a reload, and Delete asks', async () => {
  const instance = await open('snippets');
  const main = () => /** @type {HTMLElement} */ (host.querySelector('.nx-snippets-main'));
  const items = () => /** @type {HTMLElement[]} */ ([...host.querySelectorAll('.nx-snippet-item')]);
  await vi.waitFor(() => expect(items()).toHaveLength(3));
  items()[1].click();
  await vi.waitFor(() => expect(items()[1].classList.contains('active')).toBe(true));
  const title = main().querySelector('input')?.value;
  await fill(3, 'typed', main);
  const restoredState = structuredClone(system.lifecycle.appState(instance));
  await close();
  await open('snippets', { restoredState });
  await vi.waitFor(() => expect(host.querySelector('textarea')?.value).toBe('typed'));
  expect(main().querySelector('input')?.value).toBe(title);
  const confirm = vi.fn(() => false);
  vi.stubGlobal('confirm', confirm);
  await system.lifecycle.close(last); // it still counts as unsaved
  expect(confirm).toHaveBeenCalledTimes(1);

  await click('Delete');
  await vi.waitFor(() => expect(confirm).toHaveBeenCalledTimes(2));
  await new Promise((r) => setTimeout(r, 20));
  expect(await all('snippets')).toHaveLength(3);
});

it('Typing: the command opens it, and a pause does not count', async () => {
  const { terminal } = await import('../../src/apps/typing/index.js');
  await open('snippets');
  await terminal.typing(ctx, { args: [], out: () => {} });
  await vi.waitFor(() => expect(host.querySelector('.nx-typing-text-wrap')).toBeTruthy());
  const text = /** @type {HTMLElement} */ (host.querySelector('.nx-typing-text-wrap'));
  const key = (k) => text.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  const keys = [...text.querySelectorAll('.nx-typing-char')].map((c) => c.textContent);
  keys.slice(0, -1).forEach((k) => key(k));
  key('Escape');
  vi.advanceTimersByTime(60_000);
  key('Escape');
  expect(document.querySelector('[data-testid="game-pause"]')).toBeNull();
  vi.advanceTimersByTime(30_000);
  key(keys.at(-1));
  vi.useRealTimers();
  // Half a minute of typing without the minute of pause.
  await vi.waitFor(() => expect(host.textContent).toContain('FINISHED!'));
  expect(host.querySelector('.nx-game-score-num')?.textContent).toBe(String(Math.round((keys.length / 5) * 2)));
});

it('Clock: a timer counts down, is stored and reports its end', async () => {
  await open('clock', { tab: 'timers' });
  await vi.waitFor(() => expect(host.textContent).toContain('Pomodoro'));
  // Without the shell, ctx.dialog uses the browser's dialogs.
  vi.stubGlobal('prompt', vi.fn().mockReturnValueOnce('Eggs').mockReturnValueOnce('abc'));
  vi.stubGlobal('alert', vi.fn());
  await click('New Timer');
  await vi.waitFor(() => expect(alert).toHaveBeenCalled());
  expect(await all('timers')).toHaveLength(2);
  for (const id of ['1', '2']) await ctx.storage.collection('timers').delete(id);
  await ctx.storage.collection('timers').put({ id: 'eggs', name: 'Eggs', totalSec: 120, remSec: 120 });
  await vi.waitFor(() => expect(host.textContent).toContain('02:00'));
  expect(await all('timers')).toHaveLength(1);

  await click('Start');
  await vi.waitFor(() => expect(host.textContent).toContain('Pause'));
  const pause = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Pause');
  await vi.waitFor(() => expect(host.textContent).toContain('01:59'));
  expect(pause?.isConnected).toBe(true); // the tick does not replace the buttons
  expect(await ctx.scheduler.list()).toMatchObject([{ title: 'Eggs', kind: 'alarm' }]);

  await click('Pause');
  await vi.waitFor(async () => expect(await ctx.scheduler.list()).toEqual([]));
  await vi.waitFor(async () => expect((await all('timers'))[0].remSec).toBeLessThan(120));
});

it('Converter: a new category shows its converted value, and each number base changes the others', async () => {
  await open('converter');
  const value = (/** @type {number} */ nth) => host.querySelectorAll('input')[nth].value;
  await fill(0, 'datasize', () => host); // 1000 B = 1 kB
  expect([value(0), value(1)]).toEqual(['1000', '1']);
  await fill(0, 'time', () => host); // 1000 ms = 1 s
  expect([value(0), value(1)]).toEqual(['1000', '1']);
  await fill(0, 'temperature', () => host); // 1000 °C
  expect([value(0), value(1)]).toEqual(['1000', '1832']);
  await fill(6, '17', () => host); // OCT
  expect([value(2), value(4), value(5)]).toEqual(['1111', '15', 'F']);

  let text = '';
  const out = (/** @type {string} */ t) => (text += t);
  const { terminal } = await import('../../src/apps/converter/index.js');
  for (const args of ['5 m to cm', '100 C to F']) await terminal.convert(ctx, { args: args.split(' '), out, err: out });
  expect(text).toBe('5 m = 500 cm\n100 C = 212 F\n');
});

it('Budget: the commands open the dialogs, also in an open window, and the split uses the typed amounts', async () => {
  const { terminal } = await import('../../src/apps/budget/index.js');
  await open('budget');
  await ctx.storage.collection('accounts').put({ id: 'a', name: 'Giro', type: 'bank', initialBalance: 0 });
  await system.commands.execute('budget.newTransaction');
  await fill(2, '3');
  await save();
  await vi.waitFor(async () => expect(await all('transactions')).toMatchObject([{ amount: 3 }]));
  await terminal.budget(ctx, /** @type {any} */ ({ args: ['add', '12,50', 'Eating', 'out'], out: () => {} }));
  expect(await all('transactions')).toContainEqual(expect.objectContaining({ amount: 12.5, category: 'Eating out' }));

  await system.commands.execute('budget.split');
  await vi.waitFor(() => expect(lastModal().textContent).toContain('Bob pays Alice'));
  await fill(0, 'Deniz, Kim');
  await fill(1, '30');
  expect(lastModal().textContent).toMatch(/Kim pays Deniz 15,00/);
});

it('Flashcards: deleted samples stay deleted, an edit keeps the tags, two quick keys rate one card', async () => {
  await open('flashcards');
  const cards = await all('cards');
  expect(cards.length).toBeGreaterThan(1);
  for (const c of cards) await ctx.storage.collection('cards').delete(c.id);
  await close();
  await open('flashcards');
  await vi.waitFor(() => expect(host.textContent).toContain('0 cards'));
  expect(await all('cards')).toEqual([]);

  await close();
  for (const id of ['1', '2']) await ctx.storage.collection('cards').put({ ...cards[0], id, tags: ['exam'] });
  await open('flashcards');
  await click('Edit Card');
  await fill(1, 'Changed');
  await save();
  await vi.waitFor(async () =>
    expect(await all('cards')).toContainEqual(expect.objectContaining({ front: 'Changed', tags: ['exam'] })),
  );

  await system.commands.execute('flashcards.study'); // the window is already open
  await click('Flip Card (Space)');
  const good = [...host.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Good'));
  good?.click();
  good?.click();
  await vi.waitFor(() => expect(host.textContent).toContain('2 / 2'));
  expect((await all('cards')).filter((c) => c.fsrs.reps)).toHaveLength(1);
});

/** Opens Flashcards with only these cards, as an older version stored them, and starts a session. */
async function study(/** @type {any[]} */ ...cards) {
  await open('flashcards');
  const [deck] = await all('decks');
  const [sample] = await all('cards');
  for (const c of await all('cards')) await ctx.storage.collection('cards').delete(c.id);
  for (const [i, c] of cards.entries()) {
    await ctx.storage.collection('cards').put({ ...sample, id: `c${i}`, deckId: deck.id, back: '', ...c });
  }
  await close();
  await open('flashcards');
  await click('Start Review');
}
const face = (nth = 0) => host.querySelectorAll('.nx-fc-card-face')[nth]?.textContent;
const rate = (name) =>
  vi.waitFor(() => {
    const found = [...host.querySelectorAll('button')].find((b) => b.textContent?.startsWith(name));
    if (!found) throw new Error(`no rating ${name}`);
    found.click();
  });

it('Flashcards: a reversed card asks both sides, a cloze card asks each number', async () => {
  await study(
    { type: 'reversed', front: 'cell', back: 'Zelle' },
    { type: 'cloze', front: 'The {{c1::sun}} and the {{c3::moon}}' },
  );
  for (const [front, back] of [
    ['cell', 'Zelle'],
    ['Zelle', 'cell'],
    ['The [ ... ] and the moon', 'The sun and the moon'],
    ['The sun and the [ ... ]', 'The sun and the moon'],
  ]) {
    await vi.waitFor(() => expect(face()?.trim()).toBe(front));
    await click('Flip Card (Space)');
    await vi.waitFor(() => expect(face(1)?.trim()).toBe(back));
    await rate(front === 'Zelle' ? 'Again' : 'Good');
  }
  // Each side has its own schedule, and the first one stays where older versions stored it.
  await vi.waitFor(async () =>
    expect(await all('cards')).toMatchObject([
      { fsrs: { state: 'review', reps: 1 }, sides: { 2: { state: 'learning', reps: 1 } } },
      { fsrs: { state: 'review', reps: 1 }, sides: { 3: { state: 'review', reps: 1 } } },
    ]),
  );
});

it('Flashcards: "Type the Answer" compares the typed answer', async () => {
  await study(
    { type: 'type_answer', front: 'cell', back: 'Zelle' },
    { type: 'type_answer', front: 'sun', back: 'Sonne' },
  );
  await vi.waitFor(() => expect(document.activeElement?.tagName).toBe('INPUT'));
  await fill(0, ' zelle ', () => host.querySelector('.nx-fc-study-box'));
  await click('Check Answer');
  await vi.waitFor(() => expect(host.querySelector('.nx-fc-study-box')?.textContent).toContain('Correct!'));
  await rate('Good');
  await vi.waitFor(() => expect(face()?.trim()).toBe('sun'));
  await fill(0, 'Mond', () => host.querySelector('.nx-fc-study-box'));
  await click('Check Answer');
  await vi.waitFor(() => expect(host.querySelector('.nx-fc-study-box')?.textContent).toContain('Incorrect: Mond'));
});

it('Flashcards: the daily limits hold for the whole day', async () => {
  const learned = { reps: 3, lapses: 0, stability: 3, difficulty: 5, lastReviewed: 1, due: 1 };
  await study(
    ...Array.from({ length: 7 }, (_, i) => ({ type: 'basic', front: `new ${i}`, back: 'x' })),
    ...Array.from({ length: 12 }, (_, i) => ({ front: `old ${i}`, back: 'x', fsrs: { ...learned, state: 'review' } })),
    { front: 'again', back: 'x', fsrs: { ...learned, state: 'relearning' } }, // a lapse always comes back
  );
  await click('Close');
  await ctx.settings.set('dailyNewLimit', 5);
  await ctx.settings.set('dailyReviewLimit', 10);
  await click('Start Review');
  await vi.waitFor(() => expect(host.textContent).toContain('1 / 16'));
  await click('Flip Card (Space)');
  await rate('Good');
  await vi.waitFor(() => expect(host.textContent).toContain('2 / 16'));

  await close();
  await open('flashcards');
  await click('Start Review');
  await vi.waitFor(() => expect(host.textContent).toContain('1 / 15')); // 4 new, 10 reviews, 1 lapse
  await click('Flip Card (Space)');
  await rate('Good');
  await click('Undo Answer'); // gives the new card back
  await click('Close');
  await click('Start Review');
  await vi.waitFor(() => expect(host.textContent).toContain('1 / 15'));
});

it('Exams: an edit keeps the ticks with their topics, and deleted samples stay deleted', async () => {
  await open('exams');
  const [exam, other] = await all('exams');
  await ctx.storage.collection('exams').delete(other.id);
  const topics = ['A', 'B', 'C'].map((title, i) => ({ id: title, title, done: i === 0 }));
  await ctx.storage.collection('exams').put({ ...exam, topics, notes: 'bring a pen' });
  await close();
  await open('exams');
  await click('Edit Exam');
  await fill(5, 'New\nA\nB, longer\nC'); // one more line above the ticked topic
  await save();
  const ticks = async () => (await all('exams'))[0].topics.map((/** @type {any} */ x) => [x.title, x.done]);
  await vi.waitFor(async () => expect(await ticks()).toHaveLength(4));
  expect(await ticks()).toEqual([
    ['New', false],
    ['A', true],
    ['B, longer', false],
    ['C', false],
  ]);
  expect((await all('exams'))[0].notes).toBe('bring a pen');

  await system.commands.execute('exams.new'); // the window is already open
  await fill(0, 'Maths');
  await save();
  await vi.waitFor(async () => expect(await all('exams')).toHaveLength(2));
  for (const e of await all('exams')) await ctx.storage.collection('exams').delete(e.id);
  await close();
  await open('exams');
  await vi.waitFor(() => expect(host.textContent).toContain('No exams scheduled'));
});

it('Habits: a reminder is set, changed and removed with its habit', async () => {
  await open('habits');
  await system.commands.execute('habits.new'); // the window is already open
  await fill(0, 'Read');
  await fill(2, 'weekdays');
  await fill(7, '08:30');
  await save();
  await vi.waitFor(async () => expect(await ctx.scheduler.list()).toHaveLength(1));
  const [job] = await ctx.scheduler.list();
  expect(job).toMatchObject({ title: 'Read', rule: { freq: 'weekly', byWeekday: [1, 2, 3, 4, 5] } });
  const next = new Date(job.nextAt);
  expect([next.getHours(), next.getMinutes(), next.getDay() % 6 > 0]).toEqual([8, 30, true]);

  await click('Edit Habit');
  await fill(0, 'Read more');
  await save();
  await vi.waitFor(async () => expect(await ctx.scheduler.list()).toMatchObject([{ title: 'Read more' }]));
  vi.stubGlobal('confirm', () => true);
  await vi.waitFor(() => expect(host.textContent).toContain('Read more'));
  await click('Delete Habit');
  await vi.waitFor(async () => expect(await all('habits')).toEqual([]));
  await vi.waitFor(async () => expect(await ctx.scheduler.list()).toEqual([]));
});

it('Bookmarks: the search field stays, the title follows the address until one is typed', async () => {
  await open('bookmarks');
  await system.commands.execute('bookmarks.new'); // the window is already open
  for (const url of ['https://e', 'https://example.org/x']) await fill(0, url);
  await fill(2, 'Dev');
  await save();
  await vi.waitFor(async () =>
    expect(await all('bookmarks')).toMatchObject([{ title: 'example.org', collection: 'Dev' }]),
  );
  await vi.waitFor(() => expect(host.textContent).toContain('Dev'));

  const search = /** @type {HTMLInputElement} */ (host.querySelector('main input'));
  await fill(0, 'nothing', () => host.querySelector('main'));
  await vi.waitFor(() => expect(host.textContent).toContain('No bookmarks saved'));
  expect(search.isConnected).toBe(true);
  await fill(0, '', () => host.querySelector('main'));

  /** @type {HTMLElement[]} */ ([...host.querySelectorAll('.nx-bm-nav-item')]).at(-1)?.click(); // "Dev"
  await ctx.storage.collection('bookmarks').put({ ...(await all('bookmarks'))[0], collection: 'Other' });
  await vi.waitFor(() => expect(host.querySelector('.nx-bm-title')?.textContent).toBe('example.org'));
  await vi.waitFor(() => expect(host.querySelector('.is-selected')?.textContent).toContain('All Bookmarks'));
});

it('Clipboard: Copy says so, search finds a snippet, and a new clip leaves the snippet dialog open', async () => {
  Object.assign(document, { execCommand: () => true }); // jsdom cannot copy
  await open('clipboard');
  await ctx.storage.collection('snippets').put({ id: 's', title: 'Mail', body: 'Kind regards', createdAt: 1 });
  await ctx.clipboard.writeText('one');
  await vi.waitFor(() => expect(host.textContent).toContain('one'));
  await click('Copy');
  await vi.waitFor(() => expect(host.textContent).toContain('Copied!'));
  await vi.waitFor(() => click(`Snippets (1)`));
  await fill(0, 'regards', () => host);
  expect(host.textContent).toContain('Mail');
  await click('New Snippet');
  await fill(0, 'Greeting', () => host.querySelector('.nx-cb-modal'));
  await ctx.clipboard.writeText('two');
  await new Promise((r) => setTimeout(r, 50));
  expect(/** @type {any} */ (host.querySelector('.nx-cb-modal input'))?.value).toBe('Greeting');
});

it('Flashcards: a deck is deleted with its cards, after a question', async () => {
  await open('flashcards');
  await vi.waitFor(async () => expect(await all('cards')).toHaveLength(3));
  const [sample] = await all('decks');
  // A deck from an older version, with fields that nothing reads.
  const old = { id: 'old', name: 'Old', color: 'cyan', newLimit: 20, reviewLimit: 100, createdAt: 1 };
  await ctx.storage.collection('decks').put(old);
  const [card] = await all('cards');
  await ctx.storage.collection('cards').put({ ...card, id: 'kept', deckId: 'old' });
  await close();
  await open('flashcards', { restoredState: { selectedDeckId: sample.id } });
  await vi.waitFor(() => expect(host.textContent).toContain('Old'));

  const confirm = vi.fn(() => false);
  vi.stubGlobal('confirm', confirm);
  await click('Delete Deck');
  await vi.waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
  expect(await all('cards')).toHaveLength(4);
  confirm.mockReturnValue(true);
  await click('Delete Deck');
  await vi.waitFor(async () => expect(await all('decks')).toEqual([old]));
  expect((await all('cards')).map((c) => c.id)).toEqual(['kept']);
  await vi.waitFor(() => expect(host.querySelector('.nx-fc-toolbar')?.textContent).toContain('Old'));
  // The app always has a deck for the next card.
  await click('Delete Deck');
  await vi.waitFor(async () => expect(await all('decks')).toMatchObject([{ name: 'New Deck' }]));
  expect(await all('cards')).toEqual([]);
});

it('Calculator: a digit after "=" or an error starts new, and AND takes a hex number', async () => {
  await open('calculator');
  const display = () => host.querySelector('.nx-calc-display')?.textContent;
  const keys = async (/** @type {string} */ s) => {
    for (const k of s) await click(k);
    return display();
  };
  expect(await keys('2+3=')).toBe('5');
  expect(await keys('+1=')).toBe('6');
  expect(await keys('7')).toBe('7');
  expect(await keys('+=')).toBe('Error');
  expect(await keys('=')).toBe('Error');
  expect(await keys('5')).toBe('5');

  await click('Programmer');
  const alert = vi.fn();
  vi.stubGlobal('alert', alert);
  const or = async (/** @type {string} */ text) => (vi.stubGlobal('prompt', () => text), click('OR'));
  await or('FF');
  await vi.waitFor(() => expect(host.textContent).toContain('255'));
  await or('xyz');
  await vi.waitFor(() => expect(alert).toHaveBeenCalled());
  expect(host.textContent).toContain('255');
});

it('Calculator: the keyboard works in the Standard and Scientific modes', async () => {
  await open('calculator');
  const display = () => host.querySelector('.nx-calc-display')?.textContent;
  const press = (/** @type {string} */ key, init = {}, target = document.body) =>
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
  const type = (/** @type {string} */ keys) => [...keys].forEach((k) => press(k));
  type('2');
  press('*', { code: 'Digit8', shiftKey: true }); // US keyboard
  press('(', { code: 'Digit8', shiftKey: true }); // German keyboard
  type('1,5+2)');
  expect(display()).toBe('2*(1.5+2)');
  press('Enter');
  expect(display()).toBe('7');
  type('/2=');
  expect(display()).toBe('3.5');
  press('Escape');
  expect(display()).toBe('0');
  type('^'); // only a key of the Scientific mode
  expect(display()).toBe('0');

  // Enter on a button with the focus presses that button.
  const scientific = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Scientific');
  press('Enter', {}, scientific);
  type('2^3=');
  expect(display()).toBe('8');

  await click('Graphing');
  type('9');
  await click('Standard');
  expect(display()).toBe('8');
});

it('Calculator: "^" is a dead key on a German keyboard, and Backspace deletes the last entry', async () => {
  await open('calculator');
  const display = () => host.querySelector('.nx-calc-display')?.textContent;
  const press = (/** @type {string} */ key, init = {}) =>
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
  await click('Scientific');
  press('2');
  press('Dead', { code: 'Backquote' });
  press('3');
  expect(display()).toBe('2^3');
  press('Dead', { code: 'Equal' }); // the accent key
  press('Backspace');
  expect(display()).toBe('2^');
  await click('sin');
  await click('pi');
  expect(display()).toBe('2^sin(pi');
  press('Backspace');
  press('Backspace');
  expect(display()).toBe('2^');
  for (let i = 0; i < 3; i++) press('Backspace');
  expect(display()).toBe('0');
  // A result or an error goes as a whole
  for (const key of ['4', '4', 'Enter', 'Backspace']) press(key);
  expect(display()).toBe('0');
});

it('Grades: an edit keeps the partial grades, and deleted samples stay away', async () => {
  await open('grades');
  await vi.waitFor(() => expect(host.textContent).toContain('ECTS counted'));
  for (const m of await all('modules')) await ctx.storage.collection('modules').delete(m.id);
  await close();
  await open('grades');
  await vi.waitFor(() => expect(host.textContent).toContain('No modules entered yet'));
  const partialGrades = [{ id: 'p', name: 'Exam', weight: 1, grade: 2 }];
  await click('New Module');
  await fill(0, 'Physics');
  await save();
  await vi.waitFor(async () => expect(await all('modules')).toHaveLength(1));
  const [module] = await all('modules');
  await ctx.storage.collection('modules').put({ ...module, partialGrades });
  await close();

  await open('grades', { restoredState: { whatIfTargetGrade: 1.5 } });
  expect(/** @type {any} */ (host.querySelector('.nx-grades-whatif-box input')).value).toBe('1.5');
  await click('Edit Module');
  await fill(3, '1.7');
  await save();
  await vi.waitFor(async () => expect(await all('modules')).toMatchObject([{ grade: 1.7, partialGrades }]));

  const { terminal } = await import('../../src/apps/grades/index.js');
  const err = vi.fn();
  expect(await terminal.grades(ctx, /** @type {any} */ ({ args: ['foo'], out: vi.fn(), err }))).toBe(1);
  expect(err).toHaveBeenCalled();
});

it('Grades: the grading scale of the settings is used', async () => {
  await open('grades');
  await vi.waitFor(() => expect(host.textContent).toContain('ECTS counted'));
  const grades = () => [...host.querySelectorAll('.nx-grades-whatif-box select')].at(-1)?.textContent;
  const target = () => /** @type {any} */ (host.querySelector('.nx-grades-whatif-box input'));
  expect(grades()).toContain('1.3');
  expect(host.textContent).toContain('★ Programming 1 (1.3)');

  await ctx.settings.set('defaultScale', 'us_gpa');
  await vi.waitFor(() => expect(host.textContent).toContain('★ Discrete Mathematics (2.0)')); // higher is better
  expect(grades()?.startsWith('4.0')).toBe(true);
  expect([target().min, target().max]).toEqual(['0', '4']);
  // It needs 0.90 in the open modules: no German grade, but one of this scale.
  await fill(0, '1', () => host.querySelector('.nx-grades-whatif-box'));
  expect(host.textContent).toContain('0.90Achievable');

  const { terminal } = await import('../../src/apps/grades/index.js');
  const out = vi.fn();
  await terminal.grades(ctx, /** @type {any} */ ({ args: ['whatif', '1'], out, err: vi.fn() }));
  expect(out).toHaveBeenLastCalledWith('Achievable: YES\n');
});

it('Timetable: the command, the course dialog and the study links', async () => {
  await open('timetable');
  for (const c of await all('courses')) await ctx.storage.collection('courses').delete(c.id);
  await close();
  await open('timetable');
  await vi.waitFor(() => expect(host.textContent).toContain('No courses'));
  await system.commands.execute('timetable.newCourse'); // the window is already open
  await fill(0, 'Betriebssysteme');
  await fill(6, '07:00'); // the day grid starts at 8
  await fill(7, '06:00');
  const alert = vi.fn();
  vi.stubGlobal('alert', alert);
  await save();
  await vi.waitFor(() => expect(alert).toHaveBeenCalled());
  expect(await all('courses')).toEqual([]);
  await fill(7, '08:30');
  await save();
  await vi.waitFor(async () => expect(await all('courses')).toHaveLength(1));
  const card = () => /** @type {HTMLElement} */ (host.querySelector('.nx-tt-card'));
  await vi.waitFor(() => expect(card().style.top).toBe('0px'));

  host.querySelector('button')?.focus();
  card().click();
  await click('Edit Course', lastModal);
  await vi.waitFor(() => expect(document.querySelectorAll('.nx-modal')).toHaveLength(1));
  expect(lastModal().contains(document.activeElement)).toBe(true); // what you type must not go behind the dialog
  await click('Cancel', lastModal);

  const timetable = { host, ctx };
  const openNote = vi.spyOn(ctx.intents, 'open').mockResolvedValue(undefined); // the editor needs a real browser
  const first = await open('flashcards');
  await ctx.storage.collection('decks').put({ id: 'other', name: 'Other', createdAt: 0 });
  await system.lifecycle.close(first, { force: true });
  await open('flashcards', { restoredState: { selectedDeckId: 'other' } });
  const cards = host;
  const deck = () => cards.querySelector('.is-selected')?.textContent;
  await vi.waitFor(() => expect(deck()).toContain('Other'));
  ({ host, ctx } = timetable);
  for (const link of ['Open Notes', 'Open Flashcards']) {
    await vi.waitFor(() => expect(document.querySelector('.nx-modal')).toBeNull());
    card().click();
    await click(link, lastModal);
  }
  await vi.waitFor(() => expect(document.querySelector('.nx-modal')).toBeNull());
  expect(await ctx.fs.readText('/home/user/Documents/Notes/Courses/Betriebssysteme/Overview.md')).toContain(
    '# Betriebssysteme',
  );
  await vi.waitFor(() => expect(deck()).toContain('Betriebssysteme'));
  expect(openNote).toHaveBeenCalled();
});

it('Timetable: a semester has its own courses, and the attendance is shown', async () => {
  await open('timetable');
  await vi.waitFor(() => expect(host.querySelectorAll('.nx-tt-card').length).toBeGreaterThan(0));
  const { terminal } = await import('../../src/apps/timetable/index.js');
  const list = async () => {
    let printed = '';
    const out = (/** @type {string} */ text) => (printed += text);
    await terminal.timetable(ctx, /** @type {any} */ ({ args: ['list'], out, err: out }));
    return printed;
  };
  expect(await list()).toContain('Operating Systems');

  await click('New Semester');
  await fill(0, 'Summer');
  await fill(1, '2027-04-01');
  await fill(2, '2027-09-30');
  await save();
  await vi.waitFor(() => expect(host.textContent).toContain('No courses'));
  await click('New Course');
  await fill(0, 'Networks');
  await save();
  const card = () => /** @type {HTMLElement} */ (host.querySelector('.nx-tt-card'));
  await vi.waitFor(() => expect(card()?.textContent).toContain('Networks'));
  expect(host.querySelector('.nx-tt-now-next-bar')?.textContent).toContain('Networks');
  expect(await list()).toContain('Networks');
  expect(await list()).not.toContain('Operating Systems');
  await close();
  await open('timetable'); // the chosen semester stays
  await vi.waitFor(() => expect(card()?.textContent).toContain('Networks'));

  const confirm = vi.fn(() => true);
  vi.stubGlobal('confirm', confirm);
  const entries = () => lastModal().querySelectorAll('li');
  card().click();
  await click('Attended', lastModal);
  await vi.waitFor(() => expect(entries()).toHaveLength(1));
  await click('Close', lastModal);
  await vi.waitFor(() => expect(document.querySelector('.nx-modal')).toBeNull());
  card().click();
  await vi.waitFor(() => expect(entries()[0]?.textContent).toContain('Attended'));
  await click('Delete Entry', () => entries()[0]);
  await vi.waitFor(async () => expect(await all('attendance')).toEqual([]));
  expect(confirm).toHaveBeenCalledTimes(1);
  await click('Cancelled', lastModal);
  await vi.waitFor(async () => expect(await all('attendance')).toHaveLength(1));
  await click('Close', lastModal);
  await vi.waitFor(() => expect(document.querySelector('.nx-modal')).toBeNull());

  await click('Edit Semester');
  await click('Delete Semester', lastModal);
  await vi.waitFor(() => expect(host.textContent).toContain('Operating Systems'));
  expect(confirm).toHaveBeenCalledTimes(2);
  expect(await all('semesters')).toMatchObject([{ active: true }]);
  expect((await all('courses')).some((c) => c.name === 'Networks')).toBe(false);
  expect(await all('attendance')).toEqual([]);
});

it('Timetable: a course in week B is in every second week of the Calendar', async () => {
  await open('timetable');
  const [course, ...rest] = await all('courses');
  for (const c of rest) await ctx.storage.collection('courses').delete(c.id);
  await ctx.storage.collection('courses').put({ ...course, weekType: 'B' });
  await close();
  await open('timetable');
  await open('calendar');
  await click('Month');
  await vi.waitFor(() => expect(host.textContent).toContain('🎓'));
  const shown = host.textContent?.match(/🎓/g)?.length ?? 0;
  expect(shown).toBeGreaterThanOrEqual(2);
  expect(shown).toBeLessThanOrEqual(3); // of the 5 or 6 weeks that a month shows
});

it('Quiz: an imported pack can be played, the time waits for the dialog, the best streak is shown', async () => {
  await open('quiz');
  const options = () => /** @type {HTMLElement[]} */ ([...host.querySelectorAll('.nx-quiz-option')]);
  const bar = () => /** @type {HTMLElement} */ (host.querySelector('.nx-quiz-timer-bar')).style.width;
  await click('Import Pack');
  const before = bar();
  await new Promise((r) => setTimeout(r, 350));
  expect(bar()).toBe(before);
  const question = { options: ['1', '2', '3', '4'], correct: 1 };
  const questions = ['One?', 'Two?', 'Three?'].map((text) => ({ ...question, text }));
  await fill(0, JSON.stringify({ title: 'Mine', questions }), () => host);
  await click('Load Pack');
  await vi.waitFor(() => expect(host.textContent).toContain('One?'));
  for (const answer of [1, 1, 0]) {
    options()[answer].click();
    await click('Next Question');
  }
  await vi.waitFor(() => expect(document.body.textContent).toContain('best streak: 2'));
});

it('Quiz: an imported pack is still there after the window closes, and can be deleted after a question', async () => {
  const pack = (text) =>
    JSON.stringify({ title: `Pack ${text}`, questions: [{ text, options: ['1', '2', '3', '4'], correct: 1 }] });
  const ask = vi.fn(() => false);
  vi.stubGlobal('confirm', ask);
  await open('quiz');
  await click('Import Pack');
  await fill(0, pack('One?'), () => host);
  await click('Load Pack');
  await vi.waitFor(() => expect(host.textContent).toContain('One?'));
  await close();

  await open('quiz');
  await vi.waitFor(() => expect(host.textContent).toContain('One?'));
  // Another pack takes its place, but not without a question
  await click('Import Pack');
  await fill(0, pack('Two?'), () => host);
  await click('Load Pack');
  await vi.waitFor(() => expect(ask).toHaveBeenCalledWith(expect.stringContaining('Pack One?')));
  expect(host.textContent).not.toContain('Two?');
  ask.mockReturnValue(true);
  await click('Delete Pack');
  await vi.waitFor(() => expect(host.textContent).not.toContain('One?'));
  await close();

  await open('quiz');
  expect(host.textContent).toContain('/');
  expect(host.textContent).not.toContain('One?');
});
