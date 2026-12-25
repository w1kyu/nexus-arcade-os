// @ts-check
import { h, icon } from '../dom.js';
import { iconSvg } from '../icons/icons.js';
import './engine.css';
import de from './i18n/de.json';
import en from './i18n/en.json';

/**
 * The engine's own texts (EN/DE). Apps pass their live locale, e.g. `() => ctx.i18n.locale`.
 * @param {string | (() => string) | undefined} locale
 */
export function texts(locale) {
  const value = typeof locale === 'function' ? locale() : locale;
  return (value === 'de' ? de : en).engine;
}

/**
 * @typedef {object} VisualizerStep
 * @property {string} [type] - e.g. 'compare', 'swap', 'visit', 'set', 'highlight'
 * @property {number} [line] - 1-based line number in pseudocode
 * @property {Record<string, number>} [counters] - Delta or absolute counters
 * @property {string} [message] - Textual explanation of current step
 * @property {any} [data] - Step specific payload (indices, node, value, etc.)
 */

/**
 * @typedef {object} EngineOptions
 * @property {(step: VisualizerStep, counters: Record<string, number>) => void} [onStep]
 * @property {() => void} [onReset]
 * @property {() => any} [getSnapshot]
 * @property {(snapshot: any) => void} [restoreSnapshot]
 * @property {number} [defaultSpeed] - Interval in ms (default 200)
 */

export class VisualizerEngine {
  /**
   * @param {EngineOptions} [opts]
   */
  constructor(opts = {}) {
    this.opts = opts;
    this.speed = opts.defaultSpeed ?? 200;
    this.generator = null;
    this.generatorFn = null;
    this.generatorArgs = [];

    /** @type {VisualizerStep[]} */
    this.history = [];
    /** @type {Array<Record<string, number>>} */
    this.countersHistory = [];
    /** @type {any[]} */
    this.statesHistory = [];

    this.currentIndex = -1;
    this.isPlaying = false;
    this.isDone = false;
    /** @type {Record<string, number>} */
    this.counters = { comparisons: 0, swaps: 0, visited: 0, operations: 0 };
    this.initialCounters = { ...this.counters };
    this.initialState = null;
    /** What the paused generator works on, kept while an older step shows. @type {any} */
    this.liveState = undefined;

    /** @type {Array<() => void>} */
    this.listeners = [];
    this._timer = null;
  }

  /**
   * Sets up an algorithm generator function and initial arguments.
   * @param {GeneratorFunction} genFn
   * @param  {...any} args
   */
  init(genFn, ...args) {
    this.pause();
    this.generatorFn = genFn;
    this.generatorArgs = args;
    this.history = [];
    this.countersHistory = [];
    this.statesHistory = [];
    this.currentIndex = -1;
    this.isDone = false;
    this.counters = { comparisons: 0, swaps: 0, visited: 0, operations: 0 };
    if (this.opts.getSnapshot) {
      this.initialState = structuredClone(this.opts.getSnapshot());
    }
    this.generator = genFn(...args);
    this._notify();
  }

