// @vitest-environment jsdom
// A form for a stored record must not lose data: Save writes only what the user changed, a record that another
// window deleted stays deleted, and typed text is there again after a reload.
import { locks } from 'node:worker_threads';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bootAllApps, stubBrowserGaps } from '../helpers/all-apps.js';

let system;
/** @type {any} */
let ctx;
/** @type {HTMLElement} */
let host;
/** @type {string} */
let id;
/** @type {any} */
let alert;
const settle = (ms = 250) => new Promise((r) => setTimeout(r, ms)); // longer than the delay of a draft
const launch = async (app, args) => (id = await system.lifecycle.launch(app, args));
/** The window goes away as in a reload: nobody is asked, and its dialogs go too. */
const reload = async (app) => {
  await settle();
  await system.lifecycle.close(id, { force: true });
  document.querySelectorAll('.nx-modal-backdrop').forEach((el) => el.remove());
  await launch(app);
};

beforeEach(async () => {
  stubBrowserGaps();
  Object.defineProperty(navigator, 'locks', { value: locks, configurable: true }); // jsdom has none
  alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  const onMount = (_m, result, args) => (([host, ctx] = args), result);
  ({ system } = await bootAllApps({ onMount }));
});
afterEach(async () => {
  await settle();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await system?.stop();
  document.body.innerHTML = '';
});

/** @returns {Promise<any>} */
const find = (selector, text = '', root = /** @type {any} */ (host)) =>
  vi.waitFor(() => {
    const found = [...root.querySelectorAll(selector)].find((el) =>
      `${el.textContent} ${el.getAttribute('aria-label')}`.includes(text),
    );
    if (!found) throw new Error(`no ${selector} "${text}"`);
    return found;
  });
const press = async (label, root) => (await find('button', label, root)).click();
const dialog = () => document.querySelector('.nx-modal-backdrop:not(.is-closing) .nx-modal');
/** The field with this label, in the open dialog or else in the window. @returns {Promise<any>} */
const field = (label) =>
  vi.waitFor(() => {
    // The text of the label only, without the options of a select.
    const found = [...(dialog() ?? host).querySelectorAll('label')].find((el) =>
      [...el.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.includes(label)),
    );
    const input = found?.querySelector('input, textarea, select');
    if (!input) throw new Error(`no field ${label}`);
    return input;
  });
const type = async (label, value) => {
  const el = await field(label);
  el.value = value;
  for (const event of ['input', 'change']) el.dispatchEvent(new Event(event, { bubbles: true }));
};
const save = () => press('Save', dialog() ?? host);

