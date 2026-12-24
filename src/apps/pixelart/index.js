// @ts-check
import { checkDocument, followFile } from '../../ui/document.js';
import { h, icon } from '../../ui/dom.js';
import { formatShortcut } from '../../ui/menu.js';
import { openModal } from '../../ui/overlay.js';
import { resolvePath } from '../../ui/paths.js';
import {
  bresenhamCircle,
  bresenhamLine,
  cloneFrame,
  createBlankFrame,
  createPixelDoc,
  floodFillGrid,
  generateAnimatedGif,
  GRID_SIZES,
  moveToPalette,
  parsePixelDoc,
  RETRO_PALETTES,
  serializePixelDoc,
} from './model.js';
import './styles.css';

/**
 * Commands exported by nexus.pixelart.
 * @type {import('../../kernel/types').AppModule['commands']}
 */
export const commands = {
  'pixelart.new': (ctx) =>
    ctx.commands.execute('shell.launchApp', { appId: 'nexus.pixelart', args: { newFile: true } }),
};

/** @type {import('../../kernel/types').AppModule['terminal']} */
export const terminal = {
  pixelart: async (ctx, io) => {
    const args = io.args[0] ? { path: resolvePath(io.args[0], io.cwd, ctx.fs.home) } : {};
    await ctx.commands.execute('shell.launchApp', { appId: 'nexus.pixelart', args });
    return 0;
  },
};

/**
 * Main application mount for Pixel Art Studio.
 * @type {import('../../kernel/types').AppModule['mount']}
 */