  /**
   * Registers a state change callback (e.g. for re-rendering controls).
   * @param {() => void} fn
   */
  subscribe(fn) {
    this.listeners.push(fn);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== fn);
    };
  }

  _notify() {
    for (const fn of this.listeners) {
      try {
        fn();
      } catch (err) {
        console.error('VisualizerEngine listener error:', err);
      }
    }
  }

  /**
   * Advances by one step.
   * @returns {boolean} True if advanced, false if finished.
   */
  stepForward() {
    if (this.currentIndex < this.history.length - 1) {
      this.currentIndex++;
      const step = this.history[this.currentIndex];
      this.counters = { ...this.countersHistory[this.currentIndex] };
      if (this.opts.restoreSnapshot && this.statesHistory[this.currentIndex] !== undefined) {
        // The generator goes on with its own objects, so the newest step needs them back, not a copy.
        const newest = this.currentIndex === this.history.length - 1;
        this.opts.restoreSnapshot(newest ? this.liveState : structuredClone(this.statesHistory[this.currentIndex]));
      }
      this.opts.onStep?.(step, this.counters);
      this._notify();
      return true;
    }

    if (!this.generator || this.isDone) {
      this.pause();
      return false;
    }

    const next = this.generator.next();
    if (next.done) {
      this.isDone = true;
      this.pause();
      this._notify();
      return false;
    }

    const step = next.value || {};
    // Update counters
    if (step.counters) {
      for (const [k, v] of Object.entries(step.counters)) {
        this.counters[k] = (this.counters[k] || 0) + v;
      }
    } else if (step.type === 'compare') {
      this.counters.comparisons = (this.counters.comparisons || 0) + 1;
    } else if (step.type === 'swap') {
      this.counters.swaps = (this.counters.swaps || 0) + 1;
    } else if (step.type === 'visit') {
      this.counters.visited = (this.counters.visited || 0) + 1;
    }
    this.counters.operations = (this.counters.operations || 0) + 1;

    this.history.push(step);
    this.countersHistory.push({ ...this.counters });
    if (this.opts.getSnapshot) {
      this.statesHistory.push(structuredClone(this.opts.getSnapshot()));
    }
    this.currentIndex++;

    this.opts.onStep?.(step, this.counters);
    this._notify();
    return true;
  }

  /**
   * Steps backward by one step.
   * @returns {boolean} True if stepped back, false if already at start.
   */
  stepBackward() {
    this.pause();
    if (this.currentIndex > 0) {
      if (this.currentIndex === this.history.length - 1) this.liveState = this.opts.getSnapshot?.();
      this.currentIndex--;
      const step = this.history[this.currentIndex];
      this.counters = { ...this.countersHistory[this.currentIndex] };
      if (this.opts.restoreSnapshot && this.statesHistory[this.currentIndex] !== undefined) {
        this.opts.restoreSnapshot(structuredClone(this.statesHistory[this.currentIndex]));
      }
      this.opts.onStep?.(step, this.counters);
      this._notify();
      return true;
    } else if (this.currentIndex === 0) {
      this.reset();
      return true;
    }
    return false;
  }

  /**
   * Resets the engine to the initial state without changing inputs.
   */
  reset() {
    this.pause();
    this.currentIndex = -1;
    this.isDone = false;
    this.counters = { comparisons: 0, swaps: 0, visited: 0, operations: 0 };
    if (this.opts.restoreSnapshot && this.initialState !== null) {
      this.opts.restoreSnapshot(structuredClone(this.initialState));
    }
    this.opts.onReset?.();
    if (this.generatorFn) {
      this.history = [];
      this.countersHistory = [];
      this.statesHistory = [];
      this.generator = this.generatorFn(...this.generatorArgs);
    }
    this._notify();
  }

  /** True when the last step of a finished run shows; false again after a step back. */
  get atEnd() {
    return this.isDone && this.currentIndex >= this.history.length - 1;
  }

  /**
   * Starts playback.
   */
  play() {
    if (this.isPlaying || this.atEnd) return;
    this.isPlaying = true;
    this._notify();

    const loop = () => {
      if (!this.isPlaying) return;
      const ok = this.stepForward();
      if (ok && this.isPlaying) {
        this._timer = setTimeout(loop, this.speed);
      } else {
        this.pause();
      }
    };
    this._timer = setTimeout(loop, this.speed);
  }

  /**
   * Pauses playback.
   */
  pause() {
    this.isPlaying = false;
    if (this._timer) {
      clearTimeout(this._timer);
      this._timer = null;
    }
    this._notify();
  }

  /**
   * Toggles between play and pause.
   */
  togglePlay() {
    if (this.isPlaying) {
      this.pause();
    } else {
      if (this.atEnd) {
        this.reset();
      }
      this.play();
    }
  }

  /**
   * Sets playback speed in milliseconds per step.
   * @param {number} ms
   */
  setSpeed(ms) {
    this.speed = Math.max(10, Math.min(2000, ms));
  }

  /**
   * Current active step.
   * @returns {VisualizerStep | null}
   */
  getCurrentStep() {
    return this.currentIndex >= 0 && this.currentIndex < this.history.length ? this.history[this.currentIndex] : null;
  }

  /**
   * Returns serializable state for saving to VFS.
   */
  exportState() {
    return {
      version: 1,
      currentIndex: this.currentIndex,
      counters: this.counters,
      historyLength: this.history.length,
      snapshot: this.opts.getSnapshot ? this.opts.getSnapshot() : null,
    };
  }
}

/**
 * Renders standard visualizer toolbar controls (play/pause/step/speed/counters).
 * @param {VisualizerEngine} engine
 * @param {object} [opts]
 * @param {string | (() => string)} [opts.locale] - 'en' | 'de' (or a getter for the live locale)
 * @param {HTMLElement[]} [opts.customButtons]
 * @param {boolean} [opts.showCounters]
 * @returns {HTMLElement}
 */
