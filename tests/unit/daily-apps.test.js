// @vitest-environment jsdom
// What a user does every day in Calendar, Tasks, Calculator, Focus, Habits and Journal.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bootAllApps, stubBrowserGaps } from '../helpers/all-apps.js';
import { formatLocalDate } from '../../src/ui/dates.js';

let system;
/** @type {HTMLElement} */
let host;
/** @type {any} */
let ctx;
beforeEach(async () => {
  stubBrowserGaps();
  ({ system } = await bootAllApps({ onMount: (_m, result, args) => (([host, ctx] = args), result) }));
}, 20000);
afterEach(async () => {
  await new Promise((r) => setTimeout(r, 200)); // apps reload 150 ms after a change
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await system?.stop();
  document.body.innerHTML = '';
});

/** Closes the app and opens it again with its saved state, as a browser reload does. @param {string} appId @param {string} id */
async function reload(appId, id) {
  const restoredState = structuredClone(system.lifecycle.appState(id));
  await system.lifecycle.close(id, { force: true });
  return system.lifecycle.launch(appId, { restoredState });
}
const all = (name) => ctx.storage.collection(name).all();
/** A button by its text or its label. @param {string} name @param {ParentNode} [within] */
const button = (name, within = host) =>
  /** @type {HTMLElement} */ (
    [...within.querySelectorAll('button')].find((b) => [b.textContent, b.ariaLabel, b.title].includes(name))
  );
const answer = (kind, value) => vi.spyOn(system.dialogs, kind).mockResolvedValue(value);

describe('Calendar', () => {
  it('renames and deletes a calendar; its events move to the first one', async () => {
    await system.lifecycle.launch('nexus.calendar');
    const [event] = await all('events');
    await ctx.storage.collection('events').put({ ...event, id: 'match', calendarId: 'club' });
    // Last: when its row is there, the event is loaded too.
    await ctx.storage.collection('calendars').put({ id: 'club', name: 'Club', color: 'rose', visible: true });
    const row = (name) =>
      vi.waitFor(() => {
        const found = [...host.querySelectorAll('.nx-cal-source-row')].find((r) => r.textContent === name);
        if (!found) throw new Error(`no calendar "${name}"`);
        return found;
      });

    answer('prompt', 'Chess club');
    button('Rename calendar', await row('Club')).click();
    await row('Chess club');
    expect(await ctx.storage.collection('calendars').get('club')).toMatchObject({ name: 'Chess club' });

    const confirm = answer('confirm', false);
    button('Delete calendar', await row('Chess club')).click();
    expect(confirm.mock.calls[0][0]).toBe('Delete the calendar "Chess club"? Its events move to "Personal": 1');
    confirm.mockResolvedValue(true);
    button('Delete calendar', await row('Chess club')).click();
    await vi.waitFor(async () => expect((await all('calendars')).map((c) => c.id)).not.toContain('club'));
    expect(await ctx.storage.collection('events').get('match')).toMatchObject({ calendarId: 'personal' });
    expect(button('Delete calendar', await row('Personal'))).toBeUndefined(); // events need one calendar that stays
  });

  it('does not bring back the sample events after the user deleted them', async () => {
    const id = await system.lifecycle.launch('nexus.calendar');
    const samples = await all('events');
    expect(samples).toHaveLength(2);
    for (const event of samples) await ctx.storage.collection('events').delete(event.id);
    await system.lifecycle.close(id, { force: true });
    await system.lifecycle.launch('nexus.calendar');
    expect(await all('events')).toEqual([]);
  });

  it('keeps what the form does not show when all occurrences of an event are changed', async () => {
    const id = await system.lifecycle.launch('nexus.calendar');
    const [sample] = await all('events');
    const recurrence = { freq: 'weekly', interval: 2, byDay: ['MO', 'WE'], count: 9 };
    const dates = { startDate: '2026-05-04', endDate: '2026-05-04' };
    await ctx.storage.collection('events').put({ ...sample, ...dates, id: 'course', recurrence });
    await system.lifecycle.close(id, { force: true });

    // The occurrence of Wednesday 20 May.
    await system.lifecycle.launch('nexus.calendar', { focusDate: '2026-05-20' });
    /** @type {any} */ (host.querySelector('[data-date="2026-05-20"] [data-event-id="course"]')).click();
    const title = /** @type {HTMLInputElement} */ (host.querySelector('[aria-label="Event title"]'));
    title.value = 'Course';
    button('Save').click();
    await vi.waitFor(async () =>
      expect(await ctx.storage.collection('events').get('course')).toMatchObject({ title: 'Course', ...dates }),
    );
    expect((await ctx.storage.collection('events').get('course')).recurrence).toEqual(recurrence);
  });
});

