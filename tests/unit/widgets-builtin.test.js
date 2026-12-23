// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { firstDayOfWeek, monthGrid, mount as mountCalendar } from '../../src/shell/widgets/builtin/calendar.js';
import { mount as mountClock } from '../../src/shell/widgets/builtin/clock.js';
import { countdown } from '../../src/shell/widgets/builtin/countdown.js';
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
    const ctx = {
      guard: (/** @type {Function} */ fn) => fn,
      timers: { setInterval: (/** @type {Function} */ fn) => ticks.push(fn) },
      scheduler: { schedule: async () => 'job', cancel: async () => {} },
      widget: {
        config: { get: (k) => config[k], set: (k, v) => void (config[k] = v), onChange() {} },
      },
    };
    const sys = { i18n: { locale: 'en', region: 'de-DE' } };
    mount(el, ctx, { t: (/** @type {string} */ k) => k, system: () => sys });
    const button = (/** @type {string} */ label) =>
      /** @type {HTMLElement} */ (el.querySelector(`[aria-label="${label}"]`));
    return { el, button, tick: () => ticks.forEach((fn) => fn()) };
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

  it('Calendar keeps the keyboard focus and follows the region', () => {
    const { el, button } = show(mountCalendar);
    button('widgets.calendar.next').focus();
    button('widgets.calendar.next').click();
    expect(document.activeElement).toBe(button('widgets.calendar.next'));
    expect(el.querySelector('td')?.title).toMatch(/^Montag/);
  });

  it('Clock follows the region', () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 23, 21, 5) });
    const { el } = show(mountClock, { style: 'digital' });
    vi.useRealTimers();
    expect(el.querySelector('.nx-wclock-time')?.textContent).toBe('21:05');
  });
});