export function renderVisualizerControls(engine, opts = {}) {
  const s = () => texts(opts.locale);
  const toolbar = h('div', { class: 'nx-cs-engine-toolbar' });

  const controls = h('div', { class: 'nx-cs-engine-controls' });

  const playBtn = h(
    'button',
    { class: 'nx-cs-btn primary', title: s().playPause, 'aria-label': s().playPause },
    icon('play', { size: 14 }),
    h('span', { class: 'nx-cs-btn-text' }, s().play),
  );
  playBtn.addEventListener('click', () => engine.togglePlay());

  const stepBackBtn = h(
    'button',
    { class: 'nx-cs-btn', title: s().stepBack, 'aria-label': s().stepBack },
    icon('skip-back', { size: 14 }),
  );
  stepBackBtn.addEventListener('click', () => engine.stepBackward());

  const stepForwardBtn = h(
    'button',
    { class: 'nx-cs-btn', title: s().stepForward, 'aria-label': s().stepForward },
    icon('skip-forward', { size: 14 }),
  );
  stepForwardBtn.addEventListener('click', () => engine.stepForward());

  const resetBtn = h(
    'button',
    { class: 'nx-cs-btn', title: s().reset, 'aria-label': s().reset },
    icon('refresh', { size: 14 }),
  );
  resetBtn.addEventListener('click', () => engine.reset());

  controls.append(playBtn, stepBackBtn, stepForwardBtn, resetBtn);

  if (opts.customButtons) {
    for (const b of opts.customButtons) controls.append(b);
  }

  // Speed slider
  const speedWrap = h('div', { class: 'nx-cs-engine-speed' });
  const speedLabel = h('span', {}, s().speed);
  const speedInput = h('input', {
    type: 'range',
    min: '10',
    max: '800',
    step: '10',
    value: String(810 - engine.speed),
    title: s().speedSlider,
    'aria-label': s().speedSlider,
  });
  speedInput.addEventListener('input', () => {
    // Inverted so right is faster (smaller ms)
    engine.setSpeed(810 - Number(speedInput.value));
  });
  speedWrap.append(speedLabel, speedInput);

  // Counters
  const countersWrap = h('div', { class: 'nx-cs-engine-counters' });
  const stepBadge = h('span', { class: 'nx-cs-counter-badge' });
  const compBadge = h('span', { class: 'nx-cs-counter-badge' });
  const swapBadge = h('span', { class: 'nx-cs-counter-badge' });

  if (opts.showCounters !== false) {
    countersWrap.append(stepBadge, compBadge, swapBadge);
  }

  toolbar.append(controls, speedWrap, countersWrap);

  function update() {
    const playText = playBtn.querySelector('.nx-cs-btn-text');
    if (playText) {
      playText.textContent = engine.isPlaying ? s().pause : s().play;
    }
    // Update play button icon
    const existingSvg = playBtn.querySelector('.nx-icon');
    if (existingSvg) {
      existingSvg.outerHTML = iconSvg(engine.isPlaying ? 'pause' : 'play', { size: 14 });
    }

    stepBackBtn.disabled = engine.currentIndex < 0 || engine.isPlaying;
    stepForwardBtn.disabled = engine.atEnd || engine.isPlaying;

    stepBadge.innerHTML = `${s().step}: <strong>${Math.max(0, engine.currentIndex + 1)}</strong>`;
    compBadge.innerHTML = `${s().comparisons}: <strong>${engine.counters.comparisons || 0}</strong>`;
    swapBadge.innerHTML = `${s().swaps}: <strong>${(engine.counters.swaps || 0) + (engine.counters.visited || 0)}</strong>`;
  }

  engine.subscribe(update);
  update();

  return toolbar;
}

/**
 * Renders a pseudocode panel with current line highlighting and EN/DE toggle.
 * @param {object | (() => object)} codeByLocale - { en: string[], de: string[] }, or a getter when it can change
 * @param {() => number} getCurrentLine - Function returning current 1-based line or -1
 * @param {object} [opts]
 * @param {string} [opts.locale] - 'en' | 'de'
 * @param {string} [opts.title] - panel title
 * @param {string | (() => string)} [opts.uiLocale] - locale of the panel's own texts (defaults to `locale`)
 * @returns {HTMLElement & { update: () => void, setLocale: (loc: string) => void }}
 */