const semester = { id: 's9', name: 'Winter', startDate: '2029-10-01', endDate: '2030-03-31', active: false };
const topics = ['a', 'b', 'c'].map((x) => ({ id: x, title: `Topic ${x}`, done: false }));
/** The forms that the user opens for a stored record. `elsewhere` is what another window changes meanwhile. */
const forms = [
  {
    app: 'nexus.bookmarks',
    col: 'bookmarks',
    record: { id: 'x', url: 'https://a.test/', title: 'Old', tags: [], isReadingList: true, isRead: false },
    open: () => press('Edit Bookmark'),
    typed: ['Title', 'New', 'title'],
    elsewhere: { isRead: true, tags: ['other'], collection: 'Work' },
  },
  {
    app: 'nexus.exams',
    col: 'exams',
    record: { id: 'x', moduleName: 'Old', date: '2029-01-01', time: '09:00', room: 'H1', type: 'written', topics },
    open: async () => (await find('.nx-ex-card', 'Old')).querySelector('[aria-label="Edit Exam"]').click(),
    typed: ['Module / Course Name', 'New', 'moduleName'],
    elsewhere: { room: 'H2', topics: [{ ...topics[0], done: true }, topics[1]] },
  },
  {
    app: 'nexus.grades',
    col: 'modules',
    record: { id: 'x', name: 'Old', code: 'C', ects: 5, grade: null, semester: 1, status: 'planned', attempt: 1 },
    open: async () => (await find('tr', 'Old')).querySelector('button').click(),
    typed: ['Module Name', 'New', 'name'],
    elsewhere: { grade: 1.3, status: 'passed' },
  },
  {
    app: 'nexus.timetable',
    col: 'semesters',
    record: { ...semester, name: 'Old' },
    open: async () => {
      const select = await find('select[aria-label="Active"]', 'Old');
      select.value = 's9';
      select.dispatchEvent(new Event('change'));
      await vi.waitFor(async () => expect((await ctx.storage.collection('semesters').get('s9')).active).toBe(true));
      await settle(50);
      await press('Edit Semester');
    },
    typed: ['Semester Name', 'New', 'name'],
    elsewhere: { endDate: '2030-04-30' },
  },
  {
    app: 'nexus.timetable',
    col: 'courses',
    record: { id: 'x', name: 'Old', type: 'lecture', dayOfWeek: 5, startTime: '08:15', endTime: '09:45', room: 'A' },
    more: async () => ({
      weekType: 'all',
      color: 'cyan',
      semesterId: (await ctx.storage.collection('semesters').all())[0].id,
    }),
    open: async () => {
      (await find('.nx-tt-card', 'Old')).click();
      await press('Edit Course', document);
    },
    typed: ['Course Name', 'New', 'name'],
    elsewhere: { room: 'B', startTime: '08:30' },
  },
  {
    app: 'nexus.habits',
    col: 'habits',
    record: { id: 'x', name: 'Old', freq: 'daily', targetType: 'boolean', targetValue: 1, color: 'flame' },
    open: async () => (await find('.nx-habit-card', 'Old')).querySelector('[aria-label="Edit Habit"]').click(),
    typed: ['Habit Name', 'New', 'name'],
    elsewhere: { description: 'other', targetValue: 7 },
  },
  {
    app: 'nexus.budget',
    col: 'accounts',
    record: { id: 'x', name: 'Old', type: 'bank', currency: 'EUR', initialBalance: 5 },
    open: () => press('Edit Account: Old'),
    typed: ['Account Name', 'New', 'name'],
    elsewhere: { initialBalance: 99, currency: 'USD' },
  },
  {
    app: 'nexus.budget',
    col: 'budgets',
    record: { id: 'x', category: 'x', monthlyLimit: 50 },
    open: async () => {
      await press('Monthly Budgets');
      await press('Edit Budget: x');
    },
    typed: ['Monthly Limit', '70', 'monthlyLimit', 70],
    elsewhere: { note: 'other' },
  },
  {
    app: 'nexus.flashcards',
    col: 'cards',
    record: { id: 'x', type: 'basic', front: 'Old', back: 'b', tags: [] },
    more: async () => ({
      deckId: (await ctx.storage.collection('decks').all())[0].id,
      fsrs: (await ctx.storage.collection('cards').all())[0].fsrs,
    }),
    // The window reads the cards when it opens.
    reopen: true,
    open: async () => (await find('tr', 'Old')).querySelector('button').click(),
    typed: ['Front', 'New', 'front'],
    elsewhere: { back: 'other', tags: ['t'] },
  },
];

/** Opens the app and the form of the record. */
async function openForm({ app, col, record, more, reopen, open }) {
  await launch(app);
  const stored = { ...record, ...(await more?.()) };
  await ctx.storage.collection(col).put(stored);
  if (reopen) await reload(app);
  await settle(50);
  await open();
  return ctx.storage.collection(col);
}

