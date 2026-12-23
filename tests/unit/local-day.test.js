// @vitest-environment jsdom
// "Today" is the day on the user's clock. It is 00:30 on 1 August in Berlin here; in UTC it is still July.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bootAllApps, stubBrowserGaps } from '../helpers/all-apps.js';
import * as budget from '../../src/apps/budget/index.js';
import * as budgetWidget from '../../src/apps/budget/widget.js';
import { computeDaysRemaining } from '../../src/apps/exams/model.js';
import * as habits from '../../src/apps/habits/index.js';
import { computeHabitStreaks, generateHabitHeatmap } from '../../src/apps/habits/model.js';
import * as habitsWidget from '../../src/apps/habits/widget.js';
import * as journal from '../../src/apps/journal/index.js';
import { computeMoodStats } from '../../src/apps/journal/model.js';
import * as journalWidget from '../../src/apps/journal/widget.js';
import { evaluateFormula } from '../../src/apps/sheets/engine.js';
import { formatValue } from '../../src/apps/sheets/model.js';
import { systemCommands } from '../../src/apps/terminal/commands/system.js';
import { computeNowAndNext, exportTimetableToICS, getBiweeklyWeekType } from '../../src/apps/timetable/model.js';

const TODAY = '2026-08-01';
const originalTz = process.env.TZ;
beforeEach(() => {
  process.env.TZ = 'Europe/Berlin';
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-07-31T22:30:00Z') });
});
afterEach(() => {
  vi.useRealTimers();
  if (originalTz === undefined) delete process.env.TZ;
  else process.env.TZ = originalTz;
});

describe('models', () => {
  it('habits: the streak and the heat map end today', () => {
    const habit = /** @type {any} */ ({ id: 'h', freq: 'daily' });
    const logs = [TODAY, '2026-07-31'].map((date) => ({
      id: `h:${date}`,
      habitId: 'h',
      date,
      value: 1,
      completed: true,
      isRestDay: false,
    }));
    expect(computeHabitStreaks(habit, logs).currentStreak).toBe(2);
    expect(generateHabitHeatmap('h', logs).at(-1)).toMatchObject({ date: TODAY, level: 4 });
    // Noon in New Zealand's summer is still the day before in UTC.
    process.env.TZ = 'Pacific/Auckland';
    const noon = new Date(2026, 0, 10, 12);
    const log = { ...logs[0], date: '2026-01-10' };
    expect(computeHabitStreaks(habit, [log], noon).currentStreak).toBe(1);
    expect(generateHabitHeatmap('h', [log], noon).at(-1)).toMatchObject({ date: '2026-01-10', level: 4 });
    expect(computeMoodStats([], noon).recentTimeline.at(-1)?.date).toBe('2026-01-10');
  });

  it('timetable: a day is in one week from its first to its last minute', () => {
    const week = (/** @type {number[]} */ ...d) => getBiweeklyWeekType(new Date(2026, d[0] - 1, d[1], d[2], d[3]));
    // Thursday 8 October starts week B; the clocks go back on 25 October.
    expect([week(10, 7, 23, 59), week(10, 8, 0, 0), week(10, 8, 23, 59)]).toEqual(['A', 'B', 'B']);
    expect([week(10, 28, 23, 59), week(10, 29, 0, 0), week(10, 29, 23, 59)]).toEqual(['B', 'A', 'A']);
  });

  it('timetable: the next course is looked up on the right day around a clock change', () => {
    const course = /** @type {any} */ ({ dayOfWeek: 4, startTime: '08:00', endTime: '09:00', weekType: 'A' });
    // From Friday 00:30, six days later is Thursday 29 October, not Wednesday 23:30.
    expect(computeNowAndNext([course], new Date(2026, 9, 23, 0, 30), 'B').next).toBe(course);
  });

  it('timetable: without a week, the week of the day counts', () => {
    const course = /** @type {any} */ ({ dayOfWeek: 4, startTime: '08:00', endTime: '09:00', weekType: 'B' });
    expect(computeNowAndNext([course], new Date(2026, 9, 8, 8, 30)).current).toBe(course); // a week B
  });

  it('timetable: an export without a semester starts today', () => {
    const course = /** @type {any} */ ({ id: 'c', name: 'C', type: 'lecture', dayOfWeek: 6, startTime: '08:00' });
    expect(exportTimetableToICS([course])).toContain('DTSTART;TZID=Europe/Berlin:20260801T080000');
  });

  it('sheets: a date is the same day in every time zone, a point in time is its local day', () => {
    const ctx = /** @type {any} */ ({});
    const parts = () => ['YEAR', 'MONTH', 'DAY'].map((fn) => evaluateFormula(`=${fn}(DATE(2026, 8, 1))`, ctx));
    const now = () => ['=NOW()', '=TODAY()'].map((f) => formatValue(evaluateFormula(f, ctx), 'date'));
    expect(parts()).toEqual([2026, 8, 1]);
    expect(now()).toEqual([TODAY, TODAY]);
    expect(formatValue(Date.now(), 'date')).toBe(TODAY);
    process.env.TZ = 'America/New_York';
    expect(parts()).toEqual([2026, 8, 1]);
    expect(now()).toEqual(['2026-07-31', '2026-07-31']);
    expect(formatValue('2026-08-01', 'date')).toBe('2026-08-01');
  });

  it('terminal: date --iso is local, with -u it is UTC', () => {
    const date = (/** @type {string[]} */ ...args) => {
      let out = '';
      systemCommands.date.run(/** @type {any} */ ({ args, out: (/** @type {string} */ s) => (out += s) }));
      return out;
    };
    expect(date('--iso')).toBe(`${TODAY}\n`);
    expect(date('-u', '-I')).toBe('2026-07-31\n');
  });
});

