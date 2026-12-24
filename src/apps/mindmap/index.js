// @ts-check
import { checkDocument, followFile } from '../../ui/document.js';
import { h, icon } from '../../ui/dom.js';
import { openMenu } from '../../ui/menu.js';
import { openModal } from '../../ui/overlay.js';
import { resolvePath } from '../../ui/paths.js';
import {
  addChildNode,
  addSiblingNode,
  computeLayout,
  createMindmap,
  deleteNode,
  exportMindmapToSvg,
  exportToMarkdown,
  findNode,
  findParent,
  importFromMarkdown,
  NODE_COLORS,
  parseMindmap,
  serializeMindmap,
} from './model.js';
import './styles.css';

/**
 * Commands exported by nexus.mindmap.
 * @type {import('../../kernel/types').AppModule['commands']}
 */
export const commands = {
  'mindmap.new': (ctx) => ctx.commands.execute('shell.launchApp', { appId: 'nexus.mindmap', args: { newFile: true } }),
};

/** @type {import('../../kernel/types').AppModule['terminal']} */
export const terminal = {
  mindmap: async (ctx, io) => {
    const args = io.args[0] ? { path: resolvePath(io.args[0], io.cwd, ctx.fs.home) } : {};
    await ctx.commands.execute('shell.launchApp', { appId: 'nexus.mindmap', args });
    return 0;
  },
};

