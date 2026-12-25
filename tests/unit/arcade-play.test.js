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
import { mount as mountRacer } from '../../src/apps/racer/index.js';
import { mount as mountRunner } from '../../src/apps/runner/index.js';
import { SnakeGame } from '../../src/apps/snake/game.js';
import { mount as mountSokoban } from '../../src/apps/sokoban/index.js';

// Runner and Racer keep their state to themselves
const steps = vi.hoisted(() => ({ runner: vi.fn(), racer: vi.fn() }));
vi.mock('../../src/apps/runner/logic.js', async (original) => {
  const logic = await original();
  return { ...logic, stepRunner: steps.runner.mockImplementation(logic.stepRunner) };
});
vi.mock('../../src/apps/racer/logic.js', async (original) => {
  const logic = await original();
  return { ...logic, stepRacer: steps.racer.mockImplementation(logic.stepRacer) };
});

const GAMES = { BlockfallGame, BreakoutGame, DrifterGame, GlideGame, InvadersGame, PongGame, SnakeGame };

const at = (id) => /** @type {any} */ (document.querySelector(`[data-testid="${id}"]`));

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

const loop = (cb) => {
  const next = (t) => ((nextFrame = next), cb(t));
  nextFrame = next;
  return () => (nextFrame = undefined);
};
const context = (locale) => ({
  achievements: { unlock() {} },
  i18n: { t: (k) => k, locale },
  timers: { loop },
});

const start = (Game, options = {}, locale = 'en') => {
  const canvas = document.createElement('canvas');
  const container = document.createElement('div');
  container.append(canvas);
  document.body.append(container);
  game = new Game(canvas, container, context(locale), options);
  return game;
};

/** Starts a game that has no class of its own. */
const startApp = async (mount) => {
  const app = await mount(document.body, context('en'));
  game = { dispose: app.unmount };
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

  it.each(Object.keys(GAMES))('%s runs after Restart in the pause menu, which is in German too', async (name) => {
    start(GAMES[name], {}, 'de');
    await vi.waitFor(() => expect(nextFrame).toBeDefined());
    press('Escape');
    frame();
    expect(at('game-resume').textContent).toBe('Weiter');
    [...document.querySelectorAll('button')].find((b) => b.textContent === 'Neustart')?.click();
    const update = vi.spyOn(game, 'update');
    for (let i = 0; i < 5; i++) frame();
    expect(update).toHaveBeenCalled();
    expect(game.isPaused ?? false).toBe(false);
    expect(at('game-pause')).toBeNull();
  });

  it.each([
    ['Invaders', InvadersGame],
    ['Glide', GlideGame],
  ])('%s opens one pause menu, and none after the end', (_, Game) => {
    start(Game);
    game.pause();
    game.pause();
    expect(document.querySelectorAll('[data-testid="game-pause"]')).toHaveLength(1);
    at('game-resume').click();
    game.gameOver = true;
    game.pause();
    expect(at('game-pause')).toBeNull();
  });

  it('Blockfall rotates with Z on German keyboards too', () => {
    start(BlockfallGame);
    const rotate = vi.spyOn(game, '_tryRotate');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', code: 'KeyY' }));
    frame();
    expect(rotate).toHaveBeenCalledWith(3);
  });

  it('Blockfall drops one piece per press of Space', () => {
    start(BlockfallGame);
    press('Space');
    for (let i = 0; i < 10; i++) frame();
    expect(game.grid.flat().filter(Boolean)).toHaveLength(4);
  });
});

