// @ts-check
// Breakout Level Editor with VFS Save/Load and Test Play

import { capturePointer, h } from '../../ui/dom.js';
import { COLS, ROWS } from './levels.js';

const BLOCK_TYPES = [
  { id: 0, name: 'empty', color: '#1a1e36' },
  { id: 1, name: 'normal', color: '#00f0ff' },
  { id: 2, name: 'multiHit', color: '#f39c12' },
  { id: 3, name: 'heavy', color: '#9b59b6' },
  { id: 4, name: 'metal', color: '#7f8c8d' },
  { id: 5, name: 'explosive', color: '#e74c3c' },
  { id: 6, name: 'powerUp', color: '#f1c40f' },
];

export class BreakoutEditor {
  /**
   * @param {HTMLElement} container
   * @param {import('../../kernel/types').AppContext} ctx
   * @param {object} options
   * @param {(layout: number[][]) => void} options.onTestPlay
   * @param {() => void} options.onBack
   */
  constructor(container, ctx, { onTestPlay, onBack }) {
    this.container = container;
    this.ctx = ctx;
    this.onTestPlay = onTestPlay;
    this.onBack = onBack;

    this.selectedType = 1;
    /** @type {number[][]} */
    this.layout = Array.from({ length: ROWS }, () => Array(COLS).fill(0));
    /** The level file as this editor last read or wrote it. @type {string | null} */
    this.stored = null;
    /** The level without unsaved changes, as JSON. */
    this.clean = JSON.stringify(this.layout);
    /** @type {HTMLButtonElement[][]} */
    this.cellElements = [];

    this.root = h('div', { class: 'nx-breakout-editor' });
    this._render();
  }

