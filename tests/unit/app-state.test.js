// @vitest-environment jsdom
// What an app gives to the session must come back after a reload.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { bootAllApps, stubBrowserGaps } from '../helpers/all-apps.js';

let system;
/** @type {HTMLElement} */
let host;
beforeEach(async () => {
  stubBrowserGaps();
  ({ system } = await bootAllApps({ onMount: (_m, result, args) => ((host = args[0]), result) }));
}, 20000);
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