describe('arcade games: the gamepad the help pages promise', () => {
  const pad = (index, pressed, axes = [0, 0]) => ({
    index,
    axes,
    buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: pressed.includes(i) })),
  });
  const connect = (...pads) =>
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => pads });
  const hold = (...pressed) => connect(pad(0, pressed));
  const frames = (n) => {
    for (let i = 0; i < n; i++) frame();
  };
  afterEach(() => delete (/** @type {any} */ (navigator).getGamepads));

  it('Invaders moves with the D-pad and fires with A', () => {
    start(InvadersGame);
    const { x } = game.player;
    hold(14, 0);
    for (let i = 0; i < 3; i++) frame();
    expect(game.player.x).toBeLessThan(x);
    expect(game.projectiles).toHaveLength(1);
  });

  it('Glide flaps with A', () => {
    start(GlideGame);
    const flap = vi.spyOn(game.glider, 'flap');
    hold(0);
    for (let i = 0; i < 3; i++) frame();
    expect(flap).toHaveBeenCalledOnce();
  });

  it('Glide waits for the first flap, also after a restart', () => {
    start(GlideGame);
    for (const restart of [false, true]) {
      if (restart) game.restart();
      const { y } = game.glider;
      for (let i = 0; i < 200; i++) frame();
      expect(game.gameOver).toBe(false);
      expect(game.glider.y).toBe(y);
      press('Space');
      for (let i = 0; i < 3; i++) frame();
      expect(game.glider.y).not.toBe(y);
    }
  });

  it('Blockfall moves, rotates, holds and drops', () => {
    start(BlockfallGame);
    const spies = ['_moveHorizontal', '_tryRotate', '_holdCurrentPiece', '_hardDrop'].map((m) => vi.spyOn(game, m));
    const [move, rotate, keep, drop] = spies;
    for (const button of [14, 15, 12, 1, 4, 0]) {
      hold(button);
      frames(3);
      hold();
      frames(2);
    }
    expect(move.mock.calls).toEqual([[-1], [1]]);
    expect(rotate.mock.calls).toEqual([[1], [3]]);
    expect(keep).toHaveBeenCalledOnce();
    expect(drop).toHaveBeenCalledOnce();
    hold(13);
    frames(3);
    expect(game.isSoftDropping).toBe(true);
  });

  it('Drifter turns, flies, fires and jumps', () => {
    start(DrifterGame);
    const { angle } = game.ship;
    const fire = vi.spyOn(game, '_firePlayerLaser');
    const jump = vi.spyOn(game, '_hyperspaceJump').mockImplementation(() => {});
    hold(15, 12, 0, 1);
    frames(3);
    expect(game.ship.angle).toBeGreaterThan(angle);
    expect(Math.hypot(game.ship.vx, game.ship.vy)).toBeGreaterThan(0);
    expect(fire).toHaveBeenCalledOnce();
    expect(jump).toHaveBeenCalledOnce();
  });

  it('Pong moves the paddle against the computer', () => {
    start(PongGame);
    const { y } = game.p1;
    hold(12);
    frames(3);
    expect(game.p1.y).toBeLessThan(y);
  });

  it('Pong gives each player the gamepad from the Arcade lobby', () => {
    start(PongGame, { mode: 'pvp', gamepads: [1, 0] });
    const { y } = game.p1;
    connect(pad(0, [], [0, 1]), pad(1, [12]));
    frames(3);
    expect(game.p1.y).toBeLessThan(y);
    expect(game.p2.y).toBeGreaterThan(y);
  });

  it('Snake turns with the stick, once per push', async () => {
    start(SnakeGame);
    await vi.waitFor(() => expect(nextFrame).toBeDefined());
    game.dir = { x: 1, y: 0 };
    game.inputBuffer = [];
    const turn = vi.spyOn(game.inputBuffer, 'push');
    connect(pad(0, [], [0, -1]));
    frames(3);
    expect(turn.mock.calls).toEqual([[{ x: 0, y: -1 }]]);
  });

  it('Pixel Runner runs and jumps', async () => {
    await startApp(mountRunner);
    frames(2);
    const [{ player }] = steps.runner.mock.lastCall;
    const { x } = player;
    steps.runner.mockClear();
    hold(15, 0);
    frames(5);
    expect(player.x).toBeGreaterThan(x);
    expect(steps.runner.mock.calls.filter(([, , input]) => input.jumpPressed)).toHaveLength(1);
  });

  it('Neon Racer steers and accelerates', async () => {
    await startApp(mountRacer);
    hold(14, 0);
    frames(3);
    expect(steps.racer.mock.lastCall[2]).toEqual({ throttle: true, brake: false, left: true, right: false });
  });

  it('Block Pusher takes one step per press, and B takes it back', async () => {
    await startApp(mountSokoban);
    hold(15);
    frames(3);
    expect(at('sk-steps').textContent).toBe('1');
    hold(1);
    frames(3);
    expect(at('sk-steps').textContent).toBe('0');
  });

  it('Start opens the pause menu and closes it', async () => {
    const wait = () => new Promise((resolve) => setTimeout(resolve, 60)); // the menu has its own frames
    start(InvadersGame);
    for (const paused of [true, false]) {
      hold(9);
      frames(3);
      await wait();
      expect(at('game-pause')).not.toBeNull();
      hold();
      await wait();
      frames(3);
      expect(at('game-pause') !== null).toBe(paused);
      expect(game.isPaused).toBe(paused);
    }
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

describe('arcade games: the end', () => {
  it('Invaders ends once, and a new game starts with its first values', async () => {
    start(InvadersGame);
    const submit = vi.spyOn(game.scores, 'submitScore');
    Object.assign(game, { elapsedTime: 90, swarmDir: -1, alienShootTimer: 0 });
    game._endGame();
    game._endGame();
    await vi.waitFor(() => expect(at('game-over')).not.toBeNull());
    expect(submit).toHaveBeenCalledOnce();
    at('game-again').click();
    expect(game).toMatchObject({ elapsedTime: 0, swarmDir: 1, alienShootTimer: 1.2 });
  });

  it('Blockfall Sprint ends once, as a win, when line 40 fills the board', async () => {
    start(BlockfallGame);
    const submit = vi.spyOn(game.scores, 'submitScore');
    Object.assign(game, { mode: 'sprint', linesCleared: 39, elapsedTime: 100 });
    for (const row of game.grid) row.fill('#fff', 0, 9);
    game.clearingLines = { rows: [game.grid.length - 1], timer: 0 };
    frame();
    frame();
    await vi.waitFor(() => expect(at('game-over')).not.toBeNull());
    expect(submit).toHaveBeenCalledOnce();
    expect(at('game-over').textContent).toMatch(/you win/i);
  });

  it('a Blockfall hard drop that completes a line locks the piece once', () => {
    start(BlockfallGame);
    game.grid.at(-1).fill('#fff');
    game.grid.at(-1).fill(null, 3, 7);
    game.currentPiece = { type: 'I', rot: 0, x: 3, y: 2 };
    game.lockTimer = game.lockDelay;
    const lock = vi.spyOn(game, '_lockPiece');
    press('Space');
    frame();
    expect(game.clearingLines).not.toBeNull();
    expect(lock).toHaveBeenCalledOnce();
  });

  it('Breakout takes no life when the last ball falls after the level is won', () => {
    start(BreakoutGame);
    game._winLevel();
    game.balls = [];
    frame();
    expect(game.lives).toBe(3);
  });

  it('the Breakout power-up Slow Ball keeps the direction', () => {
    start(BreakoutGame);
    Object.assign(game.balls[0], { vx: 600, vy: -800, stuck: false });
    game._collectPowerUp('slow');
    const [{ vx, vy }] = game.balls;
    expect(vx / vy).toBeCloseTo(-0.75);
    expect(Math.hypot(vx, vy)).toBeCloseTo(game.baseBallSpeed);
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