describe('Calendar reminders', () => {
  const field = (label) =>
    [...host.querySelectorAll('.nx-field')].find((f) => f.firstChild.textContent === label).querySelector('input');
  /** The times of the reminder jobs that are set. */
  const times = async () => (await ctx.scheduler.list()).map((job) => new Date(job.nextAt).toTimeString().slice(0, 5));
  /** Opens the form of an event. */
  async function open() {
    const id = await system.lifecycle.launch('nexus.calendar', { selectEventId: 'exam' });
    await vi.waitFor(() => expect(button('Save')).toBeTruthy());
    return id;
  }

  it('follow an event that is saved, moved and deleted', async () => {
    let id = await system.lifecycle.launch('nexus.calendar');
    const [sample] = (await all('events')).filter((e) => !e.recurrence); // tomorrow
    await ctx.storage.collection('events').put({ ...sample, id: 'exam', startTime: '14:00', reminders: [15] });
    await system.lifecycle.close(id, { force: true });

    id = await open();
    button('Save').click();
    await vi.waitFor(async () => expect(await times()).toEqual(['13:45']));
    await system.lifecycle.close(id, { force: true });

    id = await open();
    field('Start time').value = '00:30';
    button('Save').click();
    await vi.waitFor(async () => expect(await times()).toEqual(['00:15']));
    await system.lifecycle.close(id, { force: true });

    await open();
    answer('confirm', true);
    button('Delete').click();
    await vi.waitFor(async () => expect(await times()).toEqual([]));
  });
});

describe('Tasks', () => {
  const nav = (name) =>
    /** @type {HTMLElement} */ (
      [...host.querySelectorAll('.nx-tasks-nav-item')].find((b) => b.children[1].textContent === name)
    );
  /** A project with one own section, one own column and one task in both. */
  async function clubProject() {
    await system.lifecycle.launch('nexus.tasks');
    const [sample] = await all('projects');
    const [task] = await all('tasks');
    await ctx.storage.collection('projects').put({
      ...sample,
      id: 'club',
      name: 'Club',
      sections: [{ id: 'games', name: 'Games' }],
      columns: [...sample.columns, { id: 'review', title: 'Review', wipLimit: 0 }],
    });
    const own = { id: 'own', title: 'Book the hall', projectId: 'club', sectionId: 'games', status: 'review' };
    await ctx.storage
      .collection('tasks')
      .put({ ...task, ...own, completed: false, dueDate: formatLocalDate(), updatedAt: Date.now() });
    await vi.waitFor(() => expect(nav('Club')).toBeTruthy());
  }
  const column = (id) => /** @type {HTMLElement} */ (host.querySelector(`[data-column="${id}"]`));

  it('shows a task of an own column on the boards outside its project', async () => {
    await clubProject();
    nav('Today').click();
    button('Kanban').click();
    expect(column('todo').textContent).toContain('Book the hall');
    nav('Club').click();
    expect(column('todo').textContent).not.toContain('Book the hall');
    expect(column('review').textContent).toContain('Book the hall');
  });

  it('deletes a section and an own column; their tasks stay', async () => {
    await clubProject();
    nav('Club').click();
    const confirm = answer('confirm', false);
    button('Delete section').click();
    expect(confirm.mock.calls[0][0]).toBe('Delete the section "Games"? Its tasks stay in the project: 1');
    confirm.mockResolvedValue(true);
    button('Delete section').click();
    const project = () => ctx.storage.collection('projects').get('club');
    await vi.waitFor(async () => expect((await project()).sections).toEqual([]));
    expect(host.textContent).toContain('Book the hall');

    button('Kanban').click();
    expect(button('Delete column', column('todo'))).toBeUndefined();
    button('Delete column', column('review')).click();
    await vi.waitFor(() => expect(column('todo').textContent).toContain('Book the hall'));
    expect((await project()).columns.map((c) => c.id)).toEqual(['todo', 'doing', 'done']);
    expect(await ctx.storage.collection('tasks').get('own')).toMatchObject({ sectionId: '', status: 'todo' });
  });

  it('shows the sections of a project without tasks', async () => {
    await clubProject();
    await ctx.storage.collection('tasks').delete('own');
    nav('Club').click();
    await vi.waitFor(() => expect(button('Delete section')).toBeTruthy());
  });
});

