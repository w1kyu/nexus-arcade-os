// @vitest-environment jsdom
// Every tool of the assistant, called with the real context of Chat. The test then looks in the app
// that owns the data: a tool that says "created" must have created it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bootAllApps, stubBrowserGaps } from '../helpers/all-apps.js';
import { TOOL_DECLARATIONS, executeToolCall, formatToolConfirmation } from '../../src/services/ai/tools.js';
import { parseFrontMatter } from '../../src/apps/notes/model.js';
import { createPersonalize } from '../../src/shell/personalize/personalize.js';
import { addDays } from '../../src/apps/tasks/model.js';
import { formatLocalDate } from '../../src/ui/dates.js';
import { appI18n } from '../helpers/i18n.js';

const { t } = await appI18n('system');
const confirmation = (/** @type {string} */ name, /** @type {any} */ args) => formatToolConfirmation(name, args, t);

let system;
/** @type {any} Chat's context */
let chat;
/** @type {Map<string, any>} */
let contexts;
beforeEach(async () => {
  stubBrowserGaps();
  contexts = new Map();
  ({ system } = await bootAllApps({ onMount: (m, result, args) => (contexts.set(m.id, args[1]), result) }));
  // As in the shell: an app that does not start gives null, not an error.
  system.commands.register({
    id: 'shell.launchApp',
    title: 'Launch',
    run: (/** @type {any} */ a) => system.lifecycle.launch(a.appId, a.args).catch(() => null),
  });
  await system.lifecycle.launch('nexus.chat');
  chat = contexts.get('nexus.chat');
}, 20000);
afterEach(async () => {
  await new Promise((r) => setTimeout(r, 200));
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await system?.stop();
  document.body.innerHTML = '';
});

const tool = (/** @type {string} */ name, /** @type {any} */ args = {}) => executeToolCall(chat, name, args);
/** The records of an app, read through its own window after the fact. */
async function records(app, collection) {
  if (!contexts.has(app)) await system.lifecycle.launch(app);
  return contexts.get(app).storage.collection(collection).all();
}
const inDays = (/** @type {number} */ n) => formatLocalDate(addDays(new Date(), n));

describe('create_calendar_event', () => {
  it.each(['closed', 'open'])('adds a timed event with a reminder while Calendar is %s', async (state) => {
    if (state === 'open') await system.lifecycle.launch('nexus.calendar');
    const date = inDays(3);
    const res = await tool('create_calendar_event', { title: 'Night shift', date, time: '23:30', duration: 90 });
    expect(res.success).toBe(true);
    const events = (await records('nexus.calendar', 'events')).filter((e) => e.title === 'Night shift');
    expect(events).toMatchObject([
      { startDate: date, startTime: '23:30', endDate: inDays(4), endTime: '01:00', allDay: false },
    ]);
    expect(await system.scheduler.list('nexus.calendar')).toMatchObject([
      { nextAt: new Date(`${date}T23:15`).getTime() },
    ]);
  });

  it('adds an all-day event without a time, as the confirmation says', async () => {
    const args = { title: 'Holiday', date: inDays(5) };
    expect(confirmation('create_calendar_event', args).details).toContain('All day');
    expect((await tool('create_calendar_event', args)).success).toBe(true);
    const events = (await records('nexus.calendar', 'events')).filter((e) => e.title === 'Holiday');
    expect(events).toMatchObject([{ startDate: args.date, endDate: args.date, allDay: true }]);
  });
});

