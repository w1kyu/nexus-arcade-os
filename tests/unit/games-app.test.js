// @vitest-environment jsdom
// Games in the running system: things that only show between a game's rules, its loop and its window.
import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bootAllApps, stubBrowserGaps } from '../helpers/all-apps.js';
import { dayKey, GameScoreService, openModal } from '../../src/games/engine/index.js';
import { builtInApps } from '../../src/apps/index.js';
import { BUNDLED_PUZZLES } from '../../src/apps/nonogram/puzzles.js';
import { MinesweeperBoard } from '../../src/apps/minesweeper/logic.js';
import { BUILTIN_LEVELS, LEVEL_COLS, LEVEL_ROWS, TILE } from '../../src/apps/runner/logic.js';

const grid = vi.hoisted(() => ({ step: null }));
vi.mock('../../src/apps/griddefense/logic.js', async (original) => {
  const logic = await original();
  return { ...logic, stepSimulation: (state, dt) => (grid.step ?? logic.stepSimulation)(state, dt) };
});

const racer = vi.hoisted(() => ({ input: null }));
vi.mock('../../src/apps/racer/logic.js', async (original) => {
  const logic = await original();
  return {
    ...logic,
    stepRacer: (state, dt, input) => {
      racer.input = { ...input };
      return logic.stepRacer(state, dt, input);
    },
  };
});