describe('a record that another window changes while its form is open', () => {
  it.each(forms.map((f) => [`${f.app} ${f.col}`, f]))('%s: Save keeps the change', async (_name, form) => {
    const { record, typed, elsewhere } = form;
    const col = await openForm(form);
    const [label, value, key, stored = value] = typed;
    await type(label, value);
    await col.put({ ...(await col.get(record.id)), ...elsewhere });
    await save();
    await vi.waitFor(async () => expect((await col.get(record.id))[key]).toBe(stored));
    expect(await col.get(record.id)).toMatchObject({ ...elsewhere, [key]: stored });
    expect(alert).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(dialog()).toBeNull());
  });

  it.each(forms.map((f) => [`${f.app} ${f.col}`, f]))('%s: a deleted one stays deleted', async (_name, form) => {
    const col = await openForm(form);
    const [label, value] = form.typed;
    await type(label, value);
    await col.delete(form.record.id);
    await save();
    await vi.waitFor(() => expect(alert).toHaveBeenCalledWith(expect.stringContaining('Not saved')));
    await settle(50);
    expect(await col.get(form.record.id)).toBeUndefined();
    expect((await field(label)).value).toBe(value);
  });

  it('Exam Planner keeps the ticks when the topics are edited', async () => {
    const form = /** @type {any} */ (forms.find((f) => f.col === 'exams'));
    const exams = await openForm(form);
    await type('Topics', 'Topic a\nTopic b, part 2\nTopic c\nTopic e');
    const [a, b] = topics;
    // Meanwhile: a and b are ticked, c is removed, d is new.
    const d = { id: 'd', title: 'Topic d', done: false };
    await exams.put({ ...form.record, topics: [{ ...a, done: true }, { ...b, done: true }, d] });
    await save();
    await vi.waitFor(async () =>
      expect((await exams.get('x')).topics.map((x) => [x.title, x.done])).toEqual([
        ['Topic a', true],
        ['Topic b, part 2', true],
        ['Topic e', false],
        ['Topic d', false],
      ]),
    );
  });

  it('Flashcards: a rating and its undo keep a changed card, and a deleted one stays deleted', async () => {
    await launch('nexus.flashcards');
    const cards = ctx.storage.collection('cards');
    await press('Start Review');
    for (const card of await cards.all()) await cards.put({ ...card, back: 'other' });
    const rated = async () => (await cards.all()).filter((c) => c.fsrs.state !== 'new');
    await press('Flip Card');
    await press('Good');
    await vi.waitFor(async () => expect(await rated()).toMatchObject([{ back: 'other' }]));
    await press('Undo Answer');
    await vi.waitFor(async () => expect(await rated()).toEqual([]));
    expect((await cards.all()).every((c) => c.back === 'other')).toBe(true);
    await cards.clear();
    await press('Flip Card');
    await press('Good');
    await press('Flip Card'); // the next card
    expect(await cards.count()).toBe(0);
  });

  describe('Snippets', () => {
    const snippet = { id: 'x', title: 'Old', language: 'css', tags: ['a'], code: 'old', updated: Date.now() + 1e6 };
    const code = () => /** @type {HTMLTextAreaElement} */ (host.querySelector('.nx-snippets-code'));
    const write = (text) => {
      code().value = text;
      code().dispatchEvent(new Event('input', { bubbles: true }));
    };
    const open = async () => {
      await launch('nexus.snippets');
      const col = ctx.storage.collection('snippets');
      await col.put(snippet);
      (await find('.nx-snippet-item', 'Old')).click();
      await vi.waitFor(() => expect(code().value).toBe('old'));
      write('mine');
      return col;
    };

    it('Save keeps the change of another window, and shows it', async () => {
      const col = await open();
      await col.put({ ...snippet, title: 'Other', tags: ['b'] });
      await settle(50);
      await save();
      await vi.waitFor(async () => expect((await col.get('x')).code).toBe('mine'));
      expect(await col.get('x')).toMatchObject({ title: 'Other', tags: ['b'], language: 'css' });
      await vi.waitFor(() =>
        expect(host.querySelector('.nx-snippets-meta-bar input')).toHaveProperty('value', 'Other'),
      );
      expect(code().value).toBe('mine');
    });

    it('a deleted one stays deleted, and the text stays', async () => {
      const col = await open();
      await col.delete('x');
      await settle(50);
      await save();
      await vi.waitFor(() => expect(alert).toHaveBeenCalledWith(expect.stringContaining('Not saved')));
      expect(await col.get('x')).toBeUndefined();
      expect(code().value).toBe('mine');
    });
  });

  describe('Vault', () => {
    const password = 'a test password';
    const secrets = { username: 'me', password: 'old', url: 'https://a.test', notes: '', totpSecret: '' };
    const seal = async (data) => ({
      id: 'x',
      title: 'Entry',
      username: data.username,
      url: data.url,
      password: '',
      notes: '',
      totpSecret: '',
      isEncrypted: true,
      encryptedPayload: await ctx.crypto.encrypt(JSON.stringify(data), password),
      createdAt: 1,
      updatedAt: 1,
    });
    const open = async () => {
      await launch('nexus.vault');
      for (const input of host.querySelectorAll('input')) {
        input.value = password;
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
      const col = ctx.storage.collection('credentials');
      await col.put(await seal(secrets));
      await press('Save');
      await press('Edit Entry');
      await type('Notes', 'mine');
      return col;
    };

    it('Save keeps the password that another window changed', async () => {
      const col = await open();
      await col.put(await seal({ ...secrets, password: 'newer' }));
      await save();
      const saved = await vi.waitFor(async () => {
        const entry = await col.get('x');
        expect(entry.updatedAt).toBeGreaterThan(1);
        return entry;
      });
      expect(JSON.parse(await ctx.crypto.decryptText(saved.encryptedPayload, password))).toEqual({
        ...secrets,
        password: 'newer',
        notes: 'mine',
      });
      expect(saved).toMatchObject({ password: '', notes: '' });
    });

    it('a deleted entry stays deleted, and nothing readable is stored', async () => {
      const col = await open();
      await col.delete('x');
      await save();
      await vi.waitFor(() => expect(alert).toHaveBeenCalledWith(expect.stringContaining('Not saved')));
      expect(await col.get('x')).toBeUndefined();
      expect((await field('Notes')).value).toBe('mine');
      await settle();
      expect(JSON.stringify(await ctx.storage.kv.entries())).not.toContain('mine');
    });
  });

  describe('Tasks', () => {
    const task = { id: 'x', title: 'Old', description: '', projectId: 'inbox', priority: 4, updatedAt: 1 };
    const lists = { tags: [], subtasks: [], noteLinks: [], attachments: [], completed: false, status: 'todo' };
    const title = () => /** @type {HTMLInputElement} */ (host.querySelector('.nx-tasks-detail-head input'));
    const open = async () => {
      await launch('nexus.tasks');
      const col = ctx.storage.collection('tasks');
      await col.put({ ...task, ...lists });
      (await find('.nx-tasks-row-main', 'Old')).click();
      await vi.waitFor(() => expect(title().value).toBe('Old'));
      title().focus();
      return col;
    };

    it('a field that is saved right after the change of another window keeps that change', async () => {
      const col = await open();
      await col.put({ ...task, ...lists, description: 'other', updatedAt: Date.now() });
      title().value = 'New';
      title().dispatchEvent(new Event('change', { bubbles: true }));
      await vi.waitFor(async () => expect((await col.get('x')).title).toBe('New'));
      expect((await col.get('x')).description).toBe('other');
    });

    it('a deleted one stays deleted, and the text stays', async () => {
      const col = await open();
      await col.delete('x');
      await settle(); // the list has followed
      title().value = 'New';
      title().dispatchEvent(new Event('change', { bubbles: true }));
      await vi.waitFor(() => expect(alert).toHaveBeenCalledWith(expect.stringContaining('Not saved')));
      await settle();
      expect(await col.get('x')).toBeUndefined();
      expect(title().value).toBe('New');
    });
  });
});

