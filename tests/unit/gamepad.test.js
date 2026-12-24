// @vitest-environment jsdom
// All games poll the same gamepad: only the one in the active window may use it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPauseModal, GridCursor, InputManager } from '../../src/games/engine/index.js';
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

it('the pause menu stays open when its window loses the focus while Start is held', async () => {
  const { win, game } = openWindow();
  const onResume = vi.fn();
  game.append(createPauseModal({ onResume, onRestart: () => {} }));
  await frames();
  hold(9);
  await frames();
  win.classList.remove('is-focused');
  await frames();
  hold(9, false);
  win.classList.add('is-focused');
  await frames();
  expect(onResume).not.toHaveBeenCalled();
  hold(9);
  await frames();
  hold(9, false);
  await vi.waitFor(() => expect(onResume).toHaveBeenCalledOnce());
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

describe('the Arcade lobby gives each player a gamepad', () => {
  let system;
  const second = { ...pad, index: 1 };
  const players = [1, 0].map((index) => ({ device: 'gamepad', index }));
  /** Only the gamepad of this player is connected. @param {1 | 2} player */
  const turnOf = (player) =>
    Object.defineProperty(navigator, 'getGamepads', {
      configurable: true,
      value: () => (player === 1 ? [null, second] : [pad, null]),
    });
  const press = async (/** @type {number[]} */ ...buttons) => {
    for (const button of buttons) {
      hold(button);
      await frames();
      hold(button, false);
      await frames();
    }
  };
  const all = (/** @type {string} */ selector) => [...document.querySelectorAll(selector)];
  beforeEach(async () => {
    stubBrowserGaps();
    ({ system } = await bootAllApps());
  });
  afterEach(() => system.stop());

  it('in Ultimate Tic-Tac-Toe', async () => {
    await system.lifecycle.launch('nexus.uttt', { mode: 'local', players });
    const marks = () =>
      all('.nx-uttt-cell')
        .map((c) => c.textContent)
        .join('');
    turnOf(2);
    await press(0, 0);
    expect(marks()).toBe('');
    turnOf(1);
    await press(0, 0);
    expect(marks()).toBe('X');
    turnOf(2);
    await press(15, 0); // the first move sends to the same board
    expect(marks()).toMatch(/^(XO|OX)$/);
  });

  it('in Chess, also for a promotion', async () => {
    await system.lifecycle.launch('nexus.chess', { mode: 'local', players });
    const moves = () => all('.nx-chess-move').map((m) => m.textContent);
    turnOf(2);
    await press(0, 0, 12, 0);
    expect(moves()).toEqual([]);
    turnOf(1);
    await press(0, 0, 12, 0);
    expect(moves()).toEqual(['e3']);

    all('button')
      .find((b) => b.textContent === 'Import PGN')
      .click();
    all('textarea')[0].value = '1. e4 d5 2. exd5 c6 3. dxc6 Nf6 4. cxb7 Nd5';
    all('button')
      .find((b) => b.textContent === 'Import')
      .click();
    all('[data-index="9"]')[0].click(); // b7
    all('[data-index="0"]')[0].click(); // a8
    await press(15, 0); // the rook, one to the right of the queen
    expect(moves().at(-1)).toBe('bxa8=R');
  });
});

it('Enter plays at the cursor, also when the last click was on a button', async () => {
  stubBrowserGaps();
  const { system } = await bootAllApps();
  try {
    await system.lifecycle.launch('nexus.connectfour');
    const local = /** @type {HTMLElement} */ (document.querySelector('[data-testid="c4-mode-local"]'));
    local.click();
    local.focus();
    for (const key of ['ArrowRight', 'Enter'])
      document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    expect(document.querySelectorAll('[data-testid="c4-col-4"] .drop')).toHaveLength(1);
  } finally {
    await system.stop();
  }
});