const bubbles = vi.hoisted(() => ({ aim: 0 }));
vi.mock('../../src/apps/bubbles/logic.js', async (original) => {
  const logic = await original();
  return {
    ...logic,
    levelColors: () => ['#123456'],
    calculateTrajectory: (x, y, angle, bounces) => {
      bubbles.aim = angle;
      return logic.calculateTrajectory(x, y, angle, bounces);
    },
  };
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

it('Pixel Runner tells which tile the editor draws', async () => {
  await system.lifecycle.launch('nexus.runner');
  buttons('Level Editor')[0].click();
  const pressed = () => [...document.querySelectorAll('.nx-runner-tile[aria-pressed="true"]')];
  const eraser = [...document.querySelectorAll('.nx-runner-tile')].at(-1);
  expect(pressed()).not.toEqual([eraser]);
  eraser.click();
  expect(pressed()).toEqual([eraser]);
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

it('Grid Defense keeps the chosen speed after a restart', async () => {
  let speed = 0;
  grid.step = (state) => (speed = state.speedMultiplier);
  await system.lifecycle.launch('nexus.griddefense');
  const select = document.querySelector('select[aria-label="Speed"]');
  select.value = '4';
  select.dispatchEvent(new Event('change'));
  await vi.waitFor(() => expect(speed).toBe(4));
  select.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  buttons('Restart')[0].click();
  await wait(50);
  expect(select.value).toBe('4');
  expect(speed).toBe(4);
});

const unlocked = async (app, id) => (await system.achievements.list(app)).find((a) => a.id === id)?.unlockedAt;

it('Grid Defense gives the achievement for a boss', async () => {
  grid.step = (state) => (state.bossesKilled = 1);
  await system.lifecycle.launch('nexus.griddefense');
  await vi.waitFor(async () => expect(await unlocked('nexus.griddefense', 'griddefense_boss_slayer')).toBeTruthy());
});

it('Hexword gives the achievement for three wins in a row', async () => {
  const { getDailyWord } = await import('../../src/apps/hexword/logic.js');
  await system.lifecycle.launch('nexus.hexword');
  const app = () => document.querySelector('[data-testid="hw-keyboard"]').closest('[tabindex]');
  for (let win = 1; win <= 3; win++) {
    expect(await unlocked('nexus.hexword', 'hexword_streak_3')).toBeFalsy();
    for (const key of [...getDailyWord('en', dayKey()), 'Enter'])
      app().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    await vi.waitFor(() => expect(document.querySelector('[data-result="won"]')).not.toBeNull());
    if (win < 3) document.querySelector('[data-testid="game-again"]').click();
  }
  await vi.waitFor(async () => expect(await unlocked('nexus.hexword', 'hexword_streak_3')).toBeTruthy());
});

it('every achievement of an app is given somewhere in its code', () => {
  const missing = builtInApps.flatMap(({ id, achievements = [] }) => {
    const dir = `src/apps/${id.replace('nexus.', '')}`;
    const code = readdirSync(dir, { recursive: true })
      .filter((file) => String(file).endsWith('.js') && file !== 'manifest.js')
      .map((file) => readFileSync(`${dir}/${file}`, 'utf8'))
      .join();
    return achievements.map((a) => a.id).filter((name) => !code.includes(name));
  });
  expect(missing).toEqual([]);
});

it('Neon Racer lets go of a key that goes up while the game is paused', async () => {
  await system.lifecycle.launch('nexus.racer');
  const canvas = document.querySelector('[data-testid="racer-canvas"]');
  canvas.focus();
  canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
  await vi.waitFor(() => expect(racer.input?.throttle).toBe(true));
  canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  document.activeElement.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowUp', bubbles: true }));
  racer.input = null;
  document.querySelector('[data-testid="game-resume"]').click();
  await vi.waitFor(() => expect(racer.input).not.toBeNull());
  expect(racer.input.throttle).toBe(false);
});

describe('Bubble Shooter', () => {
  const context = new Proxy({}, { get: (t, key) => t[key] ?? (() => ({ addColorStop() {}, width: 0 })) });
  const fills = new Set();
  beforeEach(async () => {
    fills.clear();
    Object.defineProperty(context, 'fillStyle', {
      get: () => '',
      set(v) {
        fills.add(v);
      },
      configurable: true,
    });
    HTMLCanvasElement.prototype.getContext.mockReturnValue(context);
    await system.lifecycle.launch('nexus.bubbles');
  });

  it('shoots with the colors of the level', async () => {
    await vi.waitFor(() => expect([...fills]).toContain('#123456'));
  });

  it('aims a tap at the point of the tap', async () => {
    const canvas = document.querySelector('[data-testid="bubbles-canvas"]');
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: canvas.width, height: canvas.height });
    canvas.dispatchEvent(new MouseEvent('pointerdown', { clientX: 0, clientY: canvas.height - 24 - canvas.width / 2 }));
    await vi.waitFor(() => expect(bubbles.aim).toBeCloseTo((-3 * Math.PI) / 4));
  });
});

it('keys pressed in the result dialog do not reach the game behind it', async () => {
  const root = document.createElement('div');
  const overlay = document.createElement('div');
  const onKey = vi.fn();
  root.addEventListener('keydown', onKey);
  document.body.append(root);
  openModal(root, overlay);
  expect(document.activeElement).toBe(overlay);
  overlay.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', bubbles: true }));
  expect(onKey).not.toHaveBeenCalled();
});

describe('Block Pusher', () => {
  const button = (id) => document.querySelector(`[data-testid="sk-${id}"]`);
  const exported = () => document.querySelector('[data-testid="game-dialog"] textarea')?.value;

  it('exports only a level that can be played', async () => {
    await system.lifecycle.launch('nexus.sokoban');
    button('editor').click();
    button('export').click();
    expect(exported()).toBeUndefined();

    const draw = (tool, index) => {
      buttons(tool)[0].click();
      document.querySelectorAll('[data-testid="sk-grid"] > button')[index].click();
    };
    draw('Player', 17); // moves with the next click
    draw('Player', 9);
    draw('Box', 10);
    button('export').click();
    expect(exported()).toBeUndefined(); // no goal yet
    draw('Goal', 11);
    button('export').click();
    expect(exported().split('\n').slice(0, 3)).toEqual(['########', '#@$.   #', '#      #']);
  });

  it('names the cells of the editor, shows the chosen tool and keeps the focus', async () => {
    await system.lifecycle.launch('nexus.sokoban');
    button('editor').click();
    const cell = () => /** @type {HTMLElement} */ (document.querySelectorAll('[data-testid="sk-grid"] > button')[10]);
    expect(cell().getAttribute('aria-label')).toBe('Row 2, column 3: Floor');
    buttons('Box')[0].click();
    expect(['Wall', 'Box'].map((name) => buttons(name)[0].getAttribute('aria-pressed'))).toEqual(['false', 'true']);
    cell().focus();
    cell().click();
    expect(document.activeElement).toBe(cell());
    expect(cell().getAttribute('aria-label')).toBe('Row 2, column 3: Box');
  });

  it('exports a played level with its player and boxes', async () => {
    await system.lifecycle.launch('nexus.sokoban');
    button('export').click();
    expect(exported()).toMatch(/[@+]/);
    expect(exported()).toMatch(/[$*]/);
  });
});

it('Quiz Arena plays a custom pack', async () => {
  await system.lifecycle.launch('nexus.quiz');
  buttons('Import Pack')[0].click();
  const question = { text: 'What is 2 + 2?', options: ['1', '2', '3', '4'], correct: 3 };
  document.querySelector('textarea').value = JSON.stringify({ title: 'Sums', questions: [question] });
  buttons('Load Pack')[0].click();
  await vi.waitFor(() => expect(document.body.textContent).toContain('What is 2 + 2?'));
  const options = document.querySelectorAll('.nx-quiz-option');
  expect([...options].map((o) => o.lastChild.textContent)).toEqual(question.options);
  options[3].click();
  expect(options[3].classList).toContain('correct');
});

describe('Nonogram', () => {
  const cell = (r, c) => document.querySelector(`.nx-ng-cell[data-row="${r}"][data-col="${c}"]`);
  const press = (el, button = 0) => el.dispatchEvent(new MouseEvent('pointerdown', { button, bubbles: true }));
  const moveTo = (el) => {
    document.elementFromPoint = () => el; // jsdom has no layout
    document.querySelector('.nx-ng-board').dispatchEvent(new MouseEvent('pointermove'));
  };

  it('accepts every grid that fits the clues, also with the penalty on', async () => {
    await system.lifecycle.launch('nexus.nonogram');
    document.querySelector('[data-testid="ng-penalty"]').click();
    const sword = BUNDLED_PUZZLES.find((p) => p.id === 'sword-10');
    const select = document.querySelector('[data-testid="ng-puzzle-select"]');
    select.value = String(BUNDLED_PUZZLES.indexOf(sword));
    select.dispatchEvent(new Event('change', { bubbles: true }));
    // The first two rows of the blade have the same clues, so they can change places
    const grid = [sword.solution[1], sword.solution[0], ...sword.solution.slice(2)];
    for (const [r, row] of grid.entries()) {
      for (const [c, filled] of row.entries()) if (filled) press(cell(r, c));
    }
    await vi.waitFor(() => expect(document.querySelector('[data-result]')).not.toBeNull());
    expect(document.querySelector('[data-testid="ng-errors"]').textContent).toContain('0');
  });

  it('crosses every cell of a drag with the right button', async () => {
    await system.lifecycle.launch('nexus.nonogram');
    press(cell(0, 0), 2);
    moveTo(cell(0, 1));
    expect(cell(0, 0).classList).toContain('crossed');
    expect(cell(0, 1).classList).toContain('crossed');
  });

  it('a drag gives all its cells the same state', async () => {
    await system.lifecycle.launch('nexus.nonogram');
    const release = () => document.querySelector('.nx-ng-board').dispatchEvent(new MouseEvent('pointerup'));
    press(cell(0, 1));
    release();
    press(cell(0, 0));
    for (const c of [1, 1, 2, 1]) moveTo(cell(0, c));
    release();
    moveTo(cell(0, 3));
    expect([0, 1, 2, 3].map((c) => cell(0, c).classList.contains('filled'))).toEqual([true, true, true, false]);
  });

  it('is played with the keyboard, and a mouse click still acts once', async () => {
    await system.lifecycle.launch('nexus.nonogram');
    const click = (el, detail) => el.dispatchEvent(new MouseEvent('click', { detail, bubbles: true }));
    cell(0, 0).focus();
    cell(0, 0).dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(cell(0, 1));
    click(cell(0, 1), 0); // what Enter and Space do
    expect(cell(0, 1).classList).toContain('filled');
    press(cell(0, 2));
    click(cell(0, 2), 1);
    expect(cell(0, 2).classList).toContain('filled');
  });
});

it('the pause menu shuts off the game behind it, and Resume gives the focus back', async () => {
  await system.lifecycle.launch('nexus.mahjong');
  const hint = document.querySelector('[data-testid="mahjong-hint"]');
  hint.focus();
  hint.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  const resume = document.querySelector('[data-testid="game-resume"]');
  expect(hint.closest('[inert]')).not.toBeNull();
  expect(resume.closest('[inert]')).toBeNull();
  resume.click();
  expect(hint.closest('[inert]')).toBeNull();
  expect(document.activeElement).toBe(hint);
});

it('Sudoku opens one hint or pause menu at a time, and Escape closes it', async () => {
  await system.lifecycle.launch('nexus.sudoku');
  const press = (key, code = key) => window.dispatchEvent(new KeyboardEvent('keydown', { key, code }));
  const overlays = () => document.querySelectorAll('.nx-game-modal-overlay').length;
  const board = document.querySelector('.nx-sudoku-board');
  const before = board.textContent;
  press('h', 'KeyH');
  press('h', 'KeyH');
  expect(overlays()).toBe(1);
  for (let n = 1; n <= 9; n++) press(String(n)); // the board behind the hint does not react
  press('Escape');
  expect(overlays()).toBe(0);
  expect(board.textContent).toBe(before);
  press('h', 'KeyH');
  buttons('Close')[0].click();
  expect(overlays()).toBe(0);
  press('Escape');
  expect(overlays()).toBe(1);
  press('Escape');
  expect(overlays()).toBe(0);
});

it('Minesweeper: Escape opens and closes one pause menu', async () => {
  await system.lifecycle.launch('nexus.minesweeper');
  for (const open of [1, 0, 1]) {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(document.querySelectorAll('.nx-game-modal-overlay')).toHaveLength(open);
  }
});

describe('Minesweeper', () => {
  const cell = (r, c) => document.querySelector(`.nx-minesweeper-cell[data-row="${r}"][data-col="${c}"]`);
  const press = (key) =>
    document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));

  it('works with the keyboard and names every cell', async () => {
    await system.lifecycle.launch('nexus.minesweeper');
    expect(document.querySelectorAll('.nx-minesweeper-cell[tabindex="0"]')).toHaveLength(1);
    cell(0, 0).focus();
    press('ArrowLeft'); // the edge
    press('ArrowRight');
    press('ArrowDown');
    expect(document.activeElement).toBe(cell(1, 1));
    expect([cell(0, 0).tabIndex, cell(1, 1).tabIndex]).toEqual([-1, 0]);
    expect(cell(1, 1).getAttribute('aria-label')).toBe('Row 2, column 2: covered');
    press('f');
    expect(cell(1, 1).getAttribute('aria-label')).toBe('Row 2, column 2: flag');
    press('F');
    press('f');
    document.activeElement.click(); // what Enter and Space do on a button
    expect(cell(1, 1).getAttribute('aria-label')).toBe('Row 2, column 2: empty'); // the first dig is safe
    document.querySelector('.nx-minesweeper-face').click();
    expect(document.activeElement).toBe(cell(1, 1));
    expect(cell(1, 1).getAttribute('aria-label')).toBe('Row 2, column 2: covered');
  });

  it('the face stops looking surprised after every click', async () => {
    await system.lifecycle.launch('nexus.minesweeper');
    const face = document.querySelector('.nx-minesweeper-face');
    for (const target of [cell(0, 0), cell(8, 8)]) {
      target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      expect(face.textContent).toBe('😮');
      target.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      expect(face.textContent).toBe('🙂');
    }
  });

  it('a lost game earns XP but no leaderboard entry, a won game gets both', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const plan = new MinesweeperBoard(9, 9, 10); // the same mines as in the window
    plan.reveal(0, 0);
    const submit = vi.spyOn(GameScoreService.prototype, 'submitScore');
    const over = () => document.querySelector('[data-testid="game-over"]');
    const dig = (mine) =>
      plan.grid.forEach((row, r) => row.forEach((c, col) => c.mine === mine && !over() && cell(r, col).click()));
    await system.lifecycle.launch('nexus.minesweeper');
    cell(0, 0).click();
    dig(true);
    expect(over().querySelector('.nx-game-score-num').textContent).toBe('0');
    expect(over().querySelector('.nx-game-xp-badge').textContent).toBe('+5 XP Earned');
    expect(submit).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(system.achievements.level().xp).toBe(5));

    document.querySelector('[data-testid="game-again"]').click();
    const before = system.achievements.level().xp;
    cell(0, 0).click();
    dig(false);
    await vi.waitFor(() => expect(over()).toBeTruthy());
    expect(submit).toHaveBeenCalledOnce();
    expect(over().querySelector('.nx-game-xp-badge').textContent).toBe('+20 XP Earned');
    expect(system.achievements.level().xp - before).toBeGreaterThanOrEqual(20); // and the achievement of the win
  });
});