describe('start_focus_session', () => {
  const blocker = () => /** @type {any} */ (globalThis).__nexusFocusBlocker;
  const minutesLeft = () => Math.round((blocker().endsAt - Date.now()) / 60000);

  it.each(['closed', 'open'])('starts the timer with the asked length while Focus is %s', async (state) => {
    if (state === 'open') await system.lifecycle.launch('nexus.focus');
    const res = await tool('start_focus_session', { durationMinutes: 50, taskTitle: 'Essay' });
    expect(res.success).toBe(true);
    await vi.waitFor(() => expect(blocker()?.active).toBe(true));
    expect(minutesLeft()).toBe(50);
  });

  it('does not replace a session that runs', async () => {
    await tool('start_focus_session', { durationMinutes: 50 });
    const res = await tool('start_focus_session', { durationMinutes: 10 });
    expect(res).toMatchObject({ success: false, output: expect.stringContaining('already') });
    expect(minutesLeft()).toBe(50);
  });

  it('replaces a break, and logs the work of a paused session first', async () => {
    await system.lifecycle.launch('nexus.focus');
    const button = (/** @type {RegExp} */ name) =>
      /** @type {HTMLButtonElement} */ (
        [...document.querySelectorAll('.nx-focus button')].find((b) => name.test(b.textContent ?? ''))
      );
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    try {
      await tool('start_focus_session', { durationMinutes: 50 });
      await vi.waitFor(() => expect(blocker()?.active).toBe(true));
      await vi.advanceTimersByTimeAsync(10 * 60_000);
      button(/^Pause/).click();
      await tool('start_focus_session', { durationMinutes: 20 });
      await vi.waitFor(() => expect(blocker()?.active).toBe(true));
      expect(minutesLeft()).toBe(20);
      expect(await records('nexus.focus', 'sessions')).toMatchObject([{ durationMinutes: 10 }]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('`focus start` in the Terminal starts the timer of an open window', async () => {
    await system.lifecycle.launch('nexus.terminal');
    await system.lifecycle.launch('nexus.focus');
    const io = { args: ['start'], out: () => {}, err: () => {} };
    expect(await contexts.get('nexus.terminal').system.apps.runTerminal('nexus.focus', 'focus', io)).toBe(0);
    await vi.waitFor(() => expect(blocker()?.active).toBe(true));
  });
});

describe('create_flashcards', () => {
  const cards = [
    { front: 'chat', back: 'cat' },
    { front: 'chien', back: 'dog' },
  ];
  it.each(['closed', 'open'])('stores the deck and its cards while Flashcards is %s', async (state) => {
    if (state === 'open') await system.lifecycle.launch('nexus.flashcards');
    expect((await tool('create_flashcards', { deck: 'French', cards })).success).toBe(true);
    expect((await tool('create_flashcards', { deck: 'french', cards: [{ front: 'oui', back: 'yes' }] })).success).toBe(
      true,
    );
    const decks = (await records('nexus.flashcards', 'decks')).filter((d) => /french/i.test(d.name));
    expect(decks).toHaveLength(1);
    const stored = (await records('nexus.flashcards', 'cards')).filter((c) => c.deckId === decks[0].id);
    expect(stored.map((c) => c.back).sort()).toEqual(['cat', 'dog', 'yes']);
    await vi.waitFor(() => expect(document.querySelector('.nx-fc')?.textContent).toContain('French'));
  });
});

describe('notes', () => {
  it('writes, extends and finds a note where the Notes app keeps its notes', async () => {
    const created = await tool('create_note', { title: 'Plan: A/B', content: 'Buy zinnias', tags: ['garden'] });
    expect(created).toMatchObject({ success: true });
    const path = `${system.vfs.home}/Documents/Notes/Plan- A-B.md`;
    expect(created.data.path).toBe(path);
    expect((await tool('append_to_note', { path, content: 'And tulips' })).success).toBe(true);
    expect((await tool('append_to_note', { path: 'Plan- A-B', content: 'And roses' })).success).toBe(true);
    const { meta, body } = parseFrontMatter(await system.vfs.readFile(path, { as: 'text' }));
    expect(meta).toMatchObject({ tags: ['garden'], encrypted: null });
    expect(body.trim()).toBe('Buy zinnias\n\nAnd tulips\n\nAnd roses');
    expect((await tool('search_notes', { query: 'ZINNIAS' })).data).toMatchObject([{ path }]);
  });

  it('append_to_note gives the note a new change date and keeps the rest of its header', async () => {
    const path = `${system.vfs.home}/Documents/Notes/Old.md`;
    const header = (/** @type {string} */ updated) =>
      `---\naliases: [ancient]\ncreated: 2020-01-01T00:00:00.000Z\nupdated: ${updated}\n---\n`;
    const old = '2020-01-02T00:00:00.000Z';
    await system.vfs.writeFile(path, `${header(old)}updated: my text\n`, { createParents: true });
    const start = new Date().toISOString();
    await tool('append_to_note', { path, content: 'More' });
    const raw = await system.vfs.readFile(path, { as: 'text' });
    const { updated } = parseFrontMatter(raw).meta;
    expect(updated >= start).toBe(true);
    expect(raw).toBe(`${header(updated)}updated: my text\n\nMore\n`);
    // A note without a header has the date of its file, and stays without one.
    await system.vfs.writeFile(path, 'updated: my text');
    await tool('append_to_note', { path, content: 'More' });
    expect(await system.vfs.readFile(path, { as: 'text' })).toBe('updated: my text\n\nMore\n');
  });

  it('"Index Notes" in the settings indexes that folder', async () => {
    const indexFolder = vi.spyOn(chat.ai.rag, 'indexFolder').mockResolvedValue({ indexedDocs: 0, indexedChunks: 0 });
    await system.lifecycle.launch('nexus.settings', { page: 'ai' });
    (
      await vi.waitFor(() => {
        const found = document.querySelector('[data-testid="btn-index-notes"]');
        if (!found) throw new Error('no button');
        return /** @type {HTMLButtonElement} */ (found);
      })
    ).click();
    expect(indexFolder.mock.calls[0]?.[1]).toBe(`${system.vfs.home}/Documents/Notes`);
  });

  it('refuses an encrypted note and a file that is not a note', async () => {
    const secret = `${system.vfs.home}/Documents/Notes/Secret.md`;
    const raw = '---\nencrypted: {"v":1,"cipher":"AES-GCM-256"}\n---\n';
    await system.vfs.writeFile(secret, raw, { createParents: true });
    await system.vfs.writeFile(`${system.vfs.home}/Documents/data.csv`, 'a,b');
    expect((await tool('append_to_note', { path: secret, content: 'x' })).success).toBe(false);
    expect((await tool('append_to_note', { path: '../data.csv', content: 'x' })).success).toBe(false);
    expect(await system.vfs.readFile(secret, { as: 'text' })).toBe(raw);
    expect(await system.vfs.readFile(`${system.vfs.home}/Documents/data.csv`, { as: 'text' })).toBe('a,b');
  });
});

describe('tasks', () => {
  it('lists the open tasks that are due, not the others', async () => {
    const add = (title, dueDate) => chat.commands.execute('tasks.create', { title, dueDate });
    await add('due now', inDays(0));
    await add('too late', inDays(-2));
    await add('next week', inDays(7));
    const done = await add('finished', inDays(0));
    await system.lifecycle.launch('nexus.terminal');
    const io = { args: ['done', done.id], out: () => {}, err: () => {} };
    expect(await contexts.get('nexus.terminal').system.apps.runTerminal('nexus.tasks', 'tasks', io)).toBe(0);
    const res = await tool('list_today_tasks');
    expect(res.data.map((x) => x.title).sort()).toEqual(['due now', 'too late']);
    expect(res.output).toContain('due now');
  });

  it('says the day of a task that was created without one', async () => {
    expect((await tool('create_task', { title: 'Call mum' })).output).toContain(inDays(0));
  });
});

describe('wrong arguments and failures', () => {
  it('takes a boolean that the model sends as text', () => {
    const parameters = { type: 'object', properties: { loud: { type: 'boolean' } }, required: ['loud'] };
    const decl = { name: 'test_tool', description: '', isReadOnly: true, parameters };
    TOOL_DECLARATIONS.push(decl);
    const problem = (/** @type {unknown} */ loud) => confirmation('test_tool', { loud }).summary;
    expect([true, false, 'true', 'false'].map(problem)).toEqual(['', '', '', '']);
    for (const wrong of ['yes', '1', 1]) expect(problem(wrong)).toBe('"loud" must be of type boolean');
    TOOL_DECLARATIONS.pop();
  });

  it('takes a number that the model sends as text', async () => {
    const args = { title: 'Gym', date: inDays(3), time: '10:00', duration: '90' };
    expect(confirmation('create_calendar_event', args).details).toBe('At 10:00 · 90 min');
    expect((await tool('create_calendar_event', args)).success).toBe(true);
    const events = (await records('nexus.calendar', 'events')).filter((e) => e.title === 'Gym');
    expect(events).toMatchObject([{ startTime: '10:00', endTime: '11:30' }]);
    for (const duration of ['ninety', '90 min', '0x10', '1e2', ' ', '-5', true, [90]]) {
      const res = await tool('create_calendar_event', { ...args, duration });
      expect(res, JSON.stringify(duration)).toMatchObject({ success: false });
      expect(res.output).toMatch(/^"duration" must be /);
    }
  });

  it.each([
    ['create_task', {}],
    ['create_task', { title: 'x', dueDate: 'tomorrow' }],
    ['create_task', { title: 'x', dueDate: '2027-02-30' }],
    ['create_task', { title: 'x', priority: 'urgent' }],
    ['create_calendar_event', { title: 'x' }],
    ['create_calendar_event', { title: 'x', date: '24.12.2026' }],
    ['create_calendar_event', { title: 'x', date: '2027-01-02', time: '25:00' }],
    ['create_calendar_event', { title: 'x', date: '2027-01-02', time: '10:00', duration: -5 }],
    ['create_note', { title: 'x' }],
    ['create_note', { title: 'x', content: 'y', tags: 'garden' }],
    ['create_flashcards', { deck: 'x', cards: [] }],
    ['create_flashcards', { deck: 'x', cards: [{ front: 'only one side' }] }],
    ['start_focus_session', { durationMinutes: 0 }],
    ['set_theme_or_wallpaper', {}],
    ['open_app', { appId: 'nexus.nonsense' }],
    ['no_such_tool', {}],
  ])('%s %j fails and says so', async (name, args) => {
    const res = await tool(name, args);
    expect(res.success).toBe(false);
    expect(res.output).toBeTruthy();
    expect(() => confirmation(name, args)).not.toThrow();
  });

  it('takes empty optional arguments as not given', async () => {
    expect((await tool('create_task', { title: 'Plain', dueDate: '', priority: null })).success).toBe(true);
  });
});

describe('appearance', () => {
  beforeEach(() => {
    // The commands of the real shell; the rest of it is not needed here.
    const shell = { system: () => system, t: (/** @type {string} */ k) => k, ui: {} };
    createPersonalize(/** @type {any} */ (shell));
    system.commands.register({ id: 'system.theme.pick', title: 'Theme', run: system.theme.choose });
  });
  const setting = (/** @type {string} */ key) => system.settings.get('system', key);

  it('changes the theme and the wallpaper of the system', async () => {
    const res = await tool('set_theme_or_wallpaper', { theme: 'matrix', wallpaper: 'gradient:sunset' });
    expect(res.success).toBe(true);
    expect([setting('theme'), setting('wallpaper')]).toEqual(['matrix', 'gradient:sunset']);
  });

  it('changes nothing if the wallpaper does not exist', async () => {
    const before = [setting('theme'), setting('wallpaper')];
    for (const wallpaper of ['sunset', 'live:nonsense', 'gradient:toString', 'image:/nowhere.png'])
      expect((await tool('set_theme_or_wallpaper', { theme: 'matrix', wallpaper })).success).toBe(false);
    expect((await tool('set_theme_or_wallpaper', { theme: 'dark' })).output).toContain('matrix');
    expect([setting('theme'), setting('wallpaper')]).toEqual(before);
  });
});

describe('the tool card in Chat', () => {
  const task = (/** @type {string} */ title, more = {}) => ({
    function: { name: 'create_task', arguments: JSON.stringify({ title, ...more }) },
  });
  const cards = () => [...document.querySelectorAll('.nx-chat-tool-card')].map((c) => c.textContent);
  const button = (/** @type {string} */ text) =>
    /** @type {HTMLButtonElement[]} */ ([...document.querySelectorAll('.nx-chat-tool-card button')]).filter(
      (b) => b.textContent === text,
    );
  /** Sends a message; the model answers with these tool calls. */
  async function answerWith(/** @type {any[]} */ toolCalls) {
    vi.spyOn(chat.ai, 'isAvailable').mockReturnValue(true);
    vi.spyOn(chat.ai, 'chat').mockResolvedValue({ text: '', toolCalls });
    /** @type {HTMLButtonElement} */ (document.querySelector('[data-testid="btn-new-chat"]')).click(); // draws it again
    const input = /** @type {HTMLTextAreaElement} */ (
      await vi.waitFor(() => {
        const found = document.querySelector('.nx-chat-composer-field');
        if (!found) throw new Error('no input');
        return found;
      })
    );
    input.value = 'do it';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await vi.waitFor(() => expect(cards()).toHaveLength(toolCalls.length));
  }

  it('shows a card for each call, and a double click runs a tool once', async () => {
    await answerWith([task('one'), { function: { name: 'create_task', arguments: { title: 'two' } } }]);
    const [first, second] = button('Confirm');
    first.click();
    first.click();
    second.click();
    await vi.waitFor(() => expect(button('Confirm')).toHaveLength(0));
    const titles = (await records('nexus.tasks', 'tasks')).map((x) => x.title);
    expect(titles.filter((x) => x === 'one' || x === 'two').sort()).toEqual(['one', 'two']);
  });

  it('tells the model with the next message what became of its calls', async () => {
    await answerWith([
      { id: 'call_a', ...task('one') },
      { function: { name: 'create_task', arguments: { title: 'two' } } },
      task('three'),
    ]);
    button('Confirm')[0].click();
    await vi.waitFor(() => expect(button('Confirm')).toHaveLength(2));
    button('Deny')[0].click();
    await vi.waitFor(() => expect(button('Confirm')).toHaveLength(1));
    const model = vi.spyOn(chat.ai, 'chat').mockResolvedValue({ text: 'fine' });
    model.mockClear();
    const input = /** @type {HTMLTextAreaElement} */ (document.querySelector('.nx-chat-composer-field'));
    input.value = 'and now?';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await vi.waitFor(() => expect(model).toHaveBeenCalled());
    const history = /** @type {any[]} */ (model.mock.calls[0][0]).filter((m) => m.role !== 'system');
    expect(history.map((m) => m.role).join(' ')).toBe('user assistant tool assistant tool assistant tool user');
    const calls = history.filter((m) => m.tool_calls).map((m) => m.tool_calls[0]);
    expect(calls[0]).toEqual({
      id: 'call_a',
      type: 'function',
      function: { name: 'create_task', arguments: '{"title":"one"}' },
    });
    const results = history.filter((m) => m.role === 'tool');
    expect(results.map((m) => m.tool_call_id)).toEqual(calls.map((c) => c.id));
    expect(results.map((m) => m.content)).toEqual([
      expect.stringContaining('Task "one" created'),
      expect.stringContaining('denied'),
      expect.stringContaining('not confirmed'),
    ]);
  });

  it('a chat from before the provider was set up uses a model of that provider', async () => {
    vi.stubGlobal('fetch', async () =>
      Response.json({ data: [{ id: 'claude-sonnet-5-6' }, { id: 'claude-opus-5-6' }] }),
    );
    const models = async () => (await records('nexus.chat', 'conversations')).map((c) => c.model);
    expect(await models()).toEqual(['llama3:latest']);
    const claude = { id: 'c', name: 'Claude', type: 'anthropic', defaultModel: 'claude-opus-5-6', enabled: true };
    await chat.ai.saveProfile(claude);
    await chat.ai.setActiveProfile('c');
    await vi.waitFor(async () => expect(await models()).toEqual(['claude-opus-5-6']));
  });

  it('Regenerate removes every card of the answer', async () => {
    await answerWith([task('one'), task('two')]);
    vi.spyOn(chat.ai, 'chat').mockResolvedValue({ text: 'new answer' });
    const regenerate = /** @type {HTMLButtonElement[]} */ ([
      ...document.querySelectorAll('.nx-chat-btn-action'),
    ]).filter((b) => b.textContent === 'Regenerate');
    expect(regenerate).toHaveLength(1);
    regenerate[0].click();
    await vi.waitFor(async () => {
      const { conversationId } = (await chat.storage.collection('messages').all()).find(
        (m) => m.content === 'new answer',
      );
      const left = (await chat.storage.collection('messages').all()).filter((m) => m.conversationId === conversationId);
      expect(left.map((m) => m.role).sort()).toEqual(['assistant', 'user']);
    });
    expect(cards()).toHaveLength(0);
  });

  it('does not show a failed, denied or unreadable call as done', async () => {
    await answerWith([
      task('bad', { dueDate: 'tomorrow' }),
      task('no thanks'),
      { function: { name: 'create_task', arguments: '{"title": ' } },
    ]);
    button('Confirm')[0].click();
    button('Deny').at(-1)?.click();
    await vi.waitFor(() => expect(button('Confirm')).toHaveLength(0));
    expect(document.querySelectorAll('[data-testid="tool-failed-card"]')).toHaveLength(3);
    expect(cards()).toEqual([
      expect.stringContaining('must be a date'),
      expect.stringContaining('denied'),
      expect.stringContaining('cannot be read'),
    ]);
    const stored = (await chat.storage.collection('messages').all()).filter((m) => m.toolCall);
    expect(stored.filter((m) => m.toolFailed)).toHaveLength(2);
  });
});
