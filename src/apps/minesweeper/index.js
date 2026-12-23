// @ts-check
import {
  GameAudio,
  GameScoreService,
  createGameOverModal,
  createPauseModal,
  engineLabels,
  openModal,
  xpForScore,
} from '../../games/engine/index.js';
import { h, isForeignKey } from '../../ui/dom.js';
import { DIFFICULTIES, MinesweeperBoard } from './logic.js';
import './styles.css';

/** @type {import('../../kernel/types').AppModule['mount']} */
export async function mount(container, ctx) {
  const t = (/** @type {string} */ k, /** @type {Record<string, unknown>} */ v = {}) => ctx.i18n.t(k, v);

  const root = h('div', { class: 'nx-minesweeper-app' });
  const audio = new GameAudio({ output: ctx?.sound?.output?.('games') ?? null });
  const scores = new GameScoreService('nexus.minesweeper', ctx);

  let currentDiffKey = 'beginner';
  let customConfig = { rows: 9, cols: 9, mines: 10 };
  let flagMode = false; // For mobile / touch

  /** @type {MinesweeperBoard} */
  let board;
  /** @type {number | null} */
  let timerId = null;
  let secondsElapsed = 0;
  let timerRunning = false;
  let isPaused = false;

  // Header Elements
  const lcdMines = h('div', { class: 'nx-minesweeper-lcd', role: 'group', 'aria-label': t('status.mines') }, '010');
  const faceBtn = h('button', { class: 'nx-minesweeper-face', 'aria-label': t('actions.new') }, '🙂');
  const lcdTimer = h('div', { class: 'nx-minesweeper-lcd', role: 'group', 'aria-label': t('status.time') }, '000');

  const header = h('div', { class: 'nx-minesweeper-header' }, lcdMines, faceBtn, lcdTimer);

  // Difficulty buttons
  const diffGroup = h('div', { class: 'nx-minesweeper-diff-group' });
  /** @type {Record<string, HTMLButtonElement>} */
  const diffBtns = {};

  for (const diff of ['beginner', 'intermediate', 'expert', 'custom']) {
    const btn = /** @type {HTMLButtonElement} */ (
      h('button', { class: 'nx-btn is-sm', 'aria-pressed': String(diff === currentDiffKey) }, t(`difficulty.${diff}`))
    );
    btn.addEventListener('click', () => {
      if (diff === 'custom') {
        openCustomPrompt();
      } else {
        currentDiffKey = diff;
        updateDiffButtons();
        startNewGame();
      }
    });
    diffBtns[diff] = btn;
    diffGroup.append(btn);
  }

  function updateDiffButtons() {
    for (const [k, b] of Object.entries(diffBtns)) {
      b.setAttribute('aria-pressed', String(k === currentDiffKey));
    }
  }

  // Touch Flag mode toggle
  const flagToggleBtn = h('button', { class: 'nx-btn is-sm' }, '⛏️ ' + t('actions.dig'));
  flagToggleBtn.addEventListener('click', () => {
    flagMode = !flagMode;
    flagToggleBtn.textContent = flagMode ? '🚩 ' + t('actions.flag') : '⛏️ ' + t('actions.dig');
    flagToggleBtn.setAttribute('aria-pressed', String(!!flagMode));
  });

  const toolbar = h('div', { class: 'nx-minesweeper-toolbar' }, diffGroup, flagToggleBtn);

  // Board container
  const boardWrap = h('div', { class: 'nx-minesweeper-board-wrap' });
  const boardEl = h('div', { class: 'nx-minesweeper-board' });
  boardWrap.append(boardEl);

  boardEl.addEventListener('keydown', (e) => {
    const { row, col } = /** @type {HTMLElement} */ (e.target).dataset;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const step = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
    if (step) {
      e.preventDefault();
      cellAt(Number(row) + step[0], Number(col) + step[1])?.focus();
    } else if (e.key.toLowerCase() === 'f' && !e.repeat) {
      handleRightClick(Number(row), Number(col));
    }
  });
  // Tab goes to one cell only, the last one used; the arrow keys go to the others
  boardEl.addEventListener('focusin', (e) => {
    for (const cell of boardEl.querySelectorAll('[tabindex="0"]')) cell.setAttribute('tabindex', '-1');
    /** @type {HTMLElement} */ (e.target).tabIndex = 0;
  });
  window.addEventListener('mouseup', () => !board.gameOver && (faceBtn.textContent = '🙂'), { signal: ctx.signal });

  const cellAt = (/** @type {number} */ r, /** @type {number} */ c) =>
    /** @type {HTMLElement | null} */ (boardEl.querySelector(`[data-row="${r}"][data-col="${c}"]`));

  faceBtn.addEventListener('click', () => {
    startNewGame();
  });

  function startTimer() {
    if (timerRunning) return;
    timerRunning = true;
    timerId = ctx.timers.setInterval(() => {
      if (!isPaused) {
        secondsElapsed = Math.min(999, secondsElapsed + 1);
        lcdTimer.textContent = String(secondsElapsed).padStart(3, '0');
      }
    }, 1000);
  }

  function stopTimer() {
    if (timerId !== null) {
      timerId();
      timerId = null;
    }
    timerRunning = false;
  }

  function updateLcdMines() {
    const remaining = Math.max(-99, board.totalMines - board.flagsCount);
    lcdMines.textContent = remaining < 0 ? String(remaining) : String(remaining).padStart(3, '0');
  }

  function startNewGame() {
    stopTimer();
    secondsElapsed = 0;
    lcdTimer.textContent = '000';
    faceBtn.textContent = '🙂';

    const cfg = currentDiffKey === 'custom' ? customConfig : DIFFICULTIES[currentDiffKey];
    const old = board;
    board = new MinesweeperBoard(cfg.rows, cfg.cols, cfg.mines);
    updateLcdMines();
    // The same cells stay, so the keyboard focus does too
    if (old?.rows === board.rows && old.cols === board.cols) updateCellElements();
    else renderBoard();
  }

  function renderBoard() {
    boardEl.innerHTML = '';
    boardEl.style.gridTemplateColumns = `repeat(${board.cols}, 30px)`;
    boardEl.style.gridTemplateRows = `repeat(${board.rows}, 30px)`;

    for (let r = 0; r < board.rows; r++) {
      for (let c = 0; c < board.cols; c++) {
        const cellEl = h('button', {
          type: 'button',
          tabindex: r || c ? '-1' : '0',
          class: 'nx-minesweeper-cell',
          'data-row': String(r),
          'data-col': String(c),
        });

        // Mouse down face reaction
        cellEl.addEventListener('mousedown', (e) => {
          if (e.button === 0 && !board.gameOver) {
            faceBtn.textContent = '😮';
          }
        });

        // Click / Dig
        cellEl.addEventListener('click', () => {
          if (board.gameOver) return;
          if (flagMode) {
            handleRightClick(r, c);
          } else {
            handleLeftClick(r, c);
          }
        });

        // Right-click / Flag
        cellEl.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          handleRightClick(r, c);
        });

        // Chording on double click or middle click
        cellEl.addEventListener('dblclick', () => {
          handleChord(r, c);
        });
        cellEl.addEventListener('auxclick', (e) => {
          if (e.button === 1) {
            e.preventDefault();
            handleChord(r, c);
          }
        });

        boardEl.append(cellEl);
      }
    }
    updateCellElements();
  }

  /**
   * @param {number} r
   * @param {number} c
   */
  function handleLeftClick(r, c) {
    if (board.gameOver) return;
    const cell = board.grid[r][c];

    // If already revealed and has adjacent mines, clicking chords
    if (cell.revealed && cell.adjacentMines > 0) {
      handleChord(r, c);
      return;
    }

    if (!timerRunning) startTimer();

    const res = board.reveal(r, c);
    updateCellElements();
    updateLcdMines();

    if (res.status === 'mine') {
      audio.play('explosion');
      faceBtn.textContent = '💥';
      stopTimer();
      showGameOver(false);
    } else if (res.status === 'won') {
      audio.play('victory');
      faceBtn.textContent = '😎';
      stopTimer();
      showGameOver(true);
    } else if (res.status === 'safe') {
      audio.play('blip');
    }
  }

  /**
   * @param {number} r
   * @param {number} c
   */
  function handleRightClick(r, c) {
    if (board.gameOver) return;
    board.toggleMark(r, c);
    audio.play('hit');
    updateCellElements();
    updateLcdMines();
  }

  /**
   * @param {number} r
   * @param {number} c
   */
  function handleChord(r, c) {
    if (board.gameOver) return;
    const res = board.chord(r, c);
    if (res.status === 'ignored') return;

    updateCellElements();
    updateLcdMines();

    if (res.status === 'mine') {
      audio.play('explosion');
      faceBtn.textContent = '💥';
      stopTimer();
      showGameOver(false);
    } else if (res.status === 'won') {
      audio.play('victory');
      faceBtn.textContent = '😎';
      stopTimer();
      showGameOver(true);
    } else {
      audio.play('blip');
    }

    if (ctx?.achievements?.unlock) {
      ctx.achievements.unlock('minesweeper_chord_clear');
    }
  }

  function updateCellElements() {
    for (let r = 0; r < board.rows; r++) {
      for (let c = 0; c < board.cols; c++) {
        const cell = board.grid[r][c];
        const idx = r * board.cols + c;
        const el = /** @type {HTMLElement} */ (boardEl.children[idx]);
        if (!el) continue;

        el.className = 'nx-minesweeper-cell';
        el.removeAttribute('data-count');
        el.textContent = '';
        let state = t(`cell.${cell.mark}`);

        if (cell.revealed) {
          el.classList.add('revealed');
          if (cell.mine) {
            el.textContent = '💣';
            if (cell.exploded) el.classList.add('exploded');
            state = t('cell.mine');
          } else if (cell.adjacentMines > 0) {
            el.textContent = String(cell.adjacentMines);
            el.setAttribute('data-count', String(cell.adjacentMines));
          }
          if (!cell.mine) state = t('cell.near', { count: cell.adjacentMines });
        } else {
          if (cell.mark === 'flag') {
            el.textContent = '🚩';
          } else if (cell.mark === 'question') {
            el.textContent = '?';
          }
        }
        el.setAttribute('aria-label', t('cell.label', { row: r + 1, col: c + 1, state }));
      }
    }
  }

  /** @param {boolean} won */
  async function showGameOver(won) {
    if (won && ctx?.achievements?.unlock) {
      if (currentDiffKey === 'beginner') ctx.achievements.unlock('minesweeper_win_beginner');
      if (currentDiffKey === 'intermediate') ctx.achievements.unlock('minesweeper_win_intermediate');
      if (currentDiffKey === 'expert') ctx.achievements.unlock('minesweeper_win_expert');
    }

    const game = board;
    const time = secondsElapsed;
    const score = won ? Math.max(1, 1000 - time) : 0;
    /** @type {{ rank?: number, isNewHigh?: boolean }} */
    let res = {};
    if (won) {
      res = await scores.submitScore(score, currentDiffKey, { details: { time } });
    } else {
      // A lost game counts and earns XP, but it is no score
      void ctx.achievements?.award(xpForScore(score));
      void ctx.achievements?.stat('gamesPlayed', 1);
    }
    if (game !== board) return; // a new game has started since
    const modal = createGameOverModal({
      labels: won ? { ...engineLabels(ctx), finalScore: t('result.time') } : engineLabels(ctx),
      won,
      score: won ? time : 0,
      isNewHigh: res.isNewHigh,
      rank: res.rank,
      xpEarned: xpForScore(score),
      onRestart: () => startNewGame(),
    });
    openModal(root, modal);
  }

  function openCustomPrompt() {
    const overlay = h('div', { class: 'nx-game-modal-overlay' });
    const modal = h('div', { class: 'nx-minesweeper-custom-dialog' });

    const title = h('h3', {}, t('custom.title'));
    const rowR = h(
      'label',
      { class: 'nx-minesweeper-input-row' },
      h('span', {}, t('custom.rows')),
      h('input', { type: 'number', min: '8', max: '30', value: String(customConfig.rows) }),
    );
    const rowC = h(
      'label',
      { class: 'nx-minesweeper-input-row' },
      h('span', {}, t('custom.cols')),
      h('input', { type: 'number', min: '8', max: '40', value: String(customConfig.cols) }),
    );
    const rowM = h(
      'label',
      { class: 'nx-minesweeper-input-row' },
      h('span', {}, t('custom.mines')),
      h('input', { type: 'number', min: '1', max: '200', value: String(customConfig.mines) }),
    );

    const btnOk = h('button', { class: 'nx-btn is-sm', 'aria-pressed': 'true' }, t('custom.apply'));
    const btnCancel = h('button', { class: 'nx-btn is-sm' }, t('custom.cancel'));

    btnOk.addEventListener('click', () => {
      const inputR = /** @type {HTMLInputElement} */ (rowR.querySelector('input'));
      const inputC = /** @type {HTMLInputElement} */ (rowC.querySelector('input'));
      const inputM = /** @type {HTMLInputElement} */ (rowM.querySelector('input'));

      const r = Math.max(8, Math.min(30, parseInt(inputR.value, 10) || 9));
      const c = Math.max(8, Math.min(40, parseInt(inputC.value, 10) || 9));
      const m = Math.max(1, Math.min(r * c - 9, parseInt(inputM.value, 10) || 10));

      customConfig = { rows: r, cols: c, mines: m };
      currentDiffKey = 'custom';
      updateDiffButtons();
      overlay.remove();
      startNewGame();
    });

    btnCancel.addEventListener('click', () => {
      overlay.remove();
    });

    const actions = h(
      'div',
      { style: 'display: flex; gap: 8px; justify-content: flex-end; margin-top: 8px;' },
      btnCancel,
      btnOk,
    );
    modal.append(title, rowR, rowC, rowM, actions);
    overlay.append(modal);
    overlay.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') overlay.remove();
    });
    openModal(root, overlay);
  }

  // Keyboard shortcut: Escape to Pause
  const onKeyDown = (/** @type {KeyboardEvent} */ e) => {
    if (isForeignKey(e, container)) return;
    if (e.key === 'Escape') {
      const overlay = root.querySelector('.nx-game-modal-overlay');
      if (isPaused) {
        overlay?.remove();
        isPaused = false;
      } else if (!overlay) {
        isPaused = true;
        const modal = createPauseModal({
          onResume: () => {
            isPaused = false;
          },
          onRestart: () => {
            isPaused = false;
            startNewGame();
          },
          audio,
          labels: engineLabels(ctx),
        });
        openModal(root, modal);
      }
    }
  };
  window.addEventListener('keydown', onKeyDown, { signal: ctx.signal });

  root.append(toolbar, header, boardWrap);
  container.append(root);
  startNewGame();

  return () => {
    stopTimer();
    window.removeEventListener('keydown', onKeyDown);
  };
}

export const commands = {
  'minesweeper.open': (/** @type {any} */ ctx) =>
    ctx.commands.execute('shell.launchApp', { appId: 'nexus.minesweeper' }),
};

export const terminal = {
  minesweeper: async (/** @type {import('../../kernel/types').AppContext} */ ctx, /** @type {any} */ io) => {
    io.out(`${ctx.i18n.t('terminal.launching')}\n`);
    if (ctx.commands) {
      await ctx.commands.execute('minesweeper.open');
    }
    return 0;
  },
};
