// @vitest-environment jsdom
// Games in the running system: things that only show between a game's rules, its loop and its window.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bootAllApps, stubBrowserGaps } from '../helpers/all-apps.js';
import { BUILTIN_LEVELS, LEVEL_COLS, LEVEL_ROWS, TILE } from '../../src/apps/runner/logic.js';

const grid = vi.hoisted(() => ({ step: null }));
vi.mock('../../src/apps/griddefense/logic.js', async (original) => {
  const logic = await original();
  return { ...logic, stepSimulation: (state, dt) => (grid.step ?? logic.stepSimulation)(state, dt) };
});

let system;
beforeEach(async () => {
  stubBrowserGaps();
  ({ system } = await bootAllApps());
});
afterEach(async () => {
  grid.step = null;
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

it('Grid Defense shows the credits and allows the next wave when a wave ends without a loss', async () => {
  let ended = false;
  grid.step = (state) => {
    state.waveInProgress = !ended;
    if (ended) state.credits = 777;
  };
  await system.lifecycle.launch('nexus.griddefense');
  await wait(50);
  ended = true;
  await vi.waitFor(() => expect(document.body.textContent).toContain('777'));
  expect(buttons('Start Wave')[0].disabled).toBe(false);
});

describe('games stop while their window is minimized', () => {
  it.each(['runner', 'racer', 'griddefense', 'bubbles'])('%s: no frames', async (name) => {
    const id = await system.lifecycle.launch(`nexus.${name}`);
    await wait(50);
    const frames = vi.spyOn(globalThis, 'requestAnimationFrame');
    await wait(50);
    expect(frames).toHaveBeenCalled();
    system.lifecycle.suspend(id, 'minimized');
    frames.mockClear();
    await wait(100);
    expect(frames).not.toHaveBeenCalled();
  });

  it('Sudoku: the clock waits', async () => {
    const id = await system.lifecycle.launch('nexus.sudoku');
    buttons('Easy')[0]?.click();
    const clock = () => document.body.textContent.match(/\d+:\d\d/)?.[0];
    system.lifecycle.suspend(id, 'minimized');
    const before = clock();
    expect(before).toBeDefined();
    await wait(1200);
    expect(clock()).toBe(before);
    system.lifecycle.resume(id, 'minimized');
    await vi.waitFor(() => expect(clock()).not.toBe(before), 2000);
  });
});