describe('Clipboard', () => {
  const openPinned = async () => {
    host.querySelectorAll('.nx-cb-tab')[1].click();
    await vi.waitFor(() => expect(host.querySelectorAll('.nx-cb-tab')[1].className).toContain('is-active'));
    await vi.waitFor(() => expect(button('Unpin')).toBeTruthy());
  };

  it('asks before an unpin that deletes the only copy of a text', async () => {
    await system.lifecycle.launch('nexus.clipboard');
    const pinned = ctx.storage.collection('pinned');
    const clip = { id: 'old', text: 'IBAN DE00', kind: 'text', app: 'system', at: 1, pinnedAt: 1 };
    await pinned.put(clip);
    const confirm = answer('confirm', false);
    await openPinned();
    button('Unpin').click();
    await vi.waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(await pinned.get('old')).toEqual(clip);
    confirm.mockResolvedValue(true);
    button('Unpin').click();
    await vi.waitFor(async () => expect(await all('pinned')).toEqual([]));
  });

  it('does not ask while the history still has the text', async () => {
    await system.lifecycle.launch('nexus.clipboard');
    document.execCommand = () => true; // jsdom has no clipboard
    await ctx.clipboard.writeText('milk');
    const confirm = answer('confirm', false);
    host.querySelectorAll('.nx-cb-tab')[0].click();
    await vi.waitFor(() => expect(button('Pin')).toBeTruthy());
    button('Pin').click();
    await vi.waitFor(async () => expect(await all('pinned')).toHaveLength(1));
    await openPinned();
    button('Unpin').click();
    await vi.waitFor(async () => expect(await all('pinned')).toEqual([]));
    expect(confirm).not.toHaveBeenCalled();
  });
});

describe('Calculator', () => {
  const press = (...keys) => keys.forEach((key) => button(key).click());

  it('keeps the calculation over a reload', async () => {
    const shown = () => ['.nx-calc-expr', '.nx-calc-display'].map((sel) => host.querySelector(sel)?.textContent);
    const id = await system.lifecycle.launch('nexus.calculator');
    press('Scientific', '7', '×', '6', '=');
    await reload('nexus.calculator', id);
    expect(shown()).toEqual(['7*6 =', '42']);
    expect(button('sin')).toBeTruthy();
    press('5'); // a digit after a result starts a new calculation
    expect(shown()[1]).toBe('5');
  });

  it('keeps the programmer value, the function and the statistics data', async () => {
    const id = await system.lifecycle.launch('nexus.calculator');
    const field = (selector) => host.querySelector(`.nx-calc-body ${selector}`);
    const type = (selector, value) => {
      field(selector).value = value;
      field(selector).dispatchEvent(new Event('input', { bubbles: true }));
    };
    press('Programmer', 'NOT');
    const hex = field('.nx-calc-base-val').textContent;
    press('Graphing');
    type('input', 'sin(x)');
    press('Statistics');
    type('textarea', '1, 2, 3');
    await reload('nexus.calculator', id);
    expect(field('textarea').value).toBe('1, 2, 3');
    press('Graphing');
    expect(field('input').value).toBe('sin(x)');
    press('Programmer');
    expect(field('.nx-calc-base-val').textContent).toBe(hex);
  });
});

