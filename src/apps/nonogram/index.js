// @ts-check
import { createGameShell, formatTime, gsButton, gsSelect, gsStat } from '../../games/engine/index.js';
import { capturePointer, h } from '../../ui/dom.js';
import { BUNDLED_PUZZLES, computeLineClues, generateProceduralPuzzle, isSolvable } from './puzzles.js';
import './styles.css';

const APP_ID = 'nexus.nonogram';

export const commands = {
  'nonogram.open': (/** @type {any} */ ctx) => ctx.commands.execute('shell.launchApp', { appId: APP_ID }),
};

export const terminal = {
  nonogram: async (/** @type {any} */ ctx) => {
    await ctx.commands.execute('shell.launchApp', { appId: APP_ID });
    return 0;
  },
};

const CELL_EMPTY = 0;
const CELL_FILLED = 1;
const CELL_CROSSED = 2;

/** @type {import('../../kernel/types').AppModule['mount']} */
export async function mount(container, ctx) {
  const shell = createGameShell(container, ctx, { appId: APP_ID, className: 'nx-nonogram' });
  const { t, root, audio } = shell;
  await shell.load();

  /** @type {import('./puzzles.js').NonogramPuzzle} */
  let currentPuzzle = BUNDLED_PUZZLES[0];
  /** @type {number[][]} */
  let userGrid = [];
  /** @type {'fill' | 'cross'} */
  let activeTool = 'fill';
  /** @type {number | null} What the running drag puts into each cell, null without a drag */
  let dragValue = null;
  /** The last cell of the drag, "row,column" */
  let dragCell = '';
  let penaltyEnabled = false;
  let errorCount = 0;
  let elapsedSeconds = 0;
  let stopTimer = () => {};
  let isGameOver = false;

  /** @type {number[][][]} */
  const history = [];

  // Top Bar & HUD
  const topBar = h('div', { class: 'nx-gs-bar' });
  const statErrors = gsStat(t('hud.errors'), 'ng-errors');
  const statTime = gsStat(t('hud.time'), 'ng-time');

  const puzzleSelect = gsSelect(
    BUNDLED_PUZZLES.map((p, i) => ({ value: String(i), label: p.title[ctx.i18n.locale] ?? p.title.en })),
    '0',
    (v) => {
      loadPuzzle(BUNDLED_PUZZLES[Number(v)]);
    },
    { 'data-testid': 'ng-puzzle-select', 'aria-label': t('hud.puzzle') },
  );

  const btnToolFill = gsButton(t('actions.toolFill'), () => setTool('fill'), {
    'data-testid': 'ng-tool-fill',
    class: 'primary',
  });
  const btnToolCross = gsButton(t('actions.toolCross'), () => setTool('cross'), { 'data-testid': 'ng-tool-cross' });

  const btnPenalty = gsButton(
    t('actions.penalty'),
    () => {
      penaltyEnabled = !penaltyEnabled;
      btnPenalty.classList.toggle('primary', penaltyEnabled);
    },
    { 'data-testid': 'ng-penalty' },
  );

  const btnProcedural = gsButton(
    t('actions.procedural'),
    () => {
      const seed = Math.floor(Math.random() * 100000);
      const proc = generateProceduralPuzzle(10, 10, seed);
      loadPuzzle(proc);
    },
    { 'data-testid': 'ng-procedural' },
  );

  const btnUndo = gsButton(t('actions.undo'), () => undo(), { 'data-testid': 'ng-undo' });
  const btnReset = gsButton(t('actions.reset'), () => resetPuzzle(), { 'data-testid': 'ng-reset' });

  topBar.append(
    puzzleSelect,
    btnToolFill,
    btnToolCross,
    btnPenalty,
    btnProcedural,
    btnUndo,
    btnReset,
    statErrors.el,
    statTime.el,
  );

  // Stage & Board elements
  const stageEl = h('div', { class: 'nx-ng-stage', 'data-testid': 'ng-stage' });
  const boardEl = h('div', { class: 'nx-ng-board', 'data-testid': 'ng-board' });
  stageEl.append(boardEl);

  root.append(topBar, stageEl);

  // Mouse and touch: the first cell decides if the drag fills, crosses or clears
  const cellOf = (/** @type {Element | null} */ el) => /** @type {HTMLElement | null} */ (el?.closest('.nx-ng-cell'));
  boardEl.addEventListener('pointerdown', (e) => {
    const cell = cellOf(/** @type {Element} */ (e.target));
    if (!cell || isGameOver) return;
    const value = e.button === 2 || activeTool === 'cross' ? CELL_CROSSED : CELL_FILLED;
    dragValue = userGrid[Number(cell.dataset.row)][Number(cell.dataset.col)] === value ? CELL_EMPTY : value;
    dragCell = '';
    capturePointer(boardEl, e.pointerId);
    dragTo(cell);
  });
  boardEl.addEventListener('pointermove', (e) => {
    if (dragValue !== null) dragTo(cellOf(document.elementFromPoint(e.clientX, e.clientY)));
  });
  // Without this, Chrome ignores a tap on a button directly after a fast drag
  boardEl.addEventListener('touchmove', (e) => dragValue !== null && e.preventDefault(), { passive: false });
  const endDrag = () => (dragValue = null);
  boardEl.addEventListener('pointerup', endDrag);
  boardEl.addEventListener('pointercancel', endDrag);
  boardEl.addEventListener('contextmenu', (e) => e.preventDefault());

  // Keyboard: Enter or Space uses the tool on the cell (such a click has no pointer: detail 0), arrows move the focus
  boardEl.addEventListener('click', (e) => {
    const cell = cellOf(/** @type {Element} */ (e.target));
    if (!cell || e.detail !== 0 || isGameOver) return;
    const [r, c] = [Number(cell.dataset.row), Number(cell.dataset.col)];
    const value = activeTool === 'cross' ? CELL_CROSSED : CELL_FILLED;
    applyCellAction(r, c, userGrid[r][c] === value ? CELL_EMPTY : value);
  });
  boardEl.addEventListener('keydown', (e) => {
    const step = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
    const cell = cellOf(/** @type {Element} */ (e.target));
    if (!step || !cell) return;
    e.preventDefault();
    const [row, col] = [Number(cell.dataset.row) + step[0], Number(cell.dataset.col) + step[1]];
    /** @type {HTMLElement | null} */ (boardEl.querySelector(`[data-row="${row}"][data-col="${col}"]`))?.focus();
  });

  function dragTo(/** @type {HTMLElement | null} */ cell) {
    if (!cell || !boardEl.contains(cell) || isGameOver) return;
    const [r, c] = [Number(cell.dataset.row), Number(cell.dataset.col)];
    const key = `${r},${c}`;
    if (key === dragCell) return;
    dragCell = key;
    if (userGrid[r][c] !== dragValue) applyCellAction(r, c, /** @type {number} */ (dragValue));
  }

  function setTool(tool) {
    activeTool = tool;
    btnToolFill.classList.toggle('primary', activeTool === 'fill');
    btnToolCross.classList.toggle('primary', activeTool === 'cross');
  }

  function startTimer() {
    stopTimer();
    elapsedSeconds = 0;
    statTime.set('0:00');
    stopTimer = ctx.timers.setInterval(() => {
      if (isGameOver || shell.paused) return;
      elapsedSeconds++;
      statTime.set(formatTime(elapsedSeconds));
    }, 1000);
  }

  function loadPuzzle(puzzle) {
    currentPuzzle = puzzle;
    resetPuzzle();
  }

  function resetPuzzle() {
    isGameOver = false;
    errorCount = 0;
    history.length = 0;
    statErrors.set(0);
    startTimer();

    userGrid = [];
    for (let r = 0; r < currentPuzzle.height; r++) {
      userGrid.push(new Array(currentPuzzle.width).fill(CELL_EMPTY));
    }

    renderBoard();
  }

  function saveSnapshot() {
    history.push(userGrid.map((row) => [...row]));
  }

  function undo() {
    if (!history.length || isGameOver) return;
    userGrid = history.pop() || userGrid;
    updateBoard();
  }

  /** Builds the board of a new puzzle; `updateBoard` shows the state. A finger loses its drag when its cell goes. */
  function renderBoard() {
    boardEl.innerHTML = '';
    const { width, height, rowClues, colClues } = currentPuzzle;

    // Corner cell
    const corner = h('div', { class: 'nx-ng-corner' });

    // Top column clues
    const colCluesEl = h('div', { class: 'nx-ng-col-clues' });
    for (let c = 0; c < width; c++) {
      const clueItem = h('div', {
        class: `nx-ng-col-clue-item ${(c + 1) % 5 === 0 && c < width - 1 ? 'quad-right' : ''}`,
      });
      colClues[c].forEach((num) => clueItem.append(h('span', { class: 'nx-ng-clue' }, String(num))));
      colCluesEl.append(clueItem);
    }

    // Left row clues
    const rowCluesEl = h('div', { class: 'nx-ng-row-clues' });
    for (let r = 0; r < height; r++) {
      const clueItem = h('div', {
        class: `nx-ng-row-clue-item ${(r + 1) % 5 === 0 && r < height - 1 ? 'quad-bottom' : ''}`,
      });
      rowClues[r].forEach((num) => clueItem.append(h('span', { class: 'nx-ng-clue' }, String(num))));
      rowCluesEl.append(clueItem);
    }

    // Grid Cells
    const gridEl = h('div', { class: 'nx-ng-grid' });
    gridEl.style.gridTemplateColumns = `repeat(${width}, 1fr)`;
    gridEl.style.gridTemplateRows = `repeat(${height}, 1fr)`;

    for (let r = 0; r < height; r++) {
      for (let c = 0; c < width; c++) {
        const isQuadRight = (c + 1) % 5 === 0 && c < width - 1;
        const isQuadBottom = (r + 1) % 5 === 0 && r < height - 1;

        const cellEl = h('button', {
          type: 'button',
          class: `nx-ng-cell ${isQuadRight ? 'quad-right' : ''} ${isQuadBottom ? 'quad-bottom' : ''}`,
          'data-row': String(r),
          'data-col': String(c),
        });

        gridEl.append(cellEl);
      }
    }

    // Compose Board grid
    boardEl.style.setProperty('--cols', String(width));
    boardEl.style.gridTemplateColumns = 'auto 1fr';
    boardEl.style.gridTemplateRows = 'auto 1fr';
    boardEl.append(corner, colCluesEl, rowCluesEl, gridEl);
    updateBoard();
  }

  function updateBoard() {
    const { rowClues, colClues } = currentPuzzle;
    for (const el of boardEl.querySelectorAll('.nx-ng-cell')) {
      const { row, col } = /** @type {HTMLElement} */ (el).dataset;
      const val = userGrid[Number(row)][Number(col)];
      el.classList.toggle('filled', val === CELL_FILLED);
      el.classList.toggle('crossed', val === CELL_CROSSED);
      el.textContent = val === CELL_CROSSED ? '✕' : '';
      el.setAttribute(
        'aria-label',
        t('cell.label', {
          row: Number(row) + 1,
          col: Number(col) + 1,
          state: t(val === CELL_FILLED ? 'cell.filled' : val === CELL_CROSSED ? 'cell.crossed' : 'cell.empty'),
        }),
      );
    }

    const filled = userGrid.map((row) => row.map((cell) => (cell === CELL_FILLED ? 1 : 0)));
    const showDone = (/** @type {Element} */ clueEl, /** @type {number[]} */ line, /** @type {number[]} */ clues) => {
      const done = arraysEqual(computeLineClues(line), clues);
      for (const el of clueEl.children) el.classList.toggle('satisfied', done);
    };
    boardEl.querySelectorAll('.nx-ng-row-clue-item').forEach((el, r) => showDone(el, filled[r], rowClues[r]));
    boardEl.querySelectorAll('.nx-ng-col-clue-item').forEach((el, c) =>
      showDone(
        el,
        filled.map((row) => row[c]),
        colClues[c],
      ),
    );
  }

  /** A fill is wrong when no solution is left with it. After an older mistake, only the stored solution can tell. */
  function isMistake(r, c) {
    if (!isSolvable(currentPuzzle, userGrid)) return currentPuzzle.solution[r][c] === 0;
    const next = userGrid.map((row) => [...row]);
    next[r][c] = CELL_FILLED;
    return !isSolvable(currentPuzzle, next);
  }

  function applyCellAction(r, c, next) {
    // Penalty check
    if (penaltyEnabled && next === CELL_FILLED && isMistake(r, c)) {
      errorCount++;
      statErrors.set(errorCount);
      elapsedSeconds += 20; // Add 20s penalty
      audio.play('explosion');
      shell.toast(t('status.penaltyMsg'));
      userGrid[r][c] = CELL_CROSSED; // Auto-cross on mistake
      updateBoard();
      return;
    }

    saveSnapshot();
    userGrid[r][c] = next;
    audio.play('laser');
    updateBoard();
    checkWinCondition();
  }

  function checkWinCondition() {
    const { width, rowClues, colClues } = currentPuzzle;
    // Some puzzles have more than one solution: every grid that fits all clues is right
    const filled = userGrid.map((row) => row.map((cell) => (cell === CELL_FILLED ? 1 : 0)));
    const won =
      rowClues.every((clues, r) => arraysEqual(computeLineClues(filled[r]), clues)) &&
      colClues.every((clues, c) => arraysEqual(computeLineClues(filled.map((row) => row[c])), clues));

    if (won) {
      isGameOver = true;
      stopTimer();
      audio.play('victory');
      shell.confetti();

      ctx.achievements?.unlock('nonogram_first_win');
      if (width >= 10 && errorCount === 0) ctx.achievements?.unlock('nonogram_flawless');
      if (width >= 15) ctx.achievements?.unlock('nonogram_expert');
      if (elapsedSeconds > 0 && elapsedSeconds < 120) ctx.achievements?.unlock('nonogram_speed');

      const score = Math.max(100, 5000 - elapsedSeconds * 10 - errorCount * 100);
      shell.finish({
        won: true,
        score,
        mode: currentPuzzle.id,
        time: elapsedSeconds,
        title: t('status.solved'),
        scoreText: `${formatTime(elapsedSeconds)} (${errorCount} ${t('hud.errors')})`,
        onRestart: () => resetPuzzle(),
      });
    }
  }

  function arraysEqual(a, b) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }

  shell.enablePause({
    canPause: () => !isGameOver,
    onRestart: () => resetPuzzle(),
  });

  resetPuzzle();

  return {
    unmount: () => {
      stopTimer();
      shell.dispose();
    },
  };
}