/** The forms for a new record, and the ones without a record. */
const newForms = [
  ['nexus.bookmarks', 'New Bookmark', 'URL', 'https://typed.test/', 'bookmarks'],
  ['nexus.exams', 'New Exam', 'Topics', 'one\ntwo', 'exams', ['Module', 'Typed']],
  ['nexus.grades', 'New Module', 'Module Name', 'Typed', 'modules'],
  [
    'nexus.timetable',
    'New Semester',
    'Semester Name',
    'Typed',
    'semesters',
    ['Start', '2031-01-01'],
    ['End', '2031-02-01'],
  ],
  ['nexus.timetable', 'New Course', 'Course Name', 'Typed', 'courses'],
  ['nexus.habits', 'New Habit', 'Habit Name', 'Typed', 'habits'],
  ['nexus.budget', 'New Account', 'Account Name', 'Typed', 'accounts'],
  ['nexus.budget', 'New Transaction', 'Note', 'Typed', 'transactions', ['Amount', '12.5']],
];
const drafts = async () => Object.keys(await ctx.storage.kv.entries()).filter((key) => key.startsWith('draft:'));

describe('typed text and a reload', () => {
  const kept = forms.filter((f) => f.app !== 'nexus.flashcards');
  it.each(kept.map((f) => [`${f.app} ${f.col}`, f]))('%s: the edit form opens again', async (_name, form) => {
    const col = await openForm(form);
    const { app, record, typed, elsewhere } = form;
    const [label, value, key, stored = value] = typed;
    const title = dialog()?.querySelector('h2')?.textContent;
    await type(label, value);
    await settle();
    await col.put({ ...(await col.get(record.id)), ...elsewhere });
    await reload(app);
    await vi.waitFor(() => expect(dialog()?.querySelector('h2')?.textContent).toBe(title));
    expect((await field(label)).value).toBe(value);
    await save();
    // Still only the field that the user changed, on the record as it is now.
    await vi.waitFor(async () => expect((await ctx.storage.collection(form.col).get(record.id))[key]).toBe(stored));
    expect(await ctx.storage.collection(form.col).get(record.id)).toMatchObject({ ...elsewhere, [key]: stored });
    await vi.waitFor(async () => expect(await drafts()).toEqual([]));
  });

  it.each(newForms)(
    '%s "%s" opens again, and Save stores it once',
    async (app, button, label, value, name, ...more) => {
      await launch(app);
      if (name === 'transactions') {
        await ctx.storage.collection('accounts').put({ id: 'a', name: 'Bank', type: 'bank', currency: 'EUR' });
        await settle(50);
      }
      const before = await ctx.storage.collection(name).count();
      await press(button);
      for (const [other, text] of [[label, value], ...more]) await type(other, text);
      await settle();
      expect(await drafts()).toHaveLength(1);
      await reload(app);
      await vi.waitFor(() => expect(dialog()?.textContent).toContain(button));
      for (const [other, text] of [[label, value], ...more]) expect((await field(other)).value).toBe(text);
      await save();
      await vi.waitFor(async () => expect(await ctx.storage.collection(name).count()).toBe(before + 1));
      await vi.waitFor(async () => expect(await drafts()).toEqual([]));
      await reload(app);
      await settle();
      expect(dialog()).toBeNull();
    },
  );

  it('Budget: the split of expenses opens again', async () => {
    await launch('nexus.budget');
    await press('Split Expenses');
    await type('Participants', 'Ann, Ben');
    await type('Ben', '30');
    await reload('nexus.budget');
    await vi.waitFor(() => expect(dialog()).not.toBeNull());
    expect((await field('Participants')).value).toBe('Ann, Ben');
    expect((await field('Ben')).value).toBe('30');
    expect(dialog()?.textContent).toContain('Ann');
  });

  it('Budget: a transaction without any account left does not hold back the other text', async () => {
    await launch('nexus.budget');
    const accounts = ctx.storage.collection('accounts');
    await accounts.put({ id: 'a', name: 'Bank', type: 'bank', currency: 'EUR' });
    await settle(50);
    await press('New Transaction');
    await type('Note', 'Typed');
    await settle();
    for (const { id } of await accounts.all()) await accounts.delete(id);
    await reload('nexus.budget');
    await vi.waitFor(async () => expect(await drafts()).toEqual([]));
    expect(alert).not.toHaveBeenCalled();
  });

  it('Cancel, Escape and an untouched form leave nothing behind', async () => {
    await launch('nexus.exams');
    for (const leave of ['Cancel', 'Escape']) {
      await press('New Exam');
      await type('Module', 'Typed');
      if (leave === 'Cancel') await press('Cancel', dialog());
      else dialog()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await settle();
      expect(await drafts()).toEqual([]);
    }
    await press('New Exam');
    await reload('nexus.exams');
    await settle();
    expect(dialog()).toBeNull();
  });

  it('only one of two windows opens the text', async () => {
    await launch('nexus.bookmarks');
    await press('New Bookmark');
    await type('URL', 'https://typed.test/');
    await settle();
    await system.lifecycle.close(id, { force: true });
    document.querySelectorAll('.nx-modal-backdrop').forEach((el) => el.remove());
    await Promise.all([launch('nexus.bookmarks'), launch('nexus.bookmarks')]);
    await settle();
    expect(document.querySelectorAll('.nx-modal')).toHaveLength(1);
  });

  it.each([
    ['nexus.exams', 'New Exam', 'Module'],
    ['nexus.budget', 'Set Category Budget', 'Category'],
  ])('%s: a new record that was saved right before the reload does not open again', async (app, button, label) => {
    await launch(app);
    if (app === 'nexus.budget') await press('Monthly Budgets');
    await press(button);
    await type(label, 'Typed');
    await settle();
    const [key] = await drafts();
    const draft = await ctx.storage.kv.get(key);
    await save();
    await vi.waitFor(async () => expect(await drafts()).toEqual([]));
    await ctx.storage.kv.set(key, draft); // the page went away before the draft did
    await reload(app);
    await vi.waitFor(async () => expect(await drafts()).toEqual([]));
    expect(dialog()).toBeNull();
  });
});
