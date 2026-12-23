// @vitest-environment jsdom
// Games played by a script to the end: each finished game is saved once, and its result stays with it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GameAudio, GameScoreService } from '../../src/games/engine/index.js';
import { bootAllApps, stubBrowserGaps } from '../helpers/all-apps.js';

// The player's car steers itself to the next waypoint.
vi.mock('../../src/apps/racer/logic.js', async (original) => {
  const logic = /** @type {any} */ (await original());
  return {
    ...logic,
    stepRacer: (state, dt) => {
      const car = state.player;
      const to = state.track.waypoints[car.currentWaypoint];
      const turn = Math.sin(Math.atan2(to.y - car.y, to.x - car.x) - car.angle);
      logic.stepRacer(state, dt, { throttle: true, brake: false, left: turn < -0.05, right: turn > 0.05 });
    },
  };
});
vi.mock('../../src/apps/connectfour/logic.js', async (original) => ({
  ...(await original()),
  chooseMove: (board) => board.lastIndexOf(0) % 7 || 1, // never blocks column 0
}));
const checkers = vi.hoisted(() => ({ over: false }));
vi.mock('../../src/apps/checkers/logic.js', async (original) => {
  const logic = /** @type {any} */ (await original());
  return { ...logic, outcome: (state) => (checkers.over ? { over: true, winner: 1 } : logic.outcome(state)) };
});

let system;
let submit;
const at = (id) => /** @type {any} */ (document.querySelector(`[data-testid="${id}"]`));
const buttons = (text) => [...document.querySelectorAll('button')].filter((b) => b.textContent === text);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const key = (code) => {
  const target = document.querySelector('canvas') ?? window;
  for (const type of ['keydown', 'keyup'])
    target.dispatchEvent(new KeyboardEvent(type, { code, key: code, bubbles: true, cancelable: true }));
};

