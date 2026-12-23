// @vitest-environment jsdom
// Runs the arcade games as a player does: real key events, real loop, no real canvas.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BlockfallGame } from '../../src/apps/blockfall/game.js';
import { BreakoutGame } from '../../src/apps/breakout/game.js';
import { DrifterGame } from '../../src/apps/drifter/game.js';
import { Asteroid } from '../../src/apps/drifter/entities.js';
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
  const loop = (cb) => {
    const next = (t) => ((nextFrame = next), cb(t));
    nextFrame = next;
    return () => (nextFrame = undefined);
  };
  game = new Game(canvas, container, { achievements: { unlock() {} }, timers: { loop } });
  return game;
};

beforeEach(() => {
  now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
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

describe('arcade games: a timer of the old game leaves the new one alone', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
  afterEach(() => vi.useRealTimers());

  it('Breakout stays on level 1 after a restart in the moment a level is won', () => {
    start(BreakoutGame);
    game._winLevel();
    game.restart();
    vi.advanceTimersByTime(2000);
    expect(game.currentLevelIndex).toBe(0);
  });

  it('Pong keeps the first ball and gives both paddles their normal size after a restart', () => {
    start(PongGame);
    game._applyPowerUp('extend', 1);
    game._applyPowerUp('shield', 1);
    game._scoreGoal(1);
    game.restart();
    const [ball] = game.balls;
    expect([game.p1.h, game.p1.hasShield]).toEqual([game.p2.h, false]);
    vi.advanceTimersByTime(1000);
    expect(game.balls[0]).toBe(ball);
  });
});

describe('arcade games: hits count', () => {
  it('the Breakout ball breaks blocks', () => {
    start(BreakoutGame);
    const block = game.blocks[0];
    Object.assign(block, { type: 1, health: 1 });
    Object.assign(game.balls[0], { x: block.x + 20, y: block.y + 10, vx: 0, vy: -60, stuck: false });
    frame();
    expect(game.blocks).not.toContain(block);
  });

  it('a chain of explosive Breakout blocks clears every neighbour once', () => {
    start(BreakoutGame);
    for (const block of game.blocks) Object.assign(block, { type: 5, health: 1 });
    game._damageBlock(game.blocks[0]);
    expect(game.blocks).toHaveLength(0);
  });

  it('the Pong paddles return the ball', () => {
    start(PongGame);
    game.balls = [{ x: game.p1.x + game.p1.w + 5, y: game.p1.y + 40, vx: -300, vy: 0, radius: 8 }];
    frame();
    expect(game.balls[0].vx).toBeGreaterThan(0);
  });

  it('a Drifter shot splits an asteroid', () => {
    start(DrifterGame);
    game.asteroids = [new Asteroid(100, 100, 'large')];
    game.projectiles = [{ x: 100, y: 100, radius: 3, fromPlayer: true, update: () => true }];
    game._checkCollisions();
    expect(game.asteroids).toHaveLength(2);
    expect(game.score).toBe(20);
  });
});
