// @vitest-environment jsdom
// Intervals an app starts on a click must end with its window. Before, the Clock stopwatch kept
// ticking into a closed window, and the Camera self-timer took and saved a photo after close.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bootAllApps, stubBrowserGaps } from '../helpers/all-apps.js';

let system;
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await system?.stop();
  system = undefined;
  document.body.innerHTML = '';
});

/** Records the intervals started after the call and still not cleared. */
function trackIntervals() {
  const live = new Set();
  const realSet = globalThis.setInterval;
  const realClear = globalThis.clearInterval;
  vi.stubGlobal('setInterval', (/** @type {any[]} */ ...args) => {
    const id = realSet(...args);
    live.add(id);
    return id;
  });
  vi.stubGlobal('clearInterval', (/** @type {any} */ id) => {
    live.delete(id);
    realClear(id);
  });
  return live;
}

describe('click-started intervals end with the window', () => {
  it('Clock stopwatch', { timeout: 20000 }, async () => {
    stubBrowserGaps();
    ({ system } = await bootAllApps());
    const live = trackIntervals();
    const id = await system.lifecycle.launch('nexus.clock');
    const tab = /** @type {HTMLButtonElement} */ (
      [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Stopwatch')
    );
    tab.click();
    const display = await vi.waitFor(() => {
      const el = document.querySelector('.nx-stopwatch-display');
      if (!el) throw new Error('no stopwatch');
      return el;
    });
    const start = /** @type {HTMLButtonElement} */ (display.parentElement?.querySelector('button'));
    start.click();
    await system.lifecycle.close(id, { force: true });
    expect(live.size).toBe(0);
  });

  it('Camera self-timer', { timeout: 20000 }, async () => {
    stubBrowserGaps();
    vi.stubGlobal('navigator', {
      ...navigator,
      mediaDevices: { getUserMedia: () => new Promise(() => {}), enumerateDevices: async () => [] },
    });
    ({ system } = await bootAllApps());
    const live = trackIntervals();
    const id = await system.lifecycle.launch('nexus.camera');
    const select = /** @type {HTMLSelectElement} */ (
      [...document.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.value === '3'))
    );
    select.value = '3';
    /** @type {HTMLButtonElement} */ (document.querySelector('.nx-camera-shutter')).click();
    await system.lifecycle.close(id, { force: true });
    expect(live.size).toBe(0);
  });
});