describe('Focus', () => {
  /** Starts the timer with a clock that the test moves. */
  async function start() {
    const id = await system.lifecycle.launch('nexus.focus');
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    button('Start').click();
    return id;
  }
  const minutes = async () => (await all('sessions')).map((s) => s.durationMinutes);
  const digits = () => host.querySelector('.nx-focus-digits').textContent;
  afterEach(() => vi.useRealTimers());

  it('logs only the minutes that passed when the user ends a phase early', async () => {
    await start();
    vi.advanceTimersByTime(7 * 60_000);
    button('Finish / Next').click();
    await vi.waitFor(async () => expect(await minutes()).toEqual([7]));
    button('Focus Work').click();
    button('Finish / Next').click(); // nothing passed: nothing to log
    await vi.waitFor(() => expect(host.querySelector('.nx-focus-phase-badge').textContent).toBe('Short Break'));
    expect(await minutes()).toEqual([7]);
  });

  it('goes on while the window is minimized', async () => {
    const id = await start();
    system.lifecycle.suspend(id, 'minimized');
    vi.advanceTimersByTime(10 * 60_000);
    expect(digits()).toBe('15:00');
    vi.advanceTimersByTime(15 * 60_000);
    await vi.waitFor(async () => expect(await minutes()).toEqual([25]));
    expect(globalThis.__nexusFocusBlocker.active).toBe(false);
  });

  it('counts the time in which the browser ran no timers', async () => {
    await start();
    vi.setSystemTime(Date.now() + 5 * 60_000);
    vi.advanceTimersByTime(1000);
    expect(digits()).toBe('19:59');
    vi.setSystemTime(Date.now() + 60 * 60_000);
    vi.advanceTimersByTime(1000);
    await vi.waitFor(async () => expect(await minutes()).toEqual([25]));
  });
});

describe('A window that stays open past midnight', () => {
  beforeEach(() =>
    vi.useFakeTimers({
      toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'],
      now: new Date(2026, 2, 10, 23, 59, 30),
    }),
  );
  afterEach(() => vi.useRealTimers());
  const midnight = async () => {
    await vi.advanceTimersByTimeAsync(1000); // the reload after the first records, still on the old day
    for (let i = 0; i < 50; i++) await new Promise((done) => setImmediate(done));
    await vi.advanceTimersByTimeAsync(60_000);
  };

  it('Calendar moves on to the new day and keeps the typed text', async () => {
    await system.lifecycle.launch('nexus.calendar', { focusDate: '2026-03-10' });
    button('Day').click();
    host.querySelector('.nx-cal-quick-input').value = 'Lunch 13:00';
    await midnight();
    expect(host.querySelector('.nx-cal-mini-day.is-today').textContent).toBe('11');
    expect(host.querySelector('.nx-cal-period-title').textContent).toContain('March 11');
    expect(host.querySelector('.nx-cal-quick-input').value).toBe('Lunch 13:00');
  });

  it('Calendar stays on the day that the user opened', async () => {
    await system.lifecycle.launch('nexus.calendar', { focusDate: '2026-03-20' });
    button('Day').click();
    await midnight();
    expect(host.querySelector('.nx-cal-period-title').textContent).toContain('March 20');
  });

  it('Tasks moves a task of yesterday to Overdue', async () => {
    await system.lifecycle.launch('nexus.tasks');
    const overdue = () => host.querySelectorAll('.nx-tasks-nav-item')[3].textContent;
    const before = overdue();
    await midnight();
    await vi.waitFor(() => expect(overdue()).not.toBe(before));
  });

  it('Habits checks in for the new day', async () => {
    await system.lifecycle.launch('nexus.habits');
    await ctx.storage
      .collection('habits')
      .put({ id: 'read', name: 'Read', freq: 'daily', color: 'blue', icon: 'book' });
    await vi.waitFor(() => expect(button('Check in')).toBeTruthy());
    button('Check in').click();
    await vi.waitFor(() => expect(button('Check in')).toBeUndefined());
    await midnight();
    await vi.waitFor(() => expect(button('Check in')).toBeTruthy());
    button('Check in').click();
    await vi.waitFor(async () => expect((await all('logs')).map((l) => l.date)).toEqual(['2026-03-10', '2026-03-11']));
  });

  it('Journal dates an empty new entry with the new day, but keeps the date of a started one', async () => {
    await system.lifecycle.launch('nexus.journal');
    const date = () => host.querySelector('input[type="date"]').value;
    expect(date()).toBe('2026-03-10');
    await midnight();
    await vi.waitFor(() => expect(date()).toBe('2026-03-11'));
    const text = host.querySelector('textarea');
    text.value = 'Late again';
    text.dispatchEvent(new Event('input', { bubbles: true }));
    vi.setSystemTime(new Date(2026, 2, 12, 0, 1));
    await midnight();
    expect(date()).toBe('2026-03-11');
  });
});