describe('apps', () => {
  /** @type {any} */
  let system;
  /** @type {Map<string, any>} */
  let contexts;
  beforeEach(async () => {
    stubBrowserGaps();
    contexts = new Map();
    ({ system } = await bootAllApps({ onMount: (m, result, args) => (contexts.set(m.id, args[1]), result) }));
  }, 20000);
  afterEach(async () => {
    await new Promise((r) => setTimeout(r, 200));
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    await system?.stop();
    document.body.innerHTML = '';
  });

  const open = async (/** @type {string} */ id) => {
    await system.lifecycle.launch(id);
    return contexts.get(id);
  };
  const button = (/** @type {string | RegExp} */ text, /** @type {ParentNode} */ root = document) =>
    vi.waitFor(() => {
      const found = [...root.querySelectorAll('button')].find((b) =>
        typeof text === 'string' ? b.textContent?.trim() === text : text.test(b.textContent ?? ''),
      );
      if (!found) throw new Error(`no button "${text}"`);
      return found;
    });
  const run = async (/** @type {any} */ handler, /** @type {any} */ ctx, /** @type {string[]} */ ...args) => {
    let out = '';
    const io = { args, out: (/** @type {string} */ s) => (out += s), err: (/** @type {string} */ s) => (out += s) };
    expect(await handler(ctx, io)).toBe(0);
    return out;
  };

  it('journal: terminal, widget and the new entry mean the same day', async () => {
    const ctx = await open('nexus.journal');
    await run(journal.terminal.journal, ctx, 'mood', '4');
    const entries = ctx.storage.collection('entries');
    expect(await entries.all()).toMatchObject([{ id: TODAY, date: TODAY, mood: 4 }]);
    await vi.waitFor(() => expect(document.querySelector('.nx-journal-main')?.textContent).toContain(`📅 ${TODAY}`));
    const root = document.createElement('div');
    await journalWidget.mount(root, ctx);
    expect(root.textContent).toContain(TODAY);
    (await button('🤩', root)).click();
    await vi.waitFor(async () => expect(await entries.all()).toMatchObject([{ id: TODAY, mood: 5 }]));
    (await button('New Entry')).click();
    await vi.waitFor(() =>
      expect(/** @type {any} */ (document.querySelector('.nx-journal input[type=date]')).value).toBe(TODAY),
    );
  });

  it('habits: a check-in in the terminal shows in the window and the widget', async () => {
    const ctx = await open('nexus.habits');
    await ctx.storage.collection('habits').put({ id: 'h', name: 'Read', freq: 'daily', targetValue: 1 });
    await run(habits.terminal.habit, ctx, 'done', 'Read');
    expect(await ctx.storage.collection('logs').all()).toMatchObject([{ id: `h:${TODAY}`, date: TODAY }]);
    expect(await run(habits.terminal.habit, ctx, 'list')).toContain('[DONE] Read — Streak: 1d');
    await button('Done');
    const root = document.createElement('div');
    await habitsWidget.mount(root, ctx);
    await button('✓', root);
  });

  it('budget: an expense counts in the month of its local day', async () => {
    const ctx = await open('nexus.budget');
    await ctx.storage.collection('accounts').put({ id: 'a', name: 'Cash', type: 'cash', balance: 0, currency: 'EUR' });
    await run(budget.terminal.budget, ctx, 'add', '12', 'Food');
    expect(await ctx.storage.collection('transactions').all()).toMatchObject([{ date: TODAY }]);
    expect(await run(budget.terminal.budget, ctx, 'summary')).toMatch(/Summary for 2026-08[^]*Food: .*12/);
    const root = document.createElement('div');
    await budgetWidget.mount(root, ctx);
    expect(root.textContent).toMatch(/-\D*12[.,]00/);
  });

  it('notes: the daily note has the local date', async () => {
    await open('nexus.notes');
    await system.commands.execute('notes.daily');
    expect(await system.vfs.exists(`${system.vfs.home}/Documents/Notes/${TODAY}.md`)).toBe(true);
  });

  it('exams: the examples are 14 and 28 days away', async () => {
    const ctx = await open('nexus.exams');
    const exams = await vi.waitFor(async () => {
      const all = await ctx.storage.collection('exams').all();
      expect(all).toHaveLength(2);
      return all;
    });
    expect(exams.map((/** @type {any} */ e) => computeDaysRemaining(e.date)).sort()).toEqual([14, 28]);
  });

  it('timetable: attendance is noted for the local day', async () => {
    const ctx = await open('nexus.timetable');
    await vi.waitFor(() => expect(document.querySelector('.nx-tt-card')).not.toBeNull());
    /** @type {any} */ (document.querySelector('.nx-tt-card')).click();
    (await button('Attended')).click();
    await vi.waitFor(async () =>
      expect(await ctx.storage.collection('attendance').all()).toMatchObject([{ date: TODAY }]),
    );
  });

  it('sudoku: the daily puzzle is the same just after midnight and at noon', async () => {
    await open('nexus.sudoku');
    const daily = async () => {
      (await button('Daily')).click();
      return [...document.querySelectorAll('.nx-sudoku-cell')].map((c) => c.textContent).join('.');
    };
    const early = await daily();
    vi.setSystemTime(new Date('2026-08-01T10:00:00Z'));
    expect(await daily()).toBe(early);
  });

  it('chess: the exported game has the local date', async () => {
    await open('nexus.chess');
    (await button(/export/i)).click();
    await vi.waitFor(() => expect(document.querySelector('textarea')?.value).toContain(`[Date "${TODAY}"]`));
  });
});