it('Ultimate Tic-Tac-Toe: no result dialog of the old game over a new game', async () => {
  await system.lifecycle.launch('nexus.uttt');
  const button = (id) => document.querySelector(`[data-testid="uttt-${id}"]`);
  button('mode-local').click();
  for (let cell; (cell = document.querySelector('.nx-uttt-cell:not([disabled])'));) cell.click();
  button('new').click();
  button('new').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  await wait(700);
  expect(document.querySelector('[data-testid="game-over"]')).toBeNull();
  expect(document.querySelector('[data-testid="game-pause"]:not([inert])')).not.toBeNull(); // the pause menu stays
});

it('Connect Four: the late result of an old game leaves the pause menu of the new one open', async () => {
  await system.lifecycle.launch('nexus.connectfour');
  const button = (id) => document.querySelector(`[data-testid="c4-${id}"]`);
  button('mode-local')?.click();
  for (const col of [0, 1, 0, 1, 0, 1, 0]) button(`col-${col}`).click();
  button('new').click();
  button('new').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  await wait(1300);
  expect(document.querySelector('[data-testid="game-over"]')).toBeNull();
  expect(document.querySelector('[data-testid="game-pause"]')).not.toBeNull();
});

it('Escape closes the hint of Sudoku and the size question of Minesweeper with the focus in them', async () => {
  const overlay = () => document.querySelector('.nx-game-modal-overlay');
  const escape = () => overlay().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await system.lifecycle.launch('nexus.sudoku');
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'h', code: 'KeyH' }));
  escape();
  expect(overlay()).toBeNull();
  await system.lifecycle.launch('nexus.minesweeper');
  buttons('Custom')[0].click();
  escape();
  expect(overlay()).toBeNull();
});

