// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { createEventBus } from '../../src/kernel/bus.js';
import { firstDayOfWeek, monthGrid, mount as mountCalendar } from '../../src/shell/widgets/builtin/calendar.js';
import { mount as mountClock } from '../../src/shell/widgets/builtin/clock.js';
import { countdown } from '../../src/shell/widgets/builtin/countdown.js';
import { mount as mountLauncher } from '../../src/shell/widgets/builtin/launcher.js';
import { mount as mountPomodoro } from '../../src/shell/widgets/builtin/pomodoro.js';

describe('calendar widget math', () => {
  it('builds full weeks starting on the locale’s first weekday', () => {
    // October 2026 starts on a Thursday.
    const monday = monthGrid(2026, 9, 1);
    expect(monday[0][0].toDateString()).toBe(new Date(2026, 8, 28).toDateString());
    expect(monday.at(-1)?.at(-1)?.toDateString()).toBe(new Date(2026, 10, 1).toDateString());
    expect(monday).toHaveLength(5);

    const sunday = monthGrid(2026, 9, 7);
    expect(sunday[0][0].toDateString()).toBe(new Date(2026, 8, 27).toDateString());
    expect(sunday.every((week) => week.length === 7)).toBe(true);
  });

  it('knows Monday-first and Sunday-first locales', () => {
    expect(firstDayOfWeek('de')).toBe(1);
    expect(firstDayOfWeek('en-US')).toBe(7);
  });
});

describe('countdown widget math', () => {
  const now = new Date(2026, 9, 15, 18, 0);
  it('counts whole days and hours to local midnight of the date', () => {
    expect(countdown('2026-10-20', now)).toEqual({ days: 4, hours: 6, past: false, today: false });
    expect(countdown('2026-10-16', now)).toEqual({ days: 0, hours: 6, past: false, today: false });
  });
  it('reports today and past dates', () => {
    expect(countdown('2026-10-15', now)).toMatchObject({ today: true });
    expect(countdown('2026-10-10', now)).toEqual({ days: 5, hours: 0, past: true, today: false });
  });
  it('rejects malformed dates', () => {
    expect(countdown('', now)).toBeNull();
    expect(countdown('15.10.2026', now)).toBeNull();
  });
});

describe('widgets on the desktop', () => {
  /** @param {Function} mount @param {Record<string, unknown>} [config] */
  function show(mount, config = {}) {
    const el = document.createElement('div');
    document.body.replaceChildren(el);
    /** @type {Function[]} */
    const ticks = [];
    /** @type {Function[]} */
    const listeners = [];
    const schedule = vi.fn(async () => 'job');
    const bus = createEventBus();
    const ctx = {
      guard: (/** @type {Function} */ fn) => fn,
      timers: { setInterval: (/** @type {Function} */ fn) => ticks.push(fn) },
      events: bus,
      scheduler: { schedule, cancel: async () => {} },
      widget: {
        config: { get: (k) => config[k], set: (k, v) => void (config[k] = v), onChange: (fn) => listeners.push(fn) },
        size: () => [2, 2],
        onResize() {},
      },
    };
    /** @type {any[]} */
    const apps = [];
    const registry = { list: () => apps, get: (/** @type {string} */ id) => apps.find((a) => a.id === id) };
    const sys = { i18n: { locale: 'en', region: 'de-DE' }, registry, localize: (/** @type {string} */ s) => s };
    const session = { data: { pinned: [], recentApps: [] }, onPinned() {} };
    mount(el, ctx, { t: (/** @type {string} */ k) => k, system: () => sys, session });
    const button = (/** @type {string} */ label) =>
      /** @type {HTMLElement} */ (el.querySelector(`[aria-label="${label}"]`));
    /** A setting that another tab changed. */
    const changed = (/** @type {string} */ key, /** @type {unknown} */ value) => {
      config[key] = value;
      listeners.forEach((fn) => fn(key));
    };
    return { el, button, tick: () => ticks.forEach((fn) => fn()), changed, schedule, apps, bus };
  }

  it('Pomodoro keeps the keyboard focus while it runs', async () => {
    const { button, tick } = show(mountPomodoro, { work: 25 });
    button('widgets.pomodoro.start').focus();
    button('widgets.pomodoro.start').click();
    await vi.waitFor(() => expect(button('widgets.pomodoro.pause')).toBeTruthy());
    expect(document.activeElement).toBe(button('widgets.pomodoro.pause'));
    tick();
    expect(document.activeElement).toBe(button('widgets.pomodoro.pause'));
  });

  it('Pomodoro: a double click starts one job', async () => {
    const { button, schedule } = show(mountPomodoro, { work: 25 });
    const start = button('widgets.pomodoro.start');
    start.click();
    start.click();
    await vi.waitFor(() => expect(button('widgets.pomodoro.pause')).toBeTruthy());
    expect(schedule).toHaveBeenCalledTimes(1);
  });

  it('Pomodoro follows a pause in another tab', async () => {
    const { button, changed } = show(mountPomodoro, { work: 25, state: { endAt: Date.now() + 60_000 } });
    expect(button('widgets.pomodoro.pause')).toBeTruthy();
    changed('state', { endAt: null, remaining: 60_000 });
    await vi.waitFor(() => expect(button('widgets.pomodoro.start')).toBeTruthy());
  });

  it('Launcher with all apps shows an app that is installed later', async () => {
    const { el, button, apps, bus } = show(mountLauncher, { source: 'all' });
    await vi.waitFor(() => expect(el.textContent).toBe('widgets.launcher.empty'));
    apps.push({ id: 'x', name: 'New app', icon: 'apps' });
    bus.emit('app:registered', { id: 'x' });
    await vi.waitFor(() => expect(button('New app')).toBeTruthy());
  });

  it('Calendar goes to the new month at midnight, but not away from a month that the user opened', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 6, 31, 23, 59) });
    try {
      const month = (/** @type {HTMLElement} */ el) => el.querySelector('.nx-wcal-month')?.textContent;
      const midnight = (/** @type {any} */ widget) => {
        vi.setSystemTime(new Date(2026, 7, 1, 0, 1));
        widget.tick();
        return month(widget.el);
      };
      expect(midnight(show(mountCalendar))).toBe('August 2026');
      vi.setSystemTime(new Date(2026, 6, 31, 23, 59));
      const opened = show(mountCalendar);
      opened.button('widgets.calendar.previous').click();
      expect(midnight(opened)).toBe('Juni 2026');
    } finally {
      vi.useRealTimers();
    }
  });

  it('Calendar keeps the keyboard focus and follows the region', () => {
    const { el, button } = show(mountCalendar);
    button('widgets.calendar.next').focus();
    button('widgets.calendar.next').click();
    expect(document.activeElement).toBe(button('widgets.calendar.next'));
    expect(el.querySelector('td')?.title).toMatch(/^Montag/);
  });

  it('World clock shows the half hour of a time zone', () => {
    const originalTz = process.env.TZ;
    process.env.TZ = 'Europe/Berlin';
    const { el } = show(mountClock, { style: 'world', zones: 'Asia/Kolkata' });
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
    expect(el.querySelector('small')?.textContent).toMatch(/^\+[34],5 h$/); // summer or winter time
  });

  it('Clock follows the region', () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 23, 21, 5) });
    const { el } = show(mountClock, { style: 'digital' });
    vi.useRealTimers();
    expect(el.querySelector('.nx-wclock-time')?.textContent).toBe('21:05');
  });
});