export function renderPseudocodePanel(codeByLocale, getCurrentLine, opts = {}) {
  const s = texts(opts.uiLocale ?? opts.locale);
  let activeLocale = opts.locale === 'de' ? 'de' : 'en';

  const panel = h('div', { class: 'nx-cs-pseudo-panel' });
  const header = h('div', { class: 'nx-cs-pseudo-header' });
  const title = h('span', {}, opts.title || s.pseudocode);

  const langSelect = h('select', { class: 'nx-input small', 'aria-label': s.pseudocodeLanguage }, [
    h('option', { value: 'en', selected: activeLocale === 'en' }, 'EN'),
    h('option', { value: 'de', selected: activeLocale === 'de' }, 'DE'),
  ]);
  langSelect.addEventListener('change', () => {
    activeLocale = langSelect.value;
    renderLines();
  });

  header.append(title, langSelect);
  // A scrolling region must be reachable by keyboard (axe scrollable-region-focusable).
  const linesContainer = h('div', {
    class: 'nx-cs-pseudo-lines',
    tabindex: '0',
    role: 'region',
    'aria-label': s.pseudocode,
  });
  panel.append(header, linesContainer);

  function renderLines() {
    linesContainer.innerHTML = '';
    const code = typeof codeByLocale === 'function' ? codeByLocale() : codeByLocale;
    const lines = code[activeLocale] || code.en || [];
    const activeLine = getCurrentLine();

    lines.forEach((lineText, idx) => {
      const lineNum = idx + 1;
      const isCurrent = lineNum === activeLine;
      const lineEl = h(
        'div',
        { class: `nx-cs-pseudo-line${isCurrent ? ' active' : ''}` },
        h('span', { class: 'nx-cs-pseudo-line-num' }, String(lineNum)),
        h('span', { class: 'nx-cs-pseudo-line-code' }, lineText),
      );
      linesContainer.append(lineEl);
      // Scrolls this box only: scrollIntoView() would also scroll the app on a phone, away from its drawing.
      if (isCurrent) {
        const below = lineEl.getBoundingClientRect().bottom - linesContainer.getBoundingClientRect().bottom;
        linesContainer.scrollTop += Math.max(0, below);
      }
    });
  }

  renderLines();

  return Object.assign(panel, {
    update: renderLines,
    setLocale: (/** @type {string} */ loc) => {
      activeLocale = loc === 'de' ? 'de' : 'en';
      langSelect.value = activeLocale;
      renderLines();
    },
  });
}

/**
 * Writes an export to the user's Pictures folder, or downloads it when there is no file system
 * or the write fails. Returns the VFS path, or null after a download.
 * @param {string | Uint8Array} data
 * @param {string} filename
 * @param {string} type
 * @param {import('../../kernel/types').VFS} [fs]
 */