/**
 * Main application mount for Nexus Mind Map.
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

  const newMap = () => createMindmap(t('app.untitled'), 'right', t('node.idea'));
  let mapData = newMap();
  let selectedId = 'root';

  // Viewport pan/zoom
  const viewportState = {
    x: 0,
    y: 0,
    zoom: 1,
  };
  /** @type {{ w: number, h: number } | null} the size at the last draw; null: the map was never on the screen */
  let lastSize = null;

  let isPanning = false;
  let startX = 0;
  let startY = 0;

  // History stack
  /** @type {string[]} */
  const undoStack = [];
  /** @type {string[]} */
  const redoStack = [];
  const MAX_HISTORY = 100;

  const file = followFile(ctx, {
    restored,
    path: () => currentPath,
    isDirty: () => isDirty,
    askReplace: (name) => t('dialog.confirmChanged', { name }),
    moved: (path) => {
      currentPath = path;
      ctx.window?.stateChanged();
    },
    removed: () => updateStatus(true),
    reload: (path) => openPath(path),
  });

  const readMap = (/** @type {string} */ path) =>
    file.read(path, (data) => {
      if (!/\.md$/i.test(path)) return parseMindmap(checkDocument(data, 'root'));
      const root = importFromMarkdown(data);
      return { ...createMindmap(root.text), root };
    });

  /** @param {string} path @param {unknown} error */
  function openFailed(path, error) {
    ctx.log.warn('Could not open the file', error);
    void ctx.dialog.alert(t('dialog.openFailed', { name: path.split('/').pop() }));
  }

  // Unsaved work comes from the restored state, everything else from the file.
  const unsaved = !!restored && (restored.dirty !== false || !currentPath);
  if (unsaved) {
    mapData = parseMindmap(restored.mapData);
  } else if (currentPath) {
    try {
      mapData = await readMap(currentPath);
    } catch (e) {
      openFailed(currentPath, e);
      currentPath = null;
    }
  }

  // Root Layout
  const root = h('div', { class: 'nx-mindmap' });
  container.appendChild(root);

  // ─── Header ─────────────────────────────────────────────────────────────
  const titleInput = h('input', {
    class: 'nx-input is-inline',
    type: 'text',
    value: mapData.title,
    title: t('app.title', 'Nexus Mind Map'),
  });

  const statusLabel = h('span', { class: 'nx-mindmap-status' }, '');

  function updateStatus(dirty) {
    isDirty = dirty;
    statusLabel.textContent = dirty ? '●' : '';
    statusLabel.title = dirty ? t('common.unsaved') : t('common.saved');
    // The session keeps the unsaved work for the next start, and forgets it after a save.
    ctx.window?.stateChanged();
  }
  if (unsaved) updateStatus(restored.dirty !== false);

  /** Asks before unsaved changes are lost. */
  const mayDiscard = async () => !isDirty || ctx.dialog.confirm(t('dialog.confirmUnsaved'));

  let titleStep = false; // one undo step for each visit of the field
  titleInput.onfocus = () => (titleStep = false);
  titleInput.oninput = () => {
    if (!titleStep) saveHistory();
    titleStep = true;
    mapData.title = titleInput.value.trim() || t('app.untitled', 'Untitled Mind Map');
    if (mapData.root) mapData.root.text = mapData.title;
    updateStatus(true);
    render();
  };

  const fileMenuBtn = h(
    'button',
    { class: 'nx-btn is-xs is-ghost', title: t('file.menu', 'File') },
    icon('menu'),
    ` ${t('file.menu')}`,
  );
  fileMenuBtn.onclick = () => showFileMenu(fileMenuBtn);

  const exportBtn = h(
    'button',
    { class: 'nx-btn is-xs is-ghost', title: t('file.export', 'Export') },
    icon('download'),
    ` ${t('file.export')}`,
  );
  exportBtn.onclick = () => showExportMenu(exportBtn);

  // Layout mode switcher
  const layoutSelect = h(
    'select',
    { class: 'nx-select is-xs', title: t('toolbar.layout', 'Layout') },
    h('option', { value: 'right' }, t('toolbar.layoutRight', 'Right Tree')),
    h('option', { value: 'radial' }, t('toolbar.layoutRadial', 'Radial Tree')),
    h('option', { value: 'org' }, t('toolbar.layoutOrg', 'Org Chart')),
  );
  layoutSelect.value = mapData.layout || 'right';
  layoutSelect.onchange = () => {
    const val = layoutSelect.value;
    saveHistory();
    mapData.layout = val === 'radial' || val === 'org' ? val : 'right';
    render();
  };

  const header = h(
    'div',
    { class: 'nx-mindmap-header' },
    h(
      'div',
      { class: 'nx-mindmap-title-area' },
      h('div', { class: 'nx-mindmap-icon' }, icon('share')),
      titleInput,
      statusLabel,
    ),
    h('div', { class: 'nx-mindmap-actions' }, layoutSelect, fileMenuBtn, exportBtn),
  );

  // ─── Toolbar ─────────────────────────────────────────────────────────────
  const addChildBtn = h(
    'button',
    { class: 'nx-btn is-xs is-ghost', title: t('toolbar.addChild', 'Add Subtopic (Tab)') },
    icon('plus'),
    ` ${t('toolbar.subtopic')}`,
  );
  addChildBtn.onclick = () => onAddChild();

  const addSiblingBtn = h(
    'button',
    { class: 'nx-btn is-xs is-ghost', title: t('toolbar.addSibling', 'Add Sibling (Enter)') },
    icon('plus'),
    ` ${t('toolbar.sibling')}`,
  );
  addSiblingBtn.onclick = () => onAddSibling();

  const deleteBtn = h(
    'button',
    { class: 'nx-btn is-xs is-ghost', title: t('toolbar.delete', 'Delete (Del)') },
    icon('trash'),
    ` ${t('toolbar.deleteShort')}`,
  );
  deleteBtn.onclick = () => onDeleteSelected();

  const collapseBtn = h(
    'button',
    { class: 'nx-btn is-xs is-ghost', title: t('toolbar.collapse', 'Collapse / Expand (Space)') },
    icon('minus'),
    ` ${t('toolbar.fold')}`,
  );
  collapseBtn.onclick = () => onToggleCollapse();

  const toTasksBtn = h(
    'button',
    { class: 'nx-btn is-xs is-ghost', title: t('toolbar.toTasks', 'Create Tasks from Branch') },
    icon('checklist'),
    ` ${t('toolbar.tasksShort')}`,
  );
  toTasksBtn.onclick = () => onTurnBranchIntoTasks();

  // Swatches for node colors
  const colorGroup = h('div', { class: 'nx-mindmap-toolbar-group', style: 'margin-left: 8px;' });
  NODE_COLORS.forEach((col) => {
    const swatch = h('span', {
      class: 'nx-mindmap-color-swatch',
      style: `background-color: ${col};`,
      onclick: () => {
        const node = findNode(mapData.root, selectedId);
        if (node) {
          saveHistory();
          node.color = col;
          render();
        }
      },
    });
    colorGroup.appendChild(swatch);
  });

  const toolbar = h(
    'div',
    { class: 'nx-mindmap-toolbar' },
    h(
      'div',
      { class: 'nx-mindmap-toolbar-group' },
      h(
        'button',
        { class: 'nx-btn is-xs is-ghost', title: t('toolbar.undo', 'Undo'), onclick: () => undoAction() },
        icon('undo'),
      ),
      h(
        'button',
        { class: 'nx-btn is-xs is-ghost', title: t('toolbar.redo', 'Redo'), onclick: () => redoAction() },
        icon('redo'),
      ),
    ),
    h('div', { class: 'nx-mindmap-separator' }),
    h('div', { class: 'nx-mindmap-toolbar-group' }, addChildBtn, addSiblingBtn, deleteBtn, collapseBtn),
    h('div', { class: 'nx-mindmap-separator' }),
    colorGroup,
    h('div', { class: 'nx-mindmap-separator' }),
    toTasksBtn,
  );

  // ─── Canvas Viewport ────────────────────────────────────────────────────
  const canvas = h('canvas', { class: 'nx-mindmap-canvas' });
  const viewport = h('div', { class: 'nx-mindmap-viewport' }, canvas);

  // Zoom Widget
  const zoomLabel = h('span', { class: 'nx-mindmap-zoom-label' }, '100%');
  const zoomInBtn = h(
    'button',
    { class: 'nx-btn is-xs is-ghost', title: t('toolbar.zoomIn', 'Zoom In') },
    icon('zoom-in'),
  );
  const zoomOutBtn = h(
    'button',
    { class: 'nx-btn is-xs is-ghost', title: t('toolbar.zoomOut', 'Zoom Out') },
    icon('zoom-out'),
  );
  const zoomResetBtn = h(
    'button',
    { class: 'nx-btn is-xs is-ghost', title: t('toolbar.zoomReset', 'Reset Zoom') },
    icon('refresh'),
  );
  const zoomFitBtn = h(
    'button',
    { class: 'nx-btn is-xs is-ghost', title: t('toolbar.zoomFit', 'Fit Content') },
    icon('maximize'),
  );

  zoomInBtn.onclick = () => zoomAt(viewport.clientWidth / 2, viewport.clientHeight / 2, 1.2);
  zoomOutBtn.onclick = () => zoomAt(viewport.clientWidth / 2, viewport.clientHeight / 2, 1 / 1.2);
  zoomResetBtn.onclick = () => {
    viewportState.zoom = 1;
    viewportState.x = viewport.clientWidth / 3;
    viewportState.y = viewport.clientHeight / 2;
    updateZoomLabel();
    render();
  };
  zoomFitBtn.onclick = () => fitAllContent();

  const zoomWidget = h(
    'div',
    { class: 'nx-mindmap-zoom-widget' },
    zoomOutBtn,
    zoomLabel,
    zoomInBtn,
    zoomResetBtn,
    zoomFitBtn,
  );
  viewport.appendChild(zoomWidget);

  root.appendChild(header);
  root.appendChild(toolbar);
  root.appendChild(viewport);

  const noteBox = h('div', { class: 'nx-mindmap-note', role: 'note', tabindex: '0', hidden: true });
  root.appendChild(noteBox);

  const ctx2d = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));

  function resizeCanvas() {
    const dpr = window.devicePixelRatio || 1;
    const w = viewport.clientWidth;
    const h = viewport.clientHeight;
    if (w === 0 || h === 0) return;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    const before = lastSize;
    lastSize = { w, h };
    if (!before) return fitAllContent(1);
    // What was in the middle stays in the middle.
    viewportState.x += (w - before.w) / 2;
    viewportState.y += (h - before.h) / 2;
    render();
  }

  // Window-level listeners end with the app (ctx.signal aborts on close).
  window.addEventListener('resize', resizeCanvas, { signal: ctx.signal });
  ctx.window?.onResize(resizeCanvas); // the first call comes at once: it draws the board

  function updateZoomLabel() {
    zoomLabel.textContent = `${Math.round(viewportState.zoom * 100)}%`;
  }

  function zoomAt(screenX, screenY, factor) {
    const oldZoom = viewportState.zoom;
    const newZoom = Math.max(0.2, Math.min(3, oldZoom * factor));
    const worldX = (screenX - viewportState.x) / oldZoom;
    const worldY = (screenY - viewportState.y) / oldZoom;
    viewportState.zoom = newZoom;
    viewportState.x = screenX - worldX * newZoom;
    viewportState.y = screenY - worldY * newZoom;
    updateZoomLabel();
    render();
  }

  function fitAllContent(maxZoom = 1.5) {
    const layout = computeLayout(mapData.root, mapData.layout);
    /** @type {import('./model.js').LayoutNode[]} */
    const all = [];
    function collect(n) {
      all.push(n);
      n.children.forEach(collect);
    }
    collect(layout);

    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    all.forEach((n) => {
      if (n.x < minX) minX = n.x;
      if (n.y < minY) minY = n.y;
      if (n.x + n.width > maxX) maxX = n.x + n.width;
      if (n.y + n.height > maxY) maxY = n.y + n.height;
    });

    const w = maxX - minX;
    const h = maxY - minY;
    const padding = Math.min(80, viewport.clientWidth / 10);
    const vw = viewport.clientWidth - padding * 2;
    const vh = viewport.clientHeight - padding * 2;
    const scale = Math.max(0.2, Math.min(maxZoom, vw / w, vh / h));

    viewportState.zoom = scale;
    viewportState.x = (viewport.clientWidth - w * scale) / 2 - minX * scale;
    viewportState.y = (viewport.clientHeight - h * scale) / 2 - minY * scale;
    updateZoomLabel();
    render();
  }

  function screenToWorld(sx, sy) {
    return {
      x: (sx - viewportState.x) / viewportState.zoom,
      y: (sy - viewportState.y) / viewportState.zoom,
    };
  }

  // ─── History Stack ───────────────────────────────────────────────────────
  function saveHistory() {
    undoStack.push(serializeMindmap(mapData));
    if (undoStack.length > MAX_HISTORY) undoStack.shift();
    redoStack.length = 0;
    updateStatus(true);
  }

  /** Brings the header and the selection in line with another map. */
  function showMap() {
    titleInput.value = mapData.title;
    layoutSelect.value = mapData.layout;
    if (!findNode(mapData.root, selectedId)) selectedId = 'root';
    render();
  }

  /** @param {string[]} from @param {string[]} to */
  function travel(from, to) {
    const map = from.pop();
    if (!map) return;
    to.push(serializeMindmap(mapData));
    mapData = parseMindmap(map);
    showMap();
    updateStatus(true);
  }
  const undoAction = () => travel(undoStack, redoStack);
  const redoAction = () => travel(redoStack, undoStack);

  // ─── Rendering ───────────────────────────────────────────────────────────
  let currentLayoutRoot = /** @type {import('./model.js').LayoutNode | null} */ (null);

  function render() {
    const note = findNode(mapData.root, selectedId)?.note ?? '';
    noteBox.hidden = !note.trim();
    noteBox.textContent = note;
    if (!ctx2d) return;
    const dpr = window.devicePixelRatio || 1;

    ctx2d.save();
    ctx2d.setTransform(1, 0, 0, 1, 0, 0);
    ctx2d.clearRect(0, 0, canvas.width, canvas.height);

    ctx2d.scale(dpr, dpr);
    ctx2d.translate(viewportState.x, viewportState.y);
    ctx2d.scale(viewportState.zoom, viewportState.zoom);

    currentLayoutRoot = computeLayout(mapData.root, mapData.layout);

    // 1. Draw connecting curves
    drawCurves(ctx2d, currentLayoutRoot);

    // 2. Draw nodes
    drawNodes(ctx2d, currentLayoutRoot);

    ctx2d.restore();
  }

  function drawCurves(ctx, node) {
    node.children.forEach((c) => {
      ctx.save();
      ctx.strokeStyle = c.color;
      ctx.lineWidth = 2.5;

      let x1, y1, x2, y2;
      if (mapData.layout === 'org') {
        x1 = node.x + node.width / 2;
        y1 = node.y + node.height;
        x2 = c.x + c.width / 2;
        y2 = c.y;
        const midY = (y1 + y2) / 2;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.bezierCurveTo(x1, midY, x2, midY, x2, y2);
        ctx.stroke();
      } else {
        x1 = node.x + node.width;
        y1 = node.y + node.height / 2;
        x2 = c.x;
        y2 = c.y + c.height / 2;
        const midX = (x1 + x2) / 2;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.bezierCurveTo(midX, y1, midX, y2, x2, y2);
        ctx.stroke();
      }

      ctx.restore();
      drawCurves(ctx, c);
    });
  }

  function drawNodes(ctx, node) {
    const isSelected = node.id === selectedId;
    const isRoot = node.id === 'root';

    ctx.save();

    // Node shadow
    ctx.shadowColor = 'rgba(0, 0, 0, 0.15)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 3;

    // Node capsule pill
    ctx.fillStyle = node.color;
    roundRect(ctx, node.x, node.y, node.width, node.height, isRoot ? 16 : 10);
    ctx.fill();

    ctx.shadowColor = 'transparent';

    // Selection ring
    if (isSelected) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      roundRect(ctx, node.x - 3, node.y - 3, node.width + 6, node.height + 6, isRoot ? 18 : 12);
      ctx.stroke();
      ctx.strokeStyle = '#3b82f6';
      ctx.lineWidth = 2;
      roundRect(ctx, node.x - 5, node.y - 5, node.width + 10, node.height + 10, isRoot ? 20 : 14);
      ctx.stroke();
    }

    // Node text
    ctx.fillStyle = '#ffffff';
    ctx.font = isRoot ? 'bold 15px sans-serif' : '500 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(node.text, node.x + node.width / 2, node.y + node.height / 2);

    // The topic has a note: it shows when the topic is selected
    if (node.note?.trim()) ctx.fillText('≡', node.x + node.width - 10, node.y + 10);

    // Collapsed indicator badge
    if (node.hasChildren && node.collapsed) {
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(node.x + node.width, node.y + node.height / 2, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 10px sans-serif';
      ctx.fillText('+', node.x + node.width, node.y + node.height / 2);
    }

    ctx.restore();

    node.children.forEach((c) => drawNodes(ctx, c));
  }

  function roundRect(ctx, x, y, width, height, radius) {
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + width - radius, y);
    ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
    ctx.lineTo(x + width, y + height - radius);
    ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
    ctx.lineTo(x + radius, y + height);
    ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
  }

  function hitTestNode(node, wx, wy) {
    if (wx >= node.x && wx <= node.x + node.width && wy >= node.y && wy <= node.y + node.height) {
      return node;
    }
    for (const child of node.children) {
      const hit = hitTestNode(child, wx, wy);
      if (hit) return hit;
    }
    return null;
  }

  // ─── Interaction Handlers ───────────────────────────────────────────────
  viewport.addEventListener('pointerdown', (e) => {
    if (zoomWidget.contains(/** @type {Node} */ (e.target))) return;
    viewport.setPointerCapture?.(e.pointerId); // the move also ends when the button is released outside
    const rect = viewport.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const { x, y } = screenToWorld(sx, sy);

    if (currentLayoutRoot) {
      const hit = hitTestNode(currentLayoutRoot, x, y);
      if (hit) {
        selectedId = hit.id;
        render();
        return;
      }
    }

    // Pan canvas
    isPanning = true;
    startX = sx - viewportState.x;
    startY = sy - viewportState.y;
    viewport.classList.add('panning');
  });

  viewport.addEventListener('pointermove', (e) => {
    if (isPanning) {
      const rect = viewport.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      viewportState.x = sx - startX;
      viewportState.y = sy - startY;
      render();
    }
  });

  for (const type of ['pointerup', 'pointercancel']) {
    viewport.addEventListener(type, () => {
      isPanning = false;
      viewport.classList.remove('panning');
    });
  }

  // Wheel zoom and pan
  viewport.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const rect = viewport.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;

      if (e.ctrlKey || e.metaKey) {
        const factor = e.deltaY < 0 ? 1.1 : 0.9;
        zoomAt(sx, sy, factor);
      } else {
        viewportState.x -= e.deltaX;
        viewportState.y -= e.deltaY;
        render();
      }
    },
    { passive: false },
  );

  // Double click node to edit text
  viewport.addEventListener('dblclick', async (e) => {
    if (zoomWidget.contains(/** @type {Node} */ (e.target))) return;
    const rect = viewport.getBoundingClientRect();
    const { x, y } = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
    if (!currentLayoutRoot) return;
    const hit = hitTestNode(currentLayoutRoot, x, y);
    if (hit) {
      await promptEditNode(hit.id);
    }
  });

  // ─── Keyboard Navigation & Operations ───────────────────────────────────
  function onAddChild() {
    saveHistory();
    const newChild = addChildNode(mapData.root, selectedId, t('node.newSubtopic'));
    if (newChild) {
      selectedId = newChild.id;
      render();
      promptEditNode(newChild.id);
    }
  }

  function onAddSibling() {
    saveHistory();
    const newSibling = addSiblingNode(mapData.root, selectedId, t('node.newTopic'));
    if (newSibling) {
      selectedId = newSibling.id;
      render();
      promptEditNode(newSibling.id);
    }
  }

  function onDeleteSelected() {
    if (selectedId === 'root') return;
    saveHistory();
    const parent = findParent(mapData.root, selectedId);
    if (deleteNode(mapData.root, selectedId)) {
      if (parent) selectedId = parent.id;
      render();
    }
  }

  function onToggleCollapse() {
    const node = findNode(mapData.root, selectedId);
    if (node && node.children.length > 0) {
      saveHistory();
      node.collapsed = !node.collapsed;
      render();
    }
  }

  async function promptEditNode(id) {
    const node = findNode(mapData.root, id);
    if (!node) return;

    const input = h('input', {
      type: 'text',
      value: node.text,
      class: 'nx-input',
      style: 'width: 100%; font-size: 14px;',
    });

    const ok = await openModal({
      title: t('dialog.editNode', 'Edit Topic Text'),
      body: h('div', {}, h('label', {}, t('dialog.enterText', 'Topic text:'), input)),
      actions: [
        { label: t('common.cancel'), value: false, variant: 'ghost' },
        { label: t('common.save'), value: true, variant: 'primary' },
      ],
      dismissValue: false,
    });

    if (ok && input.value.trim()) {
      saveHistory();
      node.text = input.value.trim();
      if (node.id === 'root') {
        mapData.title = node.text;
        titleInput.value = node.text;
      }
      render();
    }
  }

  async function onTurnBranchIntoTasks() {
    const node = findNode(mapData.root, selectedId);
    if (!node) return;

    const tasks = [];
    function collectTasks(n) {
      tasks.push(`- [ ] ${n.text}`);
      n.children.forEach(collectTasks);
    }
    collectTasks(node);

    const text = tasks.join('\n');
    await openModal({
      title: t('toolbar.toTasks', 'Create Tasks from Branch'),
      body: h(
        'div',
        {},
        h('p', {}, t('dialog.tasks')),
        h(
          'textarea',
          { rows: 8, style: 'width: 100%; font-family: var(--font-mono); font-size: 13px;', readonly: true },
          text,
        ),
      ),
      actions: [
        {
          label: t('dialog.copy'),
          value: true,
          variant: 'primary',
          accept: () => {
            navigator.clipboard?.writeText(text);
            return true;
          },
        },
        { label: t('common.close'), value: false, variant: 'ghost' },
      ],
      dismissValue: false,
    });
  }

  // Only keys pressed in this window: typing in another app must not change this document.
  (container.closest('.nx-window') ?? container).addEventListener(
    'keydown',
    (/** @type {any} */ e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

      if (e.key === 'Tab') {
        e.preventDefault();
        onAddChild();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        onAddSibling();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        onDeleteSelected();
      } else if (e.key === ' ') {
        e.preventDefault();
        onToggleCollapse();
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        const node = findNode(mapData.root, selectedId);
        if (node && node.children.length > 0 && !node.collapsed) {
          selectedId = node.children[0].id;
          render();
        }
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        const parent = findParent(mapData.root, selectedId);
        if (parent) {
          selectedId = parent.id;
          render();
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redoAction();
        else undoAction();
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'y') {
        e.preventDefault();
        redoAction();
      } else if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault();
        saveMap();
      }
    },
    { signal: ctx.signal },
  );

  // ─── File Operations & Exports ──────────────────────────────────────────
  async function saveMap(path = currentPath) {
    if (!path) {
      await saveAsMap();
      return;
    }

    if (fs) {
      try {
        if (!(await file.mayWrite(path))) return;
        isDirty = false; // a change during the save sets it again
        mapData.metadata.modified = Date.now();
        const content = /\.md$/i.test(path) ? exportToMarkdown(mapData.root) : serializeMindmap(mapData);
        await file.write(path, content);
      } catch (error) {
        ctx.log.warn('Could not save the file', error);
        updateStatus(true);
        void ctx.dialog.alert(t('dialog.saveFailed', { name: path.split('/').pop() }));
        return;
      }
      currentPath = path;
      updateStatus(isDirty);
    }
  }

  async function saveAsMap() {
    const defaultName = `${mapData.title.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '_') || 'mindmap'}.nmap`;
    const path = await ctx.dialog.saveFile({
      title: t('file.saveAs', 'Save As...'),
      suggestedName: currentPath?.split('/').pop() ?? defaultName,
      startIn: currentPath?.split('/').slice(0, -1).join('/'),
    });
    if (path) await saveMap(path);
  }

  function fileMenuEntries() {
    return [
      {
        label: t('file.new', 'New Mind Map'),
        icon: 'file-plus',
        run: async () => {
          if (!(await mayDiscard())) return;
          mapData = newMap();
          currentPath = null;
          selectedId = 'root';
          showMap();
          undoStack.length = redoStack.length = 0; // they belong to the document before
          updateStatus(false);
          fitAllContent();
        },
      },
      {
        label: t('file.open', 'Open...'),
        icon: 'folder-open',
        run: () => promptOpenMap(),
      },
      'separator',
      {
        label: t('file.save', 'Save'),
        icon: 'download',
        shortcut: 'Mod+S',
        run: () => saveMap(),
      },
      {
        label: t('file.saveAs', 'Save As...'),
        icon: 'download',
        run: () => saveAsMap(),
      },
      'separator',
      {
        label: t('file.import', 'Import'),
        icon: 'upload',
        submenu: [
          {
            label: t('file.importMd', 'Import Markdown Outline'),
            run: () => promptImportMarkdown(),
          },
        ],
      },
      {
        label: t('file.export', 'Export'),
        icon: 'share',
        submenu: [
          {
            label: t('file.exportMd', 'Export as Markdown (.md)'),
            run: () => downloadFile(`${mapData.title}.md`, exportToMarkdown(mapData.root), 'text/markdown'),
          },
          {
            label: t('file.exportSvg', 'Export as SVG (.svg)'),
            run: () => exportSvgFile(),
          },
          {
            label: t('file.exportPng', 'Export as PNG (.png)'),
            run: () => exportPngFile(),
          },
          {
            label: t('file.exportNmap', 'Export as Nexus Map (.nmap)'),
            run: () => downloadFile(`${mapData.title}.nmap`, serializeMindmap(mapData), 'application/json'),
          },
        ],
      },
    ];
  }

  function showFileMenu(anchor) {
    openMenu(fileMenuEntries(), { anchor });
  }

  // Top-bar app menu (phase 14.4).
  ctx.window?.setMenu?.([{ label: t('file.menu'), items: () => fileMenuEntries() }]);

  function showExportMenu(anchor) {
    openMenu(
      [
        {
          label: t('file.exportMd', 'Export as Markdown (.md)'),
          icon: 'file-text',
          run: () => downloadFile(`${mapData.title}.md`, exportToMarkdown(mapData.root), 'text/markdown'),
        },
        {
          label: t('file.exportSvg', 'Export as SVG (.svg)'),
          icon: 'download',
          run: () => exportSvgFile(),
        },
        {
          label: t('file.exportPng', 'Export as PNG (.png)'),
          icon: 'image',
          run: () => exportPngFile(),
        },
        {
          label: t('file.exportNmap', 'Export as Nexus Map (.nmap)'),
          icon: 'download',
          run: () => downloadFile(`${mapData.title}.nmap`, serializeMindmap(mapData), 'application/json'),
        },
      ],
      { anchor },
    );
  }

  async function promptOpenMap() {
    if (!(await mayDiscard())) return;
    const path = await ctx.dialog.openFile({ title: t('file.open'), accept: ['.nmap', '.md'] });
    if (typeof path === 'string') await openPath(path);
  }

  /** @param {string} path */
  async function openPath(path) {
    try {
      mapData = await readMap(path);
    } catch (e) {
      openFailed(path, e);
      return false;
    }
    currentPath = path;
    selectedId = 'root';
    showMap();
    undoStack.length = redoStack.length = 0; // they belong to the document before
    updateStatus(false);
    fitAllContent();
  }

  async function promptImportMarkdown() {
    const textarea = h('textarea', {
      rows: 10,
      style: 'width: 100%; font-family: var(--font-mono); font-size: 13px;',
      placeholder: t('dialog.mdExample'),
    });

    const ok = await openModal({
      title: t('dialog.importMd', 'Import Markdown Outline'),
      body: h('div', {}, h('p', {}, t('dialog.pasteMd', 'Paste markdown outline:')), textarea),
      actions: [
        { label: t('common.cancel'), value: false, variant: 'ghost' },
        { label: t('file.import'), value: true, variant: 'primary' },
      ],
      dismissValue: false,
    });

    if (ok && textarea.value.trim()) {
      saveHistory();
      mapData.root = importFromMarkdown(textarea.value);
      mapData.title = mapData.root.text;
      selectedId = 'root';
      showMap();
      updateStatus(true);
      fitAllContent();
    }
  }

  function exportSvgFile() {
    const layout = computeLayout(mapData.root, mapData.layout);
    const svgStr = exportMindmapToSvg(layout, mapData.layout);
    downloadFile(`${mapData.title}.svg`, svgStr, 'image/svg+xml');
  }

  function exportPngFile() {
    const layout = computeLayout(mapData.root, mapData.layout);
    /** @type {import('./model.js').LayoutNode[]} */
    const all = [];
    function collect(n) {
      all.push(n);
      n.children.forEach(collect);
    }
    collect(layout);

    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    all.forEach((n) => {
      if (n.x < minX) minX = n.x;
      if (n.y < minY) minY = n.y;
      if (n.x + n.width > maxX) maxX = n.x + n.width;
      if (n.y + n.height > maxY) maxY = n.y + n.height;
    });

    const pad = 60;
    const width = maxX - minX + pad * 2;
    const height = maxY - minY + pad * 2;

    const offCanvas = document.createElement('canvas');
    offCanvas.width = width;
    offCanvas.height = height;
    const offCtx = offCanvas.getContext('2d');
    if (!offCtx) return;

    offCtx.fillStyle = '#f8fafc';
    offCtx.fillRect(0, 0, width, height);

    offCtx.translate(-minX + pad, -minY + pad);
    drawCurves(offCtx, layout);
    drawNodes(offCtx, layout);

    offCanvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${mapData.title}.png`;
      a.click();
      URL.revokeObjectURL(url);
    }, 'image/png');
  }

  function downloadFile(filename, content, type) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  // Initial draw
  render();

  return {
    canClose: mayDiscard,
    saveState: () => ({
      mapData: serializeMindmap(mapData),
      path: currentPath,
      dirty: isDirty,
      fileMark: file.mark(),
    }),
  };
}