beforeEach(async () => {
  stubBrowserGaps();
  ({ system } = await bootAllApps());
  submit = vi.spyOn(GameScoreService.prototype, 'submitScore');
});
afterEach(async () => {
  checkers.over = false;
  await system.stop();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('from the start to the end, twice', () => {
  const ARROWS = ['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown'];
  let n = 0;
  it.each([
    ['invaders', () => {}],
    ['blockfall', () => key('Space')],
    ['racer', () => {}],
    ['2048', () => key(ARROWS[n++ % 4]), false],
  ])('%s', { timeout: 60_000 }, async (name, play, canPause = true) => {
    // Each frame is 50 ms of the game and comes only when the test asks: a free-running game can end during a wait.
    let now = 0;
    let frameId = 0;
    const frames = new Map();
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    vi.stubGlobal('requestAnimationFrame', (cb) => (frames.set(++frameId, cb), frameId));
    vi.stubGlobal('cancelAnimationFrame', (id) => frames.delete(id));
    const frame = async () => {
      now += 50;
      for (const [id, cb] of [...frames]) if (frames.delete(id)) cb(now);
      await new Promise((resolve) => setImmediate(resolve));
    };
    const start = async () => {
      const id = await system.lifecycle.launch(`nexus.${name}`);
      await wait(20);
      at('play')?.click();
      return id;
    };
    const pause = async () => {
      key('Escape');
      for (let i = 0; i < 5 && !at('game-pause'); i++) await frame(); // some games read keys once per frame
      expect(at('game-pause')).not.toBeNull();
    };
    const playToEnd = async () => {
      for (let i = 0; i < 60_000 && !at('game-over'); i++) {
        play();
        await frame();
      }
      await wait(20);
      expect(document.querySelectorAll('.nx-game-modal-overlay')).toHaveLength(1);
      expect(at('game-over')).not.toBeNull();
    };

    const id = await start();
    if (canPause) {
      await pause();
      at('game-resume').click();
      expect(at('game-pause')).toBeNull();
    }
    await playToEnd();
    expect(submit).toHaveBeenCalledTimes(1);

    at('game-again').click();
    if (canPause) {
      await pause();
      buttons('Restart').at(-1).click();
      expect(document.querySelector('.nx-game-modal-overlay')).toBeNull();
    }
    await playToEnd();
    expect(submit).toHaveBeenCalledTimes(2);

    const [service] = submit.mock.contexts;
    const saved = submit.mock.calls.map(([score]) => score).sort((a, b) => b - a);
    await system.lifecycle.close(id, { force: true });
    await start();
    expect((await service.getLeaderboard(submit.mock.calls[0][1])).map((e) => e.score)).toEqual(saved);
    expect(submit).toHaveBeenCalledTimes(2);
  });
});

describe('Connect Four saves a win once', () => {
  const win = async () => {
    const id = await system.lifecycle.launch('nexus.connectfour');
    const state = () =>
      document.querySelector('.nx-c4')?.getAttribute('data-state') ??
      document.querySelector('[data-state="over"]')?.getAttribute('data-state');
    for (let i = 0; i < 4; i++) {
      await vi.waitFor(() => expect(document.querySelector('[data-state="playing"]')).not.toBeNull());
      document.querySelector('[data-testid="c4-board"] button').click();
    }
    expect(state()).toBe('over');
    return id;
  };

  it('when a new game starts before its result shows', async () => {
    await win();
    at('c4-new').click();
    await wait(1300);
    expect(submit).toHaveBeenCalledOnce();
    expect(at('game-over')).toBeNull();
  });

  it('when the window closes before its result shows', async () => {
    const id = await win();
    await system.lifecycle.close(id, { force: true });
    await wait(1300);
    expect(submit).toHaveBeenCalledOnce();
    await submit.mock.results[0].value;
    expect(await submit.mock.contexts[0].getLeaderboard('medium')).toHaveLength(1);
  });
});

describe('Checkers', () => {
  it('Undo does not reopen a won game before its result shows', async () => {
    await system.lifecycle.launch('nexus.checkers');
    const move = () => {
      document.querySelector('.nx-ck-sq.movable').click();
      document.querySelector('.nx-ck-sq.target').click();
    };
    checkers.over = true;
    move();
    expect(at('ck-undo').disabled).toBe(true);
    at('ck-undo').disabled = false; // also not by a shortcut
    at('ck-undo').click();
    expect(document.querySelector('.nx-ck-sq.movable')).toBeNull();
    await vi.waitFor(() => expect(at('game-over')).not.toBeNull(), 3000);
    expect(submit).toHaveBeenCalledOnce();
  });
});

describe('Reaction Trainer', () => {
  const open = async (test) => {
    const id = await system.lifecycle.launch('nexus.reaction');
    /** @type {any} */ (document.querySelectorAll('.nx-reaction-card')[test]).click();
    return id;
  };

  it('saves a test once when the player clicks on after its last target', async () => {
    await open(1);
    const target = document.querySelector('.nx-aim-target');
    for (let i = 0; i < 35; i++) target.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    await vi.waitFor(() => expect(document.querySelector('.nx-btn-retry')).not.toBeNull());
    expect(submit).toHaveBeenCalledOnce();
  });

  it('plays no more of the sequence after the window is closed', async () => {
    const id = await open(2);
    await system.lifecycle.close(id, { force: true });
    const play = vi.spyOn(GameAudio.prototype, 'play');
    await wait(800);
    expect(play).not.toHaveBeenCalled();
  });
});

describe('by keyboard', () => {
  it('Memory cards are buttons that say what they show', async () => {
    await system.lifecycle.launch('nexus.memory');
    at('play').click();
    const card = () => document.querySelector('[aria-label^="Card 1"]');
    expect(card().tagName).toBe('BUTTON');
    expect(card().getAttribute('aria-label')).toBe('Card 1, face down');
    card().click();
    expect(card().getAttribute('aria-label')).toMatch(/^Card 1: ./);
  });

  it('the cells of the Breakout editor can be painted', async () => {
    await system.lifecycle.launch('nexus.breakout');
    buttons('Level editor')[0].click();
    const [first, second] = /** @type {any} */ (document.querySelectorAll('.nx-editor-cell'));
    first.focus();
    first.click(); // what Enter and Space do
    expect(first.getAttribute('aria-label')).toMatch(/Normal/);
    expect(second.getAttribute('aria-label')).toMatch(/Empty/);
    first.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(document.activeElement).toBe(second);
  });

  it('Tab stays in the pause menu of Sudoku', async () => {
    await system.lifecycle.launch('nexus.sudoku');
    key('Escape');
    const menu = at('game-pause');
    const behind = [...menu.parentElement.children].filter((el) => el !== menu);
    expect(behind.length).toBeGreaterThan(0);
    for (const el of behind) expect(el.hasAttribute('inert')).toBe(true);
    at('game-resume').click();
    await vi.waitFor(() => expect(behind.some((el) => el.hasAttribute('inert'))).toBe(false));
  });
});
