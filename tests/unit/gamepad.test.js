// @vitest-environment jsdom
// All games poll the same gamepad: only the one in the active window may use it.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GridCursor, InputManager } from '../../src/games/engine/index.js';
import { bootAllApps, stubBrowserGaps } from '../helpers/all-apps.js';

const pad = { index: 0, axes: [0, 0], buttons: Array.from({ length: 16 }, () => ({ pressed: false, value: 0 })) };
const hold = (/** @type {number} */ button, pressed = true) => (pad.buttons[button] = { pressed, value: +pressed });
const frames = () => new Promise((resolve) => setTimeout(resolve, 60));

beforeEach(() => {
  Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad] });
});
afterEach(() => {
  pad.axes = [0, 0];
  for (const i of pad.buttons.keys()) hold(i, false);
  delete (/** @type {any} */ (navigator).getGamepads);
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function openWindow() {
  const win = document.createElement('div');
  win.className = 'nx-window is-focused';
  const game = document.createElement('div');
  win.append(game);
  document.body.append(win);
  return { win, game };
}

it('arcade games read the gamepad only in the active window', () => {
  const { win, game } = openWindow();
  const input = new InputManager(game);
  hold(0);
  pad.axes = [1, 0];
  input.update();
  expect([input.isDown('action'), input.getAxis('horizontal')]).toEqual([true, 1]);

  win.classList.remove('is-focused');
  input.update();
  expect([input.isDown('action'), input.justPressed('action'), input.getAxis('horizontal')]).toEqual([false, false, 0]);
  input.dispose();
});

it('board games read the gamepad only in the active window', async () => {
  const { win, game } = openWindow();
  const onMove = vi.fn();
  const cursor = new GridCursor(game, { size: () => ({ cols: 7, rows: 1 }), onMove, onSelect: () => {} });
  win.classList.remove('is-focused');
  hold(15);
  await frames();
  expect(onMove).not.toHaveBeenCalled();
  win.classList.add('is-focused');
  await vi.waitFor(() => expect(onMove).toHaveBeenCalled());
  cursor.dispose();
});

it('Arcade does not start a game while another window is active', async () => {
  stubBrowserGaps();
  const { system } = await bootAllApps();
  try {
    await system.lifecycle.launch('nexus.arcade');
    const win = /** @type {HTMLElement} */ (document.body.firstElementChild);
    win.classList.add('nx-window'); // the test host has plain frames
    await vi.waitFor(() => expect(win.querySelector('.nx-card-play')).not.toBeNull());
    const played = vi.fn();
    win.addEventListener('click', played, true);
    hold(0);
    await frames();
    expect(played).not.toHaveBeenCalled();
    win.classList.add('is-focused');
    await vi.waitFor(() => expect(played).toHaveBeenCalled());
  } finally {
    await system.stop();
  }
});