  _render() {
    const { t } = this.ctx.i18n;
    this.root.innerHTML = '';
    const header = h('div', { class: 'nx-editor-header' });
    const title = h('h2', { class: 'nx-editor-title' }, t('editor.title'));

    const btnBack = h('button', { class: 'nx-game-btn' }, t('editor.back'));
    btnBack.addEventListener('click', async () => {
      if (await this.mayDiscard()) this.onBack();
    });

    const btnTest = h('button', { class: 'nx-game-btn nx-btn-primary' }, t('editor.testPlay'));
    btnTest.addEventListener('click', () => {
      this.onTestPlay(this.layout);
    });

    const btnSave = h('button', { class: 'nx-game-btn' }, t('editor.save'));
    btnSave.addEventListener('click', () => this._saveToVfs());

    const btnLoad = h('button', { class: 'nx-game-btn' }, t('editor.load'));
    btnLoad.addEventListener('click', () => this._loadFromVfs());

    const btnClear = h('button', { class: 'nx-game-btn nx-btn-danger' }, t('editor.clear'));
    btnClear.addEventListener('click', async () => {
      if (!(await this.mayDiscard())) return;
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          this._setCell(r, c, 0);
        }
      }
    });

    header.append(title, h('div', { class: 'nx-editor-actions' }, btnTest, btnSave, btnLoad, btnClear, btnBack));

    // Palette
    const palette = h('div', { class: 'nx-editor-palette' });
    for (const bt of BLOCK_TYPES) {
      const btn = h('button', {
        class: `nx-breakout-brick${this.selectedType === bt.id ? ' active' : ''}`,
        'aria-pressed': String(this.selectedType === bt.id),
        style: `border-color: ${bt.color}`,
      });
      const swatch = h('span', { class: 'nx-palette-swatch', style: `background: ${bt.color}` });
      const label = h('span', {}, t(`editor.blocks.${bt.name}`));
      btn.append(swatch, label);

      btn.addEventListener('click', () => {
        this.selectedType = bt.id;
        for (const b of palette.children) {
          b.classList.toggle('active', b === btn);
          b.setAttribute('aria-pressed', String(b === btn));
        }
      });
      palette.append(btn);
    }

    // Grid
    const grid = h('div', { class: 'nx-editor-grid' });
    this.cellElements = [];

    // Mouse and touch: a drag paints every cell under the pointer
    let isDrawing = false;
    const paint = (/** @type {Element | null} */ el) => {
      for (const [r, row] of this.cellElements.entries()) {
        const c = row.indexOf(/** @type {HTMLButtonElement} */ (el));
        if (c < 0) continue;
        this._setCell(r, c, this.selectedType);
      }
    };
    grid.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      isDrawing = true;
      capturePointer(grid, e.pointerId);
      paint(/** @type {Element} */ (e.target));
    });
    grid.addEventListener('pointermove', (e) => {
      if (isDrawing) paint(document.elementFromPoint(e.clientX, e.clientY));
    });
    // Without this, Chrome ignores a tap on a button directly after a fast drag
    grid.addEventListener('touchmove', (e) => isDrawing && e.preventDefault(), { passive: false });
    // Keyboard: Enter or Space paints (such a click has no pointer: detail 0), arrows move the focus
    grid.addEventListener('click', (e) => {
      if (e.detail === 0) paint(/** @type {Element} */ (e.target));
    });
    grid.addEventListener('keydown', (e) => {
      const step = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
      const r = this.cellElements.findIndex((row) => row.includes(/** @type {HTMLButtonElement} */ (e.target)));
      if (!step || r < 0) return;
      e.preventDefault();
      const c = this.cellElements[r].indexOf(/** @type {HTMLButtonElement} */ (e.target));
      this.cellElements[r + step[0]]?.[c + step[1]]?.focus();
    });
    for (const type of ['pointerup', 'pointercancel']) grid.addEventListener(type, () => (isDrawing = false));

    for (let r = 0; r < ROWS; r++) {
      this.cellElements[r] = [];
      const rowEl = h('div', { class: 'nx-editor-row' });
      for (let c = 0; c < COLS; c++) {
        const cell = /** @type {HTMLButtonElement} */ (h('button', { class: 'nx-editor-cell' }));
        this.cellElements[r][c] = cell;
        this._setCell(r, c, this.layout[r][c]);
        rowEl.append(cell);
      }
      grid.append(rowEl);
    }

    this.root.append(header, palette, grid);
    this.container.append(this.root);
  }

  /** @param {number} r @param {number} c @param {number} type */
  _setCell(r, c, type) {
    const { t } = this.ctx.i18n;
    const { name, color } = BLOCK_TYPES[type];
    this.layout[r][c] = type;
    this.cellElements[r][c].style.background = color;
    const block = t(`editor.blocks.${name}`);
    this.cellElements[r][c].setAttribute('aria-label', t('editor.cell', { row: r + 1, col: c + 1, block }));
  }

  /** True if the level has no unsaved changes or the person lets them go. */
  async mayDiscard() {
    const isDirty = JSON.stringify(this.layout) !== this.clean;
    return !isDirty || this.ctx.dialog.confirm(this.ctx.i18n.t('editor.confirmUnsaved'));
  }

  /** The level file in the VFS, or null without a ctx (tests). */
  get _levelPath() {
    return this.ctx?.fs ? `${this.ctx.fs.home}/.config/breakout/custom-level.json` : null;
  }

  async _saveToVfs() {
    const { t } = this.ctx.i18n;
    try {
      const path = this._levelPath;
      if (path) {
        const { fs, dialog } = this.ctx;
        const old = (await fs.exists(path)) ? await fs.readText(path) : null;
        if (old !== null && old !== this.stored && !(await dialog.confirm(t('editor.confirmReplace')))) return;
        const text = JSON.stringify(this.layout, null, 2);
        const saved = JSON.stringify(this.layout);
        await fs.writeFile(path, text, { createParents: true });
        this.stored = text;
        this.clean = saved;
        await this.ctx.dialog.alert(t('editor.saved', { path }));
      } else {
        localStorage.setItem('breakout:custom-level', JSON.stringify(this.layout));
        this.clean = JSON.stringify(this.layout);
        await this.ctx.dialog.alert(t('editor.savedLocally'));
      }
    } catch (err) {
      await this.ctx.dialog.alert(t('editor.saveFailed', { error: err.message }));
    }
  }

  async _loadFromVfs() {
    const { t } = this.ctx.i18n;
    try {
      let data = null;
      const path = this._levelPath;
      if (path) {
        if (await this.ctx.fs.exists(path)) data = await this.ctx.fs.readText(path);
      } else {
        data = localStorage.getItem('breakout:custom-level');
      }
      if (data) {
        const parsed = JSON.parse(data);
        if (Array.isArray(parsed) && parsed.length === ROWS) {
          if (!(await this.mayDiscard())) return;
          this.layout = parsed;
          this.stored = data;
          this.clean = JSON.stringify(parsed);
          for (let r = 0; r < ROWS; r++) {
            for (let c = 0; c < COLS; c++) {
              this._setCell(r, c, this.layout[r][c]);
            }
          }
          await this.ctx.dialog.alert(t('editor.loaded'));
        }
      } else {
        await this.ctx.dialog.alert(t('editor.noLevel'));
      }
    } catch (err) {
      await this.ctx.dialog.alert(t('editor.loadFailed', { error: err.message }));
    }
  }

  destroy() {
    this.root.remove();
  }
}
