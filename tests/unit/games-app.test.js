// @vitest-environment jsdom
// Games in the running system: things that only show between a game's rules, its loop and its window.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { bootAllApps, stubBrowserGaps } from '../helpers/all-apps.js';
import { BUILTIN_LEVELS, LEVEL_COLS, LEVEL_ROWS, TILE } from '../../src/apps/runner/logic.js';

let system;
beforeEach(async () => {
  stubBrowserGaps();
  ({ system } = await bootAllApps());
});
afterEach(async () => {
  await system.stop();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const buttons = (text) => [...document.querySelectorAll('button')].filter((b) => b.textContent === text);

it('Pixel Runner shows the result of a level once', async () => {
  await system.lifecycle.launch('nexus.runner');
  buttons('Level Editor')[0].click();
  buttons('Import Level')[0].click();
  const data = Array(LEVEL_COLS * LEVEL_ROWS).fill(TILE.EMPTY);
  const { x, y } = BUILTIN_LEVELS[0].spawn;
  for (const row of [y, y + 1, y + 2]) data[row * LEVEL_COLS + x] = TILE.PORTAL;
  document.querySelector('textarea').value = JSON.stringify({ data });
  buttons('Import').at(-1).click();
  await wait(50);
  buttons('Play Mode')[0].click();
  await vi.waitFor(() => expect(document.querySelector('[data-result]')).not.toBeNull());
  await wait(200);
  expect(document.querySelectorAll('[data-result]')).toHaveLength(1);
});