export async function mount(container, ctx, args) {
  const t = (/** @type {string} */ key, /** @type {Record<string, unknown>=} */ vars) => ctx.i18n.t(key, vars);
  const fs = /** @type {any} */ (ctx.fs);

  const restored = args.restoredState;
  let currentPath = /** @type {string | null} */ (
    restored ? (restored.path ?? null) : (args.intent?.path ?? args.path ?? null)
  );
  let isDirty = false;

  // Active state
  /** @type {'pencil' | 'eraser' | 'fill' | 'line' | 'rect' | 'circle' | 'picker'} */
  let activeTool = 'pencil';
  let activeColorIndex = 0; // index into doc.palette, or -1 for eraser
  let showGrid = true;
  let onionSkin = false;
  let mirrorMode = false;
  let zoomLevel = 16; // pixels per grid cell

  // Animation state
  let currentFrameIndex = 0;
  let isPlaying = false;
  /** @type {number | null} */
  let playTimer = null;

  // Document state
  /** @type {import('./model.js').PixelDoc} */
  let doc = restored?.dirty
    ? parsePixelDoc(restored.doc)
    : createPixelDoc(t('app.untitled', 'Untitled Sprite'), 16, 16);

  // Undo/Redo stack (stores the parts of the document that an edit can change)
  /** @type {string[]} */
  const undoStack = [];
  /** @type {string[]} */
  const redoStack = [];

  const historyState = () =>
    JSON.stringify({ width: doc.width, height: doc.height, fps: doc.fps, palette: doc.palette, frames: doc.frames });

  function pushHistory() {
    undoStack.push(historyState());
    if (undoStack.length > 30) undoStack.shift();
    redoStack.length = 0;
    markDirty();
  }

  /** @param {string[]} from @param {string[]} to */
  function restoreHistory(from, to) {
    const state = from.pop();
    if (!state) return;
    to.push(historyState());
    Object.assign(doc, JSON.parse(state));
    showDoc();
    if (isPlaying) restartPlayback();
    markDirty();
  }
  const undo = () => restoreHistory(undoStack, redoStack);
  const redo = () => restoreHistory(redoStack, undoStack);

  /** Shows `doc` after another document or another state of it has replaced it. */
  function showDoc() {
    currentFrameIndex = Math.min(currentFrameIndex, doc.frames.length - 1);
    sizeSelect.value = String(doc.width);
    fpsSelect.value = String(doc.fps);
    renderPaletteSwatches();
    updateCanvasDimensions();
    renderTimeline();
  }

  // ─── DOM Structure ───────────────────────────────────────────────────────
  const root = h('div', { class: 'nx-pixelart' });

  // Status label
  const statusLabel = h('span', { class: 'nx-pixelart-status' }, '');
  function updateStatus() {
    statusLabel.textContent = isDirty ? '●' : '';
    statusLabel.title = isDirty ? t('common.unsaved') : t('common.saved');
    // The session keeps the unsaved work for the next start, and forgets it after a save.
    ctx.window?.stateChanged();
  }

  function markDirty() {
    isDirty = true;
    updateStatus();
  }

  const file = followFile(ctx, {
    restored,
    path: () => currentPath,
    isDirty: () => isDirty,
    askReplace: (name) => t('dialog.confirmChanged', { name }),
    moved: (path) => {
      currentPath = path;
      ctx.window?.stateChanged();
    },
    removed: markDirty,
    reload: (path) => loadFile(path),
  });

  /** Asks before unsaved changes are lost. */
  const mayDiscard = async () => !isDirty || ctx.dialog.confirm(t('dialog.confirmUnsaved'));

  // Viewport & Canvases
  const viewport = h('div', { class: 'nx-pixelart-viewport' });
  const canvasContainer = h('div', { class: 'nx-pixelart-canvas-container' });
  const canvas = /** @type {HTMLCanvasElement} */ (h('canvas', { class: 'nx-pixelart-canvas' }));
  const ctx2d = canvas.getContext('2d');
  canvasContainer.appendChild(canvas);
  viewport.appendChild(canvasContainer);

  // Left Sidebar
  const sidebar = h('aside', { class: 'nx-pixelart-sidebar nx-side-panel' });

  // Tool buttons
  const toolButtons = {
    pencil: h('button', { class: 'nx-pixelart-tool', 'aria-pressed': 'true', title: t('tools.pencil', 'Pencil (B)') }, [
      icon('edit'),
      h('span', {}, t('short.pencil')),
    ]),
    eraser: h('button', { class: 'nx-pixelart-tool', title: t('tools.eraser', 'Eraser (E)') }, [
      icon('trash'),
      h('span', {}, t('short.eraser')),
    ]),
    fill: h('button', { class: 'nx-pixelart-tool', title: t('tools.fill', 'Bucket fill (G)') }, [
      icon('refresh'),
      h('span', {}, t('short.fill')),
    ]),
    line: h('button', { class: 'nx-pixelart-tool', title: t('tools.line', 'Line (L)') }, [
      icon('minus'),
      h('span', {}, t('short.line')),
    ]),
    rect: h('button', { class: 'nx-pixelart-tool', title: t('tools.rect', 'Rectangle (U)') }, [
      icon('square'),
      h('span', {}, t('short.rect')),
    ]),
    circle: h('button', { class: 'nx-pixelart-tool', title: t('tools.circle', 'Circle (C)') }, [
      icon('circle'),
      h('span', {}, t('short.circle')),
    ]),
    picker: h('button', { class: 'nx-pixelart-tool', title: t('tools.picker', 'Color picker (I)') }, [
      icon('search'),
      h('span', {}, t('short.picker')),
    ]),
  };

  const toolsSection = h('div', { class: 'nx-pixelart-tools' }, Object.values(toolButtons));

  Object.entries(toolButtons).forEach(([key, btn]) => {
    btn.addEventListener('click', () => {
      selectTool(/** @type {any} */ (key));
    });
  });

  function selectTool(tool) {
    activeTool = tool;
    Object.entries(toolButtons).forEach(([k, b]) => {
      b.setAttribute('aria-pressed', String(k === tool));
    });
  }

  // Palette Section
  const paletteSection = h('div', { class: 'nx-pixelart-palette-section' });
  const paletteHeader = h('div', { class: 'nx-pixelart-palette-header' }, [
    h('span', {}, t('palette.title', 'Palette')),
  ]);

  const paletteSelect = /** @type {HTMLSelectElement} */ (
    h('select', { 'aria-label': t('palette.title'), class: 'nx-select is-xs' }, [
      h('option', { value: 'pico8' }, 'PICO-8'),
      h('option', { value: 'gameboy' }, 'Game Boy'),
      h('option', { value: 'c64' }, 'Commodore 64'),
      h('option', { value: 'nes' }, t('palette.nes')),
      h('option', { value: 'custom' }, t('palette.custom', 'Custom')),
    ])
  );

  paletteSelect.addEventListener('change', () => {
    if (paletteSelect.value in RETRO_PALETTES) {
      pushHistory();
      moveToPalette(doc, RETRO_PALETTES[paletteSelect.value].colors);
      activeColorIndex = 0;
      renderPaletteSwatches();
      renderCanvas();
      renderTimeline();
    }
  });

  const activeColorDisplay = h('div', { class: 'nx-pixelart-active-color' });
  const activeColorChip = h('div', { class: 'nx-pixelart-color-chip' });
  const activeColorHex = h('span', { class: 'nx-pixelart-color-text' }, doc.palette[activeColorIndex] || '#000000');
  activeColorDisplay.append(activeColorChip, activeColorHex);

  const swatchesContainer = h('div', { class: 'nx-pixelart-swatches' });

  function renderPaletteSwatches() {
    swatchesContainer.innerHTML = '';
    if (activeColorIndex >= doc.palette.length) activeColorIndex = 0;
    const isShown = (/** @type {string} */ key) => String(RETRO_PALETTES[key].colors) === String(doc.palette);
    paletteSelect.value = Object.keys(RETRO_PALETTES).find(isShown) ?? 'custom';
    const currentColor = doc.palette[activeColorIndex] || '#000000';
    activeColorChip.style.backgroundColor = currentColor;
    activeColorHex.textContent = currentColor;

    doc.palette.forEach((hex, idx) => {
      const swatch = h('div', {
        class: `nx-pixelart-swatch ${idx === activeColorIndex ? 'active' : ''}`,
        style: `background-color: ${hex};`,
        title: hex,
      });
      swatch.addEventListener('click', () => {
        activeColorIndex = idx;
        if (activeTool === 'eraser') selectTool('pencil');
        renderPaletteSwatches();
      });
      swatchesContainer.appendChild(swatch);
    });
  }

  // Custom color adder
  const addColorInput = /** @type {HTMLInputElement} */ (
    h('input', {
      'aria-label': t('palette.addColor'),
      type: 'color',
      value: '#ff0055',
      style: 'opacity: 0; width: 0; height: 0; position: absolute;',
    })
  );
  const addColorBtn = h(
    'button',
    { class: 'nx-btn is-xs', style: 'margin-top: 6px; width: 100%; justify-content: center;' },
    [icon('plus'), h('span', {}, t('palette.addColor', 'Add color'))],
  );
  addColorBtn.addEventListener('click', () => addColorInput.click());
  addColorInput.addEventListener('change', () => {
    pushHistory();
    doc.palette.push(addColorInput.value);
    activeColorIndex = doc.palette.length - 1;
    renderPaletteSwatches();
  });

  paletteSection.append(
    paletteHeader,
    paletteSelect,
    activeColorDisplay,
    swatchesContainer,
    addColorBtn,
    addColorInput,
  );
  sidebar.append(toolsSection, paletteSection);

  // ─── Animation Timeline Tray ─────────────────────────────────────────────
  const timeline = h('div', { class: 'nx-pixelart-timeline' });
  const timelineControls = h('div', { class: 'nx-pixelart-timeline-controls' });

  const playBtn = h('button', { class: 'nx-btn is-xs' }, [icon('play'), h('span', {}, t('timeline.play', 'Play'))]);

  playBtn.addEventListener('click', togglePlayback);

  const fpsContainer = h('div', { class: 'nx-pixelart-group' }, [
    h('span', { style: 'font-size: 11px;' }, t('timeline.fps', 'FPS')),
  ]);
  const fpsSelect = /** @type {HTMLSelectElement} */ (
    h('select', { 'aria-label': t('timeline.fps'), class: 'nx-select is-xs' }, [
      h('option', { value: '2' }, '2'),
      h('option', { value: '4' }, '4'),
      h('option', { value: '8' }, '8'),
      h('option', { value: '12' }, '12'),
      h('option', { value: '16' }, '16'),
      h('option', { value: '24' }, '24'),
    ])
  );
  fpsSelect.addEventListener('change', () => {
    pushHistory();
    doc.fps = parseInt(fpsSelect.value, 10);
    const delay = Math.round(1000 / doc.fps);
    doc.frames.forEach((f) => {
      f.durationMs = delay;
    });
    if (isPlaying) restartPlayback();
  });
  fpsContainer.appendChild(fpsSelect);

  const frameActions = h('div', { class: 'nx-pixelart-group' });
  const addFrameBtn = h('button', { class: 'nx-btn is-xs' }, [
    icon('plus'),
    h('span', {}, t('timeline.addFrame', 'Add frame')),
  ]);
  addFrameBtn.addEventListener('click', () => {
    pushHistory();
    const newFrame = createBlankFrame(doc.width, doc.height, Math.round(1000 / doc.fps));
    doc.frames.splice(currentFrameIndex + 1, 0, newFrame);
    currentFrameIndex += 1;
    renderCanvas();
    renderTimeline();
  });

  const duplicateFrameBtn = h('button', { class: 'nx-btn is-xs' }, [
    icon('copy'),
    h('span', {}, t('timeline.duplicateFrame', 'Duplicate')),
  ]);
  duplicateFrameBtn.addEventListener('click', () => {
    pushHistory();
    const cloned = cloneFrame(doc.frames[currentFrameIndex]);
    doc.frames.splice(currentFrameIndex + 1, 0, cloned);
    currentFrameIndex += 1;
    renderCanvas();
    renderTimeline();
  });

  const deleteFrameBtn = h('button', { class: 'nx-btn is-xs' }, [
    icon('trash'),
    h('span', {}, t('timeline.deleteFrame', 'Delete frame')),
  ]);
  deleteFrameBtn.addEventListener('click', () => {
    if (doc.frames.length <= 1) {
      ctx.dialog.alert(t('dialog.cannotDeleteLastFrame', 'You cannot delete the only frame in the animation.'));
      return;
    }
    pushHistory();
    doc.frames.splice(currentFrameIndex, 1);
    if (currentFrameIndex >= doc.frames.length) {
      currentFrameIndex = doc.frames.length - 1;
    }
    renderCanvas();
    renderTimeline();
  });

  frameActions.append(addFrameBtn, duplicateFrameBtn, deleteFrameBtn);
  timelineControls.append(h('div', { class: 'nx-pixelart-group' }, [playBtn, fpsContainer]), frameActions);

  const framesTray = h('div', { class: 'nx-pixelart-frames-tray' });
  timeline.append(timelineControls, framesTray);

  function renderTimeline() {
    framesTray.innerHTML = '';
    doc.frames.forEach((frame, idx) => {
      const card = h('div', {
        class: `nx-pixelart-frame-card ${idx === currentFrameIndex ? 'active' : ''}`,
      });

      const frameNumber = h('span', { class: 'nx-pixelart-frame-number' }, String(idx + 1));

      // Mini preview canvas
      const miniCanvas = /** @type {HTMLCanvasElement} */ (h('canvas', { class: 'nx-pixelart-frame-preview' }));
      miniCanvas.width = doc.width;
      miniCanvas.height = doc.height;
      const miniCtx = miniCanvas.getContext('2d');
      if (miniCtx) {
        miniCtx.clearRect(0, 0, doc.width, doc.height);
        for (let y = 0; y < doc.height; y++) {
          for (let x = 0; x < doc.width; x++) {
            const colIdx = frame.pixels[y * doc.width + x];
            if (colIdx >= 0 && colIdx < doc.palette.length) {
              miniCtx.fillStyle = doc.palette[colIdx];
              miniCtx.fillRect(x, y, 1, 1);
            }
          }
        }
      }

      card.append(frameNumber, miniCanvas);
      card.addEventListener('click', () => {
        if (isPlaying) stopPlayback();
        currentFrameIndex = idx;
        renderCanvas();
        renderTimeline();
      });

      framesTray.appendChild(card);
    });
  }

  function startPlayback() {
    isPlaying = true;
    playBtn.innerHTML = '';
    playBtn.append(icon('pause'), h('span', {}, t('timeline.pause', 'Pause')));
    const delay = Math.round(1000 / doc.fps);
    playTimer = /** @type {any} */ (
      // eslint-disable-next-line no-restricted-syntax -- stopPlayback() clears it; the app cleanup calls stopPlayback()
      setInterval(() => {
        currentFrameIndex = (currentFrameIndex + 1) % doc.frames.length;
        renderCanvas();
        renderTimeline();
      }, delay)
    );
  }

  function stopPlayback() {
    isPlaying = false;
    playBtn.innerHTML = '';
    playBtn.append(icon('play'), h('span', {}, t('timeline.play', 'Play')));
    if (playTimer !== null) {
      clearInterval(playTimer);
      playTimer = null;
    }
  }

  /** Plays on with the new speed. */
  function restartPlayback() {
    stopPlayback();
    startPlayback();
  }

  function togglePlayback() {
    if (isPlaying) {
      stopPlayback();
    } else {
      startPlayback();
    }
  }

  // ─── Canvas Rendering ───────────────────────────────────────────────────
  function updateCanvasDimensions() {
    canvas.width = doc.width * zoomLevel;
    canvas.height = doc.height * zoomLevel;
    renderCanvas();
  }

  function renderCanvas() {
    if (!ctx2d) return;
    ctx2d.clearRect(0, 0, canvas.width, canvas.height);

    // 1. Onion skinning (draw previous frame with low alpha)
    if (onionSkin && doc.frames.length > 1 && !isPlaying) {
      const prevIdx = (currentFrameIndex - 1 + doc.frames.length) % doc.frames.length;
      const prevFrame = doc.frames[prevIdx];
      ctx2d.save();
      ctx2d.globalAlpha = 0.25;
      for (let y = 0; y < doc.height; y++) {
        for (let x = 0; x < doc.width; x++) {
          const colIdx = prevFrame.pixels[y * doc.width + x];
          if (colIdx >= 0 && colIdx < doc.palette.length) {
            ctx2d.fillStyle = doc.palette[colIdx];
            ctx2d.fillRect(x * zoomLevel, y * zoomLevel, zoomLevel, zoomLevel);
          }
        }
      }
      ctx2d.restore();
    }

    // 2. Active frame pixels
    const frame = doc.frames[currentFrameIndex];
    if (frame) {
      for (let y = 0; y < doc.height; y++) {
        for (let x = 0; x < doc.width; x++) {
          const colIdx = frame.pixels[y * doc.width + x];
          if (colIdx >= 0 && colIdx < doc.palette.length) {
            ctx2d.fillStyle = doc.palette[colIdx];
            ctx2d.fillRect(x * zoomLevel, y * zoomLevel, zoomLevel, zoomLevel);
          }
        }
      }
    }

    // 3. Grid lines
    if (showGrid && zoomLevel >= 4) {
      ctx2d.save();
      ctx2d.strokeStyle = 'rgba(255, 255, 255, 0.08)';
      ctx2d.lineWidth = 1;
      ctx2d.beginPath();
      for (let x = 0; x <= doc.width; x++) {
        ctx2d.moveTo(x * zoomLevel, 0);
        ctx2d.lineTo(x * zoomLevel, doc.height * zoomLevel);
      }
      for (let y = 0; y <= doc.height; y++) {
        ctx2d.moveTo(0, y * zoomLevel);
        ctx2d.lineTo(doc.width * zoomLevel, y * zoomLevel);
      }
      ctx2d.stroke();
      ctx2d.restore();
    }

    // 4. Center mirror line indicator
    if (mirrorMode) {
      ctx2d.save();
      ctx2d.strokeStyle = 'rgba(99, 102, 241, 0.4)';
      ctx2d.lineWidth = 1.5;
      ctx2d.setLineDash([4, 4]);
      const midX = (doc.width / 2) * zoomLevel;
      ctx2d.beginPath();
      ctx2d.moveTo(midX, 0);
      ctx2d.lineTo(midX, doc.height * zoomLevel);
      ctx2d.stroke();
      ctx2d.restore();
    }
  }

  // ─── Drawing Interactions ────────────────────────────────────────────────
  let isPointerDown = false;
  let startGridX = 0;
  let startGridY = 0;
  let lastGridX = -1;
  let lastGridY = -1;

  function getGridCoords(e) {
    const rect = canvas.getBoundingClientRect();
    const clientX = e.clientX ?? (e.touches && e.touches[0]?.clientX);
    const clientY = e.clientY ?? (e.touches && e.touches[0]?.clientY);
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    const gx = Math.floor(px / zoomLevel);
    const gy = Math.floor(py / zoomLevel);
    // A pencil that leaves the picture must not draw along its edge.
    if (activeTool === 'pencil' || activeTool === 'eraser') return { x: gx, y: gy };
    return {
      x: Math.max(0, Math.min(doc.width - 1, gx)),
      y: Math.max(0, Math.min(doc.height - 1, gy)),
    };
  }

  function setPixel(frame, x, y, colIdx) {
    if (x < 0 || x >= doc.width || y < 0 || y >= doc.height) return;
    frame.pixels[y * doc.width + x] = colIdx;
    if (mirrorMode) {
      const mx = doc.width - 1 - x;
      frame.pixels[y * doc.width + mx] = colIdx;
    }
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (isPlaying) stopPlayback();
    isPointerDown = true;
    canvas.setPointerCapture(e.pointerId);
    const { x, y } = getGridCoords(e);
    startGridX = x;
    startGridY = y;
    lastGridX = x;
    lastGridY = y;

    const frame = doc.frames[currentFrameIndex];
    if (!frame) return;

    if (activeTool === 'picker') {
      const idx = frame.pixels[y * doc.width + x];
      if (idx >= 0 && idx < doc.palette.length) {
        activeColorIndex = idx;
        selectTool('pencil');
        renderPaletteSwatches();
      }
      isPointerDown = false;
      return;
    }

    if (activeTool === 'fill') {
      pushHistory();
      const col = activeTool === 'eraser' ? -1 : activeColorIndex;
      floodFillGrid(frame.pixels, doc.width, doc.height, x, y, col);
      renderCanvas();
      renderTimeline();
      return;
    }

    pushHistory();
    const col = activeTool === 'eraser' ? -1 : activeColorIndex;
    if (activeTool === 'pencil' || activeTool === 'eraser') {
      setPixel(frame, x, y, col);
      renderCanvas();
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!isPointerDown) return;
    const { x, y } = getGridCoords(e);
    const frame = doc.frames[currentFrameIndex];
    if (!frame) return;

    const col = activeTool === 'eraser' ? -1 : activeColorIndex;

    if (activeTool === 'pencil' || activeTool === 'eraser') {
      if (x !== lastGridX || y !== lastGridY) {
        const line = bresenhamLine(lastGridX, lastGridY, x, y);
        line.forEach((p) => setPixel(frame, p.x, p.y, col));
        lastGridX = x;
        lastGridY = y;
        renderCanvas();
      }
    } else if (activeTool === 'line' || activeTool === 'rect' || activeTool === 'circle') {
      // Live preview during shape drawing
      renderCanvas();
      if (!ctx2d) return;
      ctx2d.save();
      ctx2d.fillStyle = col >= 0 ? doc.palette[col] : '#ffffff';
      ctx2d.globalAlpha = 0.7;

      if (activeTool === 'line') {
        const pts = bresenhamLine(startGridX, startGridY, x, y);
        pts.forEach((p) => {
          ctx2d?.fillRect(p.x * zoomLevel, p.y * zoomLevel, zoomLevel, zoomLevel);
          if (mirrorMode) {
            ctx2d?.fillRect((doc.width - 1 - p.x) * zoomLevel, p.y * zoomLevel, zoomLevel, zoomLevel);
          }
        });
      } else if (activeTool === 'rect') {
        const minX = Math.min(startGridX, x);
        const maxX = Math.max(startGridX, x);
        const minY = Math.min(startGridY, y);
        const maxY = Math.max(startGridY, y);
        for (let rx = minX; rx <= maxX; rx++) {
          for (let ry = minY; ry <= maxY; ry++) {
            if (rx === minX || rx === maxX || ry === minY || ry === maxY) {
              ctx2d.fillRect(rx * zoomLevel, ry * zoomLevel, zoomLevel, zoomLevel);
              if (mirrorMode) {
                ctx2d.fillRect((doc.width - 1 - rx) * zoomLevel, ry * zoomLevel, zoomLevel, zoomLevel);
              }
            }
          }
        }
      } else if (activeTool === 'circle') {
        const radius = Math.round(Math.hypot(x - startGridX, y - startGridY));
        const pts = bresenhamCircle(startGridX, startGridY, radius);
        pts.forEach((p) => {
          if (p.x >= 0 && p.x < doc.width && p.y >= 0 && p.y < doc.height) {
            ctx2d?.fillRect(p.x * zoomLevel, p.y * zoomLevel, zoomLevel, zoomLevel);
            if (mirrorMode) {
              ctx2d?.fillRect((doc.width - 1 - p.x) * zoomLevel, p.y * zoomLevel, zoomLevel, zoomLevel);
            }
          }
        });
      }
      ctx2d.restore();
    }
  });

  canvas.addEventListener('pointerup', (e) => {
    if (!isPointerDown) return;
    isPointerDown = false;
    ctx.window?.stateChanged();
    const { x, y } = getGridCoords(e);
    const frame = doc.frames[currentFrameIndex];
    if (!frame) return;

    const col = activeTool === 'eraser' ? -1 : activeColorIndex;

    if (activeTool === 'line') {
      const pts = bresenhamLine(startGridX, startGridY, x, y);
      pts.forEach((p) => setPixel(frame, p.x, p.y, col));
    } else if (activeTool === 'rect') {
      const minX = Math.min(startGridX, x);
      const maxX = Math.max(startGridX, x);
      const minY = Math.min(startGridY, y);
      const maxY = Math.max(startGridY, y);
      for (let rx = minX; rx <= maxX; rx++) {
        for (let ry = minY; ry <= maxY; ry++) {
          if (rx === minX || rx === maxX || ry === minY || ry === maxY) {
            setPixel(frame, rx, ry, col);
          }
        }
      }
    } else if (activeTool === 'circle') {
      const radius = Math.round(Math.hypot(x - startGridX, y - startGridY));
      const pts = bresenhamCircle(startGridX, startGridY, radius);
      pts.forEach((p) => {
        if (p.x >= 0 && p.x < doc.width && p.y >= 0 && p.y < doc.height) {
          setPixel(frame, p.x, p.y, col);
        }
      });
    }

    renderCanvas();
    renderTimeline();
  });

  canvas.addEventListener('pointercancel', () => {
    isPointerDown = false;
    renderCanvas(); // without the preview of a shape
    renderTimeline();
  });

  // ─── Toolbar ─────────────────────────────────────────────────────────────
  const toolbar = h('div', { class: 'nx-pixelart-toolbar' });

  // File menu
  const newBtn = h('button', { class: 'nx-btn is-xs' }, [icon('plus'), h('span', {}, t('toolbar.new', 'New'))]);
  newBtn.addEventListener('click', async () => {
    if (!(await mayDiscard())) return;
    doc = createPixelDoc(t('app.untitled', 'Untitled Sprite'), doc.width, doc.height, doc.palette);
    undoStack.length = redoStack.length = 0; // they belong to the document before
    currentPath = null;
    isDirty = false;
    if (isPlaying) stopPlayback();
    currentFrameIndex = 0;
    updateStatus();
    showDoc();
  });

  const openBtn = h('button', { class: 'nx-btn is-xs' }, [icon('folder'), h('span', {}, t('toolbar.open', 'Open'))]);
  openBtn.addEventListener('click', async () => {
    if (!(await mayDiscard())) return;
    const path = await ctx.dialog.openFile({ accept: ['.npixel', '.json'] });
    if (typeof path === 'string') await loadFile(path);
  });

  const saveBtn = h('button', { class: 'nx-btn is-xs' }, [icon('save'), h('span', {}, t('toolbar.save', 'Save'))]);
  saveBtn.addEventListener('click', saveFile);

  const exportBtn = h('button', { class: 'nx-btn is-xs' }, [
    icon('download'),
    h('span', {}, t('toolbar.export', 'Export')),
  ]);
  exportBtn.addEventListener('click', openExportModal);

  // Undo / Redo
  const undoBtn = h(
    'button',
    { class: 'nx-btn is-xs', title: t('toolbar.undoKey', { keys: formatShortcut('Mod+Z') }) },
    [icon('rotate-ccw')],
  );
  undoBtn.addEventListener('click', undo);
  const redoBtn = h(
    'button',
    { class: 'nx-btn is-xs', title: t('toolbar.redoKey', { keys: formatShortcut('Mod+Y') }) },
    [icon('rotate-cw')],
  );
  redoBtn.addEventListener('click', redo);

  // View toggles
  const gridToggle = h('button', { class: 'nx-btn is-xs', 'aria-pressed': String(!!showGrid) }, [
    icon('grid'),
    h('span', {}, t('toolbar.grid', 'Grid')),
  ]);
  gridToggle.addEventListener('click', () => {
    showGrid = !showGrid;
    gridToggle.setAttribute('aria-pressed', String(!!showGrid));
    renderCanvas();
  });

  const onionSkinToggle = h('button', { class: 'nx-btn is-xs', 'aria-pressed': String(!!onionSkin) }, [
    icon('eye'),
    h('span', {}, t('toolbar.onionSkin', 'Onion skin')),
  ]);
  onionSkinToggle.addEventListener('click', () => {
    onionSkin = !onionSkin;
    onionSkinToggle.setAttribute('aria-pressed', String(!!onionSkin));
    renderCanvas();
  });

  const mirrorToggle = h('button', { class: 'nx-btn is-xs', 'aria-pressed': String(!!mirrorMode) }, [
    icon('columns'),
    h('span', {}, t('toolbar.mirror', 'Mirror')),
  ]);
  mirrorToggle.addEventListener('click', () => {
    mirrorMode = !mirrorMode;
    mirrorToggle.setAttribute('aria-pressed', String(!!mirrorMode));
    renderCanvas();
  });

  // Zoom controls
  const zoomInBtn = h('button', { class: 'nx-btn is-xs', title: t('toolbar.zoomIn', 'Zoom in') }, [icon('zoom-in')]);
  zoomInBtn.addEventListener('click', () => {
    if (zoomLevel < 48) {
      zoomLevel = Math.min(48, zoomLevel + 4);
      updateCanvasDimensions();
    }
  });

  const zoomOutBtn = h('button', { class: 'nx-btn is-xs', title: t('toolbar.zoomOut', 'Zoom out') }, [
    icon('zoom-out'),
  ]);
  zoomOutBtn.addEventListener('click', () => {
    if (zoomLevel > 4) {
      zoomLevel = Math.max(4, zoomLevel - 4);
      updateCanvasDimensions();
    }
  });

  // Grid size selector
  const sizeContainer = h('div', { class: 'nx-pixelart-group' }, [
    h('span', { style: 'font-size: 11px;' }, t('toolbar.gridSize', 'Grid size')),
  ]);
  const sizeSelect = /** @type {HTMLSelectElement} */ (
    h('select', { 'aria-label': t('toolbar.gridSize'), class: 'nx-select is-xs' }, [
      ...GRID_SIZES.map((sz) => h('option', { value: String(sz) }, `${sz}x${sz}`)),
    ])
  );
  sizeSelect.addEventListener('change', () => {
    const newSize = parseInt(sizeSelect.value, 10);
    resizeGrid(newSize, newSize);
  });
  sizeContainer.appendChild(sizeSelect);

  toolbar.append(
    h('div', { class: 'nx-pixelart-group' }, [newBtn, openBtn, saveBtn, exportBtn, statusLabel]),
    h('div', { class: 'nx-pixelart-group' }, [undoBtn, redoBtn, gridToggle, onionSkinToggle, mirrorToggle]),
    h('div', { class: 'nx-pixelart-group' }, [zoomOutBtn, zoomInBtn, sizeContainer]),
  );

  function resizeGrid(newW, newH) {
    pushHistory();
    doc.frames.forEach((frame) => {
      const oldPixels = frame.pixels;
      const oldW = doc.width;
      const oldH = doc.height;
      const newPixels = new Array(newW * newH).fill(-1);
      for (let y = 0; y < Math.min(oldH, newH); y++) {
        for (let x = 0; x < Math.min(oldW, newW); x++) {
          newPixels[y * newW + x] = oldPixels[y * oldW + x];
        }
      }
      frame.pixels = newPixels;
    });
    doc.width = newW;
    doc.height = newH;
    updateCanvasDimensions();
    renderTimeline();
  }

  // ─── Export Modal ────────────────────────────────────────────────────────
  function openExportModal() {
    let selectedScale = 8;
    const body = h('div', { style: 'display: flex; flex-direction: column; gap: 12px; min-width: 300px;' }, [
      h('label', { style: 'font-size: 12px; display: flex; flex-direction: column; gap: 4px;' }, [
        h('span', {}, t('export.scale', 'Scale factor')),
        h(
          'select',
          {
            'aria-label': t('export.scale'),
            class: 'nx-select is-xs',
            onchange: (e) => {
              selectedScale = parseInt(e.target.value, 10);
            },
          },
          [
            h('option', { value: '1' }, t('export.original')),
            h('option', { value: '2' }, '2x'),
            h('option', { value: '4' }, '4x'),
            h('option', { value: '8', selected: 'true' }, '8x'),
            h('option', { value: '16' }, '16x'),
            h('option', { value: '32' }, '32x'),
          ],
        ),
      ]),
      h('button', { class: 'nx-btn is-xs', style: 'padding: 8px;' }, [
        icon('image'),
        h('span', {}, t('export.pngScaled', 'PNG (Current frame)')),
      ]),
      h('button', { class: 'nx-btn is-xs', style: 'padding: 8px;' }, [
        icon('columns'),
        h('span', {}, t('export.spriteSheet', 'Sprite Sheet (PNG)')),
      ]),
      h('button', { class: 'nx-btn is-xs', style: 'padding: 8px;' }, [
        icon('video'),
        h('span', {}, t('export.gif', 'Animated GIF')),
      ]),
    ]);

    const [pngBtn, sheetBtn, gifBtn] = body.querySelectorAll('button');
    void openModal({
      title: t('export.title', 'Export Sprite'),
      body,
      actions: [{ label: t('common.close'), value: undefined, variant: 'ghost' }],
      onOpen: (close) => {
        const exportWith = (/** @type {() => Promise<void>} */ run) => () => {
          close(undefined);
          void run();
        };
        pngBtn.onclick = exportWith(() => exportCurrentFramePng(selectedScale));
        sheetBtn.onclick = exportWith(() => exportSpriteSheetPng(selectedScale));
        gifBtn.onclick = exportWith(() => exportAnimatedGif());
      },
    });
  }

  const exportName = () => (currentPath ? currentPath.replace(/^.*\/|\.[^./]*$/g, '') : doc.title || 'sprite');

  async function exportCurrentFramePng(scale) {
    const frame = doc.frames[currentFrameIndex];
    if (!frame) return;
    const offCanvas = document.createElement('canvas');
    offCanvas.width = doc.width * scale;
    offCanvas.height = doc.height * scale;
    const octx = offCanvas.getContext('2d');
    if (!octx) return;
    octx.imageSmoothingEnabled = false;

    for (let y = 0; y < doc.height; y++) {
      for (let x = 0; x < doc.width; x++) {
        const colIdx = frame.pixels[y * doc.width + x];
        if (colIdx >= 0 && colIdx < doc.palette.length) {
          octx.fillStyle = doc.palette[colIdx];
          octx.fillRect(x * scale, y * scale, scale, scale);
        }
      }
    }

    await exportPng(`${exportName()}.png`, offCanvas);
  }

  async function exportSpriteSheetPng(scale) {
    const count = doc.frames.length;
    const offCanvas = document.createElement('canvas');
    offCanvas.width = doc.width * scale * count;
    offCanvas.height = doc.height * scale;
    const octx = offCanvas.getContext('2d');
    if (!octx) return;
    octx.imageSmoothingEnabled = false;

    doc.frames.forEach((frame, fIdx) => {
      const offsetX = fIdx * doc.width * scale;
      for (let y = 0; y < doc.height; y++) {
        for (let x = 0; x < doc.width; x++) {
          const colIdx = frame.pixels[y * doc.width + x];
          if (colIdx >= 0 && colIdx < doc.palette.length) {
            octx.fillStyle = doc.palette[colIdx];
            octx.fillRect(offsetX + x * scale, y * scale, scale, scale);
          }
        }
      }
    });

    await exportPng(`${exportName()}-sheet.png`, offCanvas);
  }

  async function exportAnimatedGif() {
    try {
      const gifBytes = generateAnimatedGif(doc);
      await saveExport(`${exportName()}.gif`, gifBytes);
    } catch (err) {
      ctx.dialog.alert(t('export.gifFailed', { error: err.message }));
    }
  }

  /** @param {string} name @param {HTMLCanvasElement} image */
  async function exportPng(name, image) {
    const blob = await new Promise((resolve) => image.toBlob(resolve, 'image/png'));
    if (blob) return saveExport(name, blob);
    // A browser cannot draw a picture of any size.
    void ctx.dialog.alert(t('export.tooLarge', { width: image.width, height: image.height }));
  }

  /** @param {string} suggestedName @param {Blob | Uint8Array} data */
  async function saveExport(suggestedName, data) {
    const path = await ctx.dialog.saveFile({ suggestedName });
    if (typeof path !== 'string') return;
    try {
      await fs.writeFile(path, data);
      ctx.notify({ title: t('export.saved', 'Exported successfully') });
    } catch (error) {
      ctx.log.warn('Could not save the export', error);
      void ctx.dialog.alert(t('dialog.saveFailed', { name: path.split('/').pop() }));
    }
  }

  // ─── File Persistence ────────────────────────────────────────────────────
  async function saveFile() {
    const path = currentPath ?? (await ctx.dialog.saveFile({ suggestedName: `${doc.title || 'untitled'}.npixel` }));
    if (!path) return;
    try {
      if (!(await file.mayWrite(path))) return;
      isDirty = false; // a change during the save sets it again
      await file.write(path, serializePixelDoc(doc));
    } catch (error) {
      ctx.log.warn('Could not save the file', error);
      isDirty = true;
      updateStatus();
      void ctx.dialog.alert(t('dialog.saveFailed', { name: path.split('/').pop() }));
      return;
    }
    currentPath = path;
    updateStatus();
    ctx.notify({ title: t('dialog.saved') });
  }

  /** @param {string} filePath @returns {Promise<boolean>} false if it cannot be opened */
  async function loadFile(filePath) {
    try {
      doc = await file.read(filePath, (text) => parsePixelDoc(checkDocument(text, 'frames')));
      undoStack.length = redoStack.length = 0; // they belong to the document before
      currentPath = filePath;
      isDirty = false;
      currentFrameIndex = 0;
      updateStatus();
      showDoc();
      return true;
    } catch (error) {
      ctx.log.warn('Could not open the file', error);
      ctx.dialog.alert(t('dialog.openFailed', { name: filePath.split('/').pop() }));
      return false;
    }
  }

  // ─── Keyboard Shortcuts ──────────────────────────────────────────────────
  function handleKeyDown(e) {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      saveFile();
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) {
        redo();
      } else {
        undo();
      }
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      redo();
      return;
    }

    if (e.metaKey || e.ctrlKey || e.altKey) return;

    if (e.code === 'Space') {
      e.preventDefault();
      togglePlayback();
      return;
    }

    switch (e.key.toLowerCase()) {
      case 'b':
        selectTool('pencil');
        break;
      case 'e':
        selectTool('eraser');
        break;
      case 'g':
        selectTool('fill');
        break;
      case 'l':
        selectTool('line');
        break;
      case 'u':
        selectTool('rect');
        break;
      case 'c':
        selectTool('circle');
        break;
      case 'i':
        selectTool('picker');
        break;
    }
  }

  // Only keys pressed in this window: typing in another app must not change this document.
  (container.closest('.nx-window') ?? container).addEventListener('keydown', handleKeyDown, { signal: ctx.signal });

  // ─── Assembly & Initial Render ───────────────────────────────────────────
  const workspace = h('div', { class: 'nx-pixelart-workspace nx-side-split' }, [sidebar, viewport]);
  root.append(toolbar, workspace, timeline);
  container.appendChild(root);

  showDoc();

  if (restored?.dirty) markDirty();
  else if (currentPath && !(await loadFile(currentPath))) currentPath = null;

  return {
    canClose: mayDiscard,
    saveState: () => ({ doc: serializePixelDoc(doc), path: currentPath, dirty: isDirty, fileMark: file.mark() }),
    unmount() {
      stopPlayback();
    },
  };
}
