// @vitest-environment jsdom
// What an app gives to the session must come back after a reload.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { bootAllApps, stubBrowserGaps } from '../helpers/all-apps.js';

let system;
/** @type {HTMLElement} */
let host;
/** @type {any} */
let ctx;
beforeEach(async () => {
  stubBrowserGaps();
  ({ system } = await bootAllApps({ onMount: (_m, result, args) => (([host, ctx] = args), result) }));
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await system?.stop();
  document.body.innerHTML = '';
});

const click = (text) => [...host.querySelectorAll('button')].find((b) => b.textContent === text)?.click();
/** Closes the window and opens it again with the state it saved, like a reload. */
async function reload(appId, id) {
  const restoredState = structuredClone(system.lifecycle.appState(id));
  await system.lifecycle.close(id, { force: true });
  await system.lifecycle.launch(appId, { restoredState });
}

it('Clock and Dev Tools keep the open tab', async () => {
  const clock = await system.lifecycle.launch('nexus.clock', { tab: 'timers' });
  click('Meeting Planner');
  await reload('nexus.clock', clock);
  expect(host.querySelector('.nx-clock-nav .is-primary')?.textContent).toBe('Meeting Planner');

  const pressed = () => host.querySelector('.nx-devtools-tool[aria-pressed="true"]')?.textContent;
  const devtools = await system.lifecycle.launch('nexus.devtools');
  const last = /** @type {HTMLButtonElement} */ ([...host.querySelectorAll('.nx-devtools-tool')].at(-1));
  last.click();
  await reload('nexus.devtools', devtools);
  expect(pressed()).toBe(last.textContent);
  expect(host.querySelectorAll('.nx-devtools-tool-pane:not([hidden])')).toHaveLength(1);
});

it('Calendar keeps its view', async () => {
  const id = await system.lifecycle.launch('nexus.calendar');
  click('Year');
  await reload('nexus.calendar', id);
  expect(host.querySelector('.nx-btn-group .is-primary')?.textContent).toBe('Year');
});

it('Focus keeps its phase, with the time of that phase', async () => {
  const id = await system.lifecycle.launch('nexus.focus');
  click('Short Break');
  const time = host.querySelector('.nx-focus-digits')?.textContent;
  expect(time).toMatch(/^0?5:00$/);
  await reload('nexus.focus', id);
  expect(host.querySelector('.nx-focus-digits')?.textContent).toBe(time);
});

it('Journal shows a stored entry', async () => {
  const id = await system.lifecycle.launch('nexus.journal');
  const entry = { id: '2026-08-01', date: '2026-08-01', title: 'Lake', content: 'A **long** swim', mood: 4 };
  await ctx.storage.collection('entries').put(entry);
  await reload('nexus.journal', id);
  await vi.waitFor(() => expect(host.querySelector('.nx-journal-markdown strong')?.textContent).toBe('long'));
});

it('Focus offers only apps that exist, also with an older selection', async () => {
  await system.lifecycle.launch('nexus.focus', {
    restoredState: { tab: 'blocker', blockedApps: ['nexus.browser', 'nexus.terminal'] },
  });
  const rows = [...host.querySelectorAll('.nx-focus-list .nx-focus-row')];
  expect(rows.map((row) => [row.textContent, /** @type {any} */ (row.querySelector('input')).checked])).toEqual([
    ['App Center', false],
    ['Terminal', true],
  ]);
});

it('Clock keeps the laps, and a running stopwatch goes on over a reload', async () => {
  const start = Date.now();
  const now = vi.spyOn(Date, 'now').mockReturnValue(start);
  const shown = () => host.querySelector('.nx-stopwatch-display')?.textContent;
  const id = await system.lifecycle.launch('nexus.clock', { tab: 'stopwatch' });
  click('Start');
  now.mockReturnValue(start + 60_000);
  await vi.waitFor(() => expect(shown()).toMatch(/^01:00/));
  click('Lap');
  now.mockReturnValue(start + 90_000); // the time that the reload takes counts too
  await reload('nexus.clock', id);
  click('Stopwatch');
  await vi.waitFor(() => expect(shown()).toMatch(/^01:30/));
  expect(host.querySelector('.nx-stopwatch-laps')?.textContent).toMatch(/^Lap 101:00/);
  now.mockRestore();
});