it('Match-3: an old swap does not touch the board after a restart', async () => {
  await system.lifecycle.launch('nexus.match3');
  const cells = [...document.querySelectorAll('.nx-match3-cell')];
  const gems = () => cells.map((c) => c.dataset.type);
  const score = () => document.querySelectorAll('.nx-match3-hud b')[1].textContent;
  // Swaps with and without a match
  for (const row of [0, 2, 4, 6]) {
    for (const i of [0, 2, 4, 6]) {
      cells[row * 8 + i].click();
      cells[row * 8 + i + 1].click();
      buttons('Restart')[0].click();
      const before = gems();
      await wait(230);
      expect(gems()).toEqual(before);
      expect(score()).toBe('0');
    }
  }
});

it('Battleships asks before it ends a battle', async () => {
  await system.lifecycle.launch('nexus.battleships');
  const button = (id) => document.querySelector(`[data-testid="bs-${id}"]`);
  button('random').click();
  button('ready').click();
  const confirm = vi.fn(() => false);
  vi.stubGlobal('confirm', confirm);
  button('new').click();
  await vi.waitFor(() => expect(confirm).toHaveBeenCalledOnce());
  await wait(0);
  expect(button('new').hidden).toBe(false);
  confirm.mockReturnValue(true);
  button('new').click();
  await vi.waitFor(() => expect(button('new').hidden).toBe(true));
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
    await vi.waitFor(() => expect(clock()).not.toBe(before));
  });
});