async function saveExport(data, filename, type, fs) {
  if (fs) {
    try {
      const path = await fs.uniquePath(`${fs.home}/Pictures/${filename}`);
      await fs.writeFile(path, data, { createParents: true });
      return path;
    } catch {
      // fall back to a browser download
    }
  }
  const blob = new Blob([/** @type {BlobPart} */ (data)], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
  return null;
}

/**
 * Serializes an SVG element as a standalone document with its on-screen size.
 * @param {SVGElement} svgEl
 */
function svgSource(svgEl) {
  const clone = /** @type {SVGElement} */ (svgEl.cloneNode(true));
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  const rect = svgEl.getBoundingClientRect();
  if (!clone.getAttribute('width') && rect.width) clone.setAttribute('width', String(Math.ceil(rect.width)));
  if (!clone.getAttribute('height') && rect.height) clone.setAttribute('height', String(Math.ceil(rect.height)));
  return new XMLSerializer().serializeToString(clone);
}

/**
 * Puts a drawing in the middle of its SVG, made smaller when it does not fit (never larger).
 * @param {SVGSVGElement} svg
 * @param {Array<{ x: number, y: number }>} places what must be in view
 * @param {number} [margin] room around the outer places
 */
export function fitDrawing(svg, places, margin = 48) {
  const { clientWidth, clientHeight } = svg;
  if (!clientWidth || !clientHeight) return;
  if (places.length === 0) {
    svg.removeAttribute('viewBox');
    return;
  }
  const xs = places.map((p) => p.x);
  const ys = places.map((p) => p.y);
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const scale = Math.max(1, (right - left + 2 * margin) / clientWidth, (bottom - top + 2 * margin) / clientHeight);
  const [width, height] = [clientWidth * scale, clientHeight * scale];
  svg.setAttribute('viewBox', `${(left + right - width) / 2} ${(top + bottom - height) / 2} ${width} ${height}`);
}

/**
 * The place of the pointer in the drawing's own coordinates.
 * @param {SVGSVGElement} svg
 * @param {MouseEvent} event
 */
export function pointerPlace(svg, event) {
  return new DOMPoint(event.clientX, event.clientY).matrixTransform(svg.getScreenCTM()?.inverse());
}

/** Computed properties copied inline for an HTML export: enough for layout, color and text. */
const EXPORT_STYLE_PROPS = [
  'display',
  'box-sizing',
  'position',
  'top',
  'left',
  'width',
  'height',
  'min-height',
  'margin',
  'padding',
  'border',
  'border-radius',
  'background-color',
  'color',
  'opacity',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'line-height',
  'letter-spacing',
  'text-align',
  'text-decoration',
  'white-space',
  'overflow',
  'flex-direction',
  'flex-wrap',
  'flex',
  'align-items',
  'justify-content',
  'gap',
  'grid-template-columns',
  'grid-template-rows',
  'grid-column',
  'grid-row',
  'vertical-align',
  'border-collapse',
];

/**
 * Wraps an HTML element in an SVG <foreignObject>. Stylesheets do not apply inside an image,
 * so every element gets the computed values of EXPORT_STYLE_PROPS inline.
 * @param {HTMLElement} el
 */
function htmlSvgSource(el) {
  const clone = /** @type {HTMLElement} */ (el.cloneNode(true));
  const from = [el, ...el.querySelectorAll('*')];
  const to = [clone, ...clone.querySelectorAll('*')];
  from.forEach((node, i) => {
    const target = /** @type {HTMLElement} */ (to[i]);
    const computed = getComputedStyle(node);
    target.setAttribute('style', EXPORT_STYLE_PROPS.map((p) => `${p}:${computed.getPropertyValue(p)}`).join(';'));
    // Form fields show their live value, not the attribute.
    if (node instanceof HTMLTextAreaElement) target.textContent = node.value;
    else if (node instanceof HTMLInputElement) target.setAttribute('value', node.value);
  });
  const rect = el.getBoundingClientRect();
  const width = Math.ceil(rect.width) || 800;
  const height = Math.ceil(rect.height) || 500;
  clone.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml');
  const body = new XMLSerializer().serializeToString(clone);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject width="100%" height="100%">${body}</foreignObject></svg>`;
}

/**
 * Exports an SVG element (or an HTML element, wrapped in <foreignObject>) as an .svg file to the
 * Pictures folder (or a download).
 * @param {SVGElement | HTMLElement} el
 * @param {string} filename
 * @param {import('../../kernel/types').VFS} [fs]
 * @returns {Promise<string | null>} the VFS path, or null after a download
 */
export async function exportSvg(el, filename = 'visualizer.svg', fs = undefined) {
  const source = el instanceof SVGElement ? svgSource(el) : htmlSvgSource(el);
  return saveExport(source, filename, 'image/svg+xml;charset=utf-8', fs);
}

/**
 * Exports a canvas, an SVG element or any HTML element as a PNG image to the Pictures folder
 * (or a download).
 * @param {HTMLCanvasElement | SVGElement | HTMLElement} el
 * @param {string} filename
 * @param {import('../../kernel/types').VFS} [fs]
 * @returns {Promise<string | null>} the VFS path, or null after a download
 */
export async function exportPng(el, filename = 'visualizer.png', fs = undefined) {
  let canvas;
  if (el instanceof HTMLCanvasElement) {
    canvas = el;
  } else {
    const source = el instanceof SVGElement ? svgSource(el) : htmlSvgSource(el);
    const img = new Image();
    // A data: URL, not a blob: URL: Chromium and WebKit taint the canvas when a blob: SVG
    // contains a <foreignObject>, and toDataURL() then throws.
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error(`Cannot render ${filename}`));
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(source)}`;
    });
    canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || img.width || 800;
    canvas.height = img.naturalHeight || img.height || 500;
    canvas.getContext('2d')?.drawImage(img, 0, 0);
  }

  const binary = atob(canvas.toDataURL('image/png').split(',')[1]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return saveExport(bytes, filename, 'image/png', fs);
}

/**
 * Saves state object to VFS or downloads it.
 * @param {import('../../kernel/types').VFS} fs
 * @param {string} path
 * @param {any} state
 */
export async function saveStateToVfs(fs, path, state) {
  const json = JSON.stringify(state, null, 2);
  if (fs) {
    await fs.writeFile(path, json);
  } else {
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = path.split('/').pop() || 'state.csstate';
    a.click();
    URL.revokeObjectURL(url);
  }
}

/**
 * Loads state from VFS or returns parsed object.
 * @param {import('../../kernel/types').VFS} fs
 * @param {string} path
 */
export async function loadStateFromVfs(fs, path) {
  if (!fs) return null;
  const content = await fs.readFile(path);
  const text = typeof content === 'string' ? content : new TextDecoder().decode(content);
  return JSON.parse(text);
}
