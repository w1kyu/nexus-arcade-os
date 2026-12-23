// @vitest-environment jsdom
// Every tool of the assistant, called with the real context of Chat. The test then looks in the app
// that owns the data: a tool that says "created" must have created it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bootAllApps, stubBrowserGaps } from '../helpers/all-apps.js';
import { executeToolCall, formatToolConfirmation } from '../../src/services/ai/tools.js';
import { addDays } from '../../src/apps/tasks/model.js';
import { formatLocalDate } from '../../src/ui/dates.js';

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
    expect(formatToolConfirmation('create_calendar_event', args).details).toContain('All day');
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
