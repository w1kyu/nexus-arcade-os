// @vitest-environment jsdom
// Runs the arcade games as a player does: real key events, real loop, no real canvas.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BlockfallGame } from '../../src/apps/blockfall/game.js';
import { BreakoutGame } from '../../src/apps/breakout/game.js';
import { DrifterGame } from '../../src/apps/drifter/game.js';
import { GlideGame } from '../../src/apps/glide/game.js';
import { InvadersGame } from '../../src/apps/invaders/game.js';
import { PongGame } from '../../src/apps/pong/game.js';
import { SnakeGame } from '../../src/apps/snake/game.js';

const GAMES = { BlockfallGame, BreakoutGame, DrifterGame, GlideGame, InvadersGame, PongGame, SnakeGame };

/** @type {((now: number) => void) | undefined} */
let nextFrame;
let now = 0;
let game;

const frame = () => {
  now += 17;
  const run = nextFrame;
  nextFrame = undefined;
  run?.(now);
};

const press = (code) => {
  window.dispatchEvent(new KeyboardEvent('keydown', { code }));
  window.dispatchEvent(new KeyboardEvent('keyup', { code }));
};

const start = (Game) => {
  const canvas = document.createElement('canvas');
  const container = document.createElement('div');
  container.append(canvas);
  document.body.append(container);
  game = new Game(canvas, container, { achievements: { unlock() {} } });
  return game;
};

beforeEach(() => {
  now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.stubGlobal('requestAnimationFrame', (cb) => ((nextFrame = cb), 1));
  const context = new Proxy({}, { get: (t, k) => t[k] ?? (() => ({ addColorStop() {}, width: 0 })) });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(/** @type {any} */ (context));
});

afterEach(() => {
  game.dispose();
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('arcade games: one key press acts once', () => {
  it.each(Object.keys(GAMES))('%s goes on after Resume', async (name) => {
    start(GAMES[name]);
    await vi.waitFor(() => expect(nextFrame).toBeDefined()); // Snake reads the scores first
    press('Escape');
    frame();
    const resume = document.querySelector('[data-testid="game-resume"]');
    expect(resume).not.toBeNull();
    press('Escape'); // pressed again while paused: must not pause the game after Resume
    frame();
    /** @type {HTMLElement} */ (resume).click();
    for (let i = 0; i < 5; i++) frame();
    expect(document.querySelector('[data-testid="game-pause"]')).toBeNull();
  });

  it('Blockfall drops one piece per press of Space', () => {
    start(BlockfallGame);
    press('Space');
    for (let i = 0; i < 10; i++) frame();
    expect(game.grid.flat().filter(Boolean)).toHaveLength(4);
  });
});
