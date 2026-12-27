// @ts-check
import { escapeHtml, h, icon } from '../../ui/dom.js';
import {
  VisualizerEngine,
  exportPng,
  exportSvg,
  renderPseudocodePanel,
  renderVisualizerControls,
} from '../../ui/visualizer/engine.js';
import { createLabDocument } from '../../ui/visualizer/lab-document.js';
import {
  BinaryHeapModel,
  CircularBufferModel,
  DynamicArrayModel,
  HashTableModel,
  LinkedListModel,
  QueueModel,
  StackModel,
  TreeModel,
  TrieModel,
} from './structures.js';
import './styles.css';

/** Every structure with its empty model and the values it starts with. @type {Record<string, { create: () => any, sample: any[] }>} */
const STRUCTURES = {
  array: { create: () => new DynamicArrayModel(4), sample: [12, 45, 78] },
  stack: { create: () => new StackModel(), sample: [10, 20, 30] },
  queue: { create: () => new QueueModel(), sample: [15, 25, 35] },
  circular: { create: () => new CircularBufferModel(6), sample: [1, 2, 3] },
  slist: { create: () => new LinkedListModel(false), sample: [7, 14, 21] },
  dlist: { create: () => new LinkedListModel(true), sample: [7, 14, 21] },
  bst: { create: () => new TreeModel(false), sample: [50, 25, 75, 10, 30, 60, 90] },
  avl: { create: () => new TreeModel(true), sample: [50, 25, 75, 10, 30, 60, 90] },
  heap: { create: () => new BinaryHeapModel('max'), sample: [60, 40, 50, 10, 30, 20] },
  hash: { create: () => new HashTableModel('chaining', 7), sample: [12, 19, 26, 8, 15] },
  trie: { create: () => new TrieModel(), sample: ['cat', 'car', 'cart', 'dog'] },
};
const WORDS = ['cat', 'car', 'cart', 'dog', 'dot', 'tea', 'ten', 'tent', 'sun', 'sung'];

/** The text of a step; plain numbers, as the drawing shows them. @param {any} i18n @param {any} step */
const stepText = (i18n, step) =>
  i18n.t(step.message, Object.fromEntries(Object.entries(step.vars ?? {}).map(([k, v]) => [k, String(v)])));

/** The method of a model that adds a value. @param {any} model */
const insertName = (model) => ['insert', 'push', 'enqueue', 'insertTail'].find((name) => model[name]) ?? '';

/** @type {import('../../kernel/types').AppModule['mount']} */
export async function mount(container, ctx, args) {
  const t = (/** @type {string} */ k, /** @type {Record<string, unknown>} */ v = {}) => ctx.i18n.t(k, v);

  let currentStructureKey = 'avl';
  /** @type {any} */
  let activeModel = STRUCTURES.avl.create();

  let explanationLog = '';
  let activeElement = null;

  const engine = new VisualizerEngine({
    defaultSpeed: 150,
    getSnapshot: () => ({ ...activeModel }),
    restoreSnapshot: (snapshot) => Object.assign(activeModel, snapshot),
    onStep: (step) => {
      if (step.message) explanationLog = stepText(ctx.i18n, step);
      activeElement = step;
      updateInfo();
      pseudoPanel.update();
      renderDisplay();
    },
    onReset: () => {
      activeElement = null;
      updateInfo();
      pseudoPanel.update();
      renderDisplay();
    },
  });

  // UI Setup
  const root = h('div', { class: 'nx-ds-app' });
  const header = h('div', { class: 'nx-ds-header' });
  const controlsRow = h('div', { class: 'nx-ds-controls-row' });

  // Structure selector
  const structSelect = h(
    'select',
    { 'aria-label': t('controls.structure').replace(/:$/, ''), class: 'nx-input small' },
    [
      h('option', { value: 'array' }, t('structures.array')),
      h('option', { value: 'stack' }, t('structures.stack')),
      h('option', { value: 'queue' }, t('structures.queue')),
      h('option', { value: 'circular' }, t('structures.circular')),
      h('option', { value: 'slist' }, t('structures.slist')),
      h('option', { value: 'dlist' }, t('structures.dlist')),
      h('option', { value: 'bst' }, t('structures.bst')),
      h('option', { value: 'avl', selected: true }, t('structures.avl')),
      h('option', { value: 'heap' }, t('structures.heap')),
      h('option', { value: 'hash' }, t('structures.hash')),
      h('option', { value: 'trie' }, t('structures.trie')),
    ],
  );
  structSelect.addEventListener('change', () => {
    switchStructure(structSelect.value);
  });

  // Buttons
  const insertBtn = h('button', { class: 'nx-cs-btn primary' }, t('controls.insert'));
  insertBtn.addEventListener('click', async () => {
    const val = await ctx.dialog.prompt(t('prompts.insert'), String(Math.floor(Math.random() * 90) + 10));
    if (val !== null && val.trim()) runCommand('insert', val.trim());
  });

  const deleteBtn = h('button', { class: 'nx-cs-btn' }, t('controls.delete'));
  deleteBtn.addEventListener('click', async () => {
    // A stack, a queue and a heap give out one fixed value.
    if (!activeModel.delete) return runCommand('delete', '');
    const val = await ctx.dialog.prompt(t('prompts.delete'));
    if (val !== null && val.trim()) runCommand('delete', val.trim());
  });

  const searchBtn = h('button', { class: 'nx-cs-btn' }, t('controls.search'));
  searchBtn.addEventListener('click', async () => {
    const val = await ctx.dialog.prompt(t('prompts.search'));
    if (val !== null && val.trim()) runCommand('search', val.trim());
  });

  const randomBtn = h('button', { class: 'nx-cs-btn' }, t('controls.random'));
  randomBtn.addEventListener('click', () => {
    const { sample } = STRUCTURES[currentStructureKey];
    const pool = currentStructureKey === 'trie' ? WORDS : Array.from({ length: 90 }, (_, i) => i + 10);
    const shuffled = pool.map((value) => ({ value, order: Math.random() })).sort((a, b) => a.order - b.order);
    fill(shuffled.slice(0, sample.length).map(({ value }) => value));
  });

  const clearBtn = h(
    'button',
    { class: 'nx-cs-btn', title: t('controls.clear'), 'aria-label': t('controls.clear') },
    icon('trash', { size: 14 }),
  );
  clearBtn.addEventListener('click', () => {
    fill([]);
  });

  // Save / Load / Export
  const saveBtn = h('button', { class: 'nx-cs-btn', title: t('controls.save') }, icon('download', { size: 14 }));
  saveBtn.addEventListener('click', () => doc.save());

  const loadBtn = h('button', { class: 'nx-cs-btn', title: t('controls.load') }, icon('folder-open', { size: 14 }));
  loadBtn.addEventListener('click', () => doc.load());

  const exportPngBtn = h(
    'button',
    { class: 'nx-cs-btn', title: t('controls.exportPng') },
    icon('camera', { size: 14 }),
  );
  exportPngBtn.addEventListener('click', () => {
    doc.run(() => exportPng(displayArea, `${currentStructureKey}.png`, ctx.fs));
  });

  const exportSvgBtn = h('button', { class: 'nx-cs-btn', title: t('controls.exportSvg') }, icon('image', { size: 14 }));
  exportSvgBtn.addEventListener('click', () => {
    const svgEl = displayArea.querySelector('svg');
    doc.run(() =>
      svgEl
        ? exportSvg(svgEl, `${currentStructureKey}.svg`, ctx.fs)
        : exportPng(displayArea, `${currentStructureKey}.png`, ctx.fs),
    );
  });

  controlsRow.append(
    structSelect,
    insertBtn,
    deleteBtn,
    searchBtn,
    randomBtn,
    clearBtn,
    saveBtn,
    loadBtn,
    exportPngBtn,
    exportSvgBtn,
  );
  header.append(controlsRow);

  // CLI Bar
  const cliBar = h('div', { class: 'nx-ds-cli-bar' });
  const cliPrompt = h('span', { style: 'color:var(--accent);font-family:var(--font-mono)' }, 'nexus:ds$');
  const cliInput = h('input', {
    type: 'text',
    class: 'nx-input nx-ds-cli',
    placeholder: t('controls.cliPlaceholder'),
  });
  cliInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const line = cliInput.value.trim();
      if (line) {
        handleCliCommand(line);
        cliInput.value = '';
      }
    }
  });
  cliBar.append(cliPrompt, cliInput);

  // Engine controls
  const engineToolbar = renderVisualizerControls(engine, { locale: () => ctx.i18n.locale });

  // Main Panes
  const main = h('div', { class: 'nx-ds-main nx-side-split' });
  const viewPane = h('div', { class: 'nx-ds-view-pane' });
  const displayArea = h('div', { class: 'nx-ds-display' });
  viewPane.append(displayArea);

  // Sidebar
  const sidebar = h('div', { class: 'nx-ds-sidebar nx-side-panel' });
  const infoPanel = h('div', { class: 'nx-ds-info' });
  infoPanel.append(h('h4', {}, t('info.title')));
  const infoContent = h('div');
  infoPanel.append(infoContent);

  const pseudocodeMap = {
    en: [
      'function executeOperation():',
      '  validate parameters and structure state',
      '  traverse or rebalance as required',
      '  update pointers / memory slots',
    ],
    de: [
      'Funktion führeOperationAus():',
      '  validiere Parameter und Strukturzustand',
      '  traversiere oder balanciere nach Bedarf',
      '  aktualisiere Zeiger / Speicherzellen',
    ],
  };

  const pseudoPanel = renderPseudocodePanel(pseudocodeMap, () => (engine.getCurrentStep() ? 2 : 1), {
    locale: ctx.i18n.locale,
  });

  sidebar.append(infoPanel, pseudoPanel);
  main.append(viewPane, sidebar);
  root.append(header, cliBar, engineToolbar, main);
  container.append(root);

  // The values are quick to type again, so nothing is asked before they are replaced.
  const doc = createLabDocument(ctx, {
    disposable: true,
    suggestedName: () => `ds_${currentStructureKey}.csstate`,
    get: () => ({ type: currentStructureKey, model: activeModel }),
    set: (data) => {
      const model = Object.hasOwn(STRUCTURES, data?.type) && STRUCTURES[data.type].create();
      if (!model || Object.keys(model).some((key) => typeof data.model?.[key] !== typeof model[key])) return false;
      const before = { key: currentStructureKey, model: activeModel };
      try {
        show(data.type, Object.assign(model, data.model));
      } catch {
        show(before.key, before.model); // the values in the file cannot be drawn
        return false;
      }
    },
  });

  /** Shows a model and forgets the steps of the one before. */
  function show(/** @type {string} */ type, /** @type {any} */ model, log = '') {
    currentStructureKey = type;
    structSelect.value = type;
    activeModel = model;
    explanationLog = log;
    activeElement = null;
    engine.init(function* () {});
    updateInfo();
    pseudoPanel.update();
    renderDisplay();
  }

  /** Fills an empty structure. @param {any[]} values */
  function fill(values, log = '') {
    const model = STRUCTURES[currentStructureKey].create();
    for (const value of values) Array.from(model[insertName(model)](value));
    show(currentStructureKey, model, log);
  }

  function switchStructure(/** @type {string} */ type) {
    currentStructureKey = type;
    fill(STRUCTURES[type].sample, t('info.initialized'));
  }

  function runCommand(/** @type {string} */ op, /** @type {string} */ arg) {
    // Finish the operation that still plays, or its result would be lost.
    if (engine.isPlaying || engine.currentIndex >= 0) while (engine.stepForward());

    let name = '';
    if (op === 'insert' || op === 'push' || op === 'enqueue') name = insertName(activeModel);
    else if (op === 'delete' || op === 'pop' || op === 'dequeue')
      name = ['delete', 'pop', 'dequeue', 'extract'].find((method) => activeModel[method]) ?? '';
    else if (op === 'search' || op === 'extract') name = op;

    const explain = (/** @type {string} */ key) => {
      explanationLog = t(key, { command: op });
      updateInfo();
    };
    if (!name || !activeModel[name]) return explain('controls.unsupported');

    const takesText = currentStructureKey === 'trie' || currentStructureKey === 'hash';
    const val = currentStructureKey === 'trie' || !arg || isNaN(Number(arg)) ? arg : Number(arg);
    const needsValue = !['pop', 'dequeue', 'extract'].includes(name);
    if (needsValue && (val === '' || (!takesText && typeof val !== 'number'))) return explain('controls.needsValue');

    engine.init(() => activeModel[name](val));
    engine.play();
  }

  function handleCliCommand(cmd) {
    const parts = cmd.trim().split(/\s+/);
    const op = parts[0].toLowerCase();
    const arg = parts.slice(1).join(' ');
    runCommand(op, arg);
  }

  function updateInfo() {
    let sizeText = '';
    if (activeModel.size !== undefined)
      sizeText = t('info.sizeCap', { size: activeModel.size, capacity: activeModel.capacity });
    else if (activeModel.items) sizeText = t('info.items', { count: activeModel.items.length });
    else if (activeModel.count !== undefined) sizeText = t('info.count', { count: activeModel.count });
    else if (activeModel.heap) sizeText = t('info.heapSize', { count: activeModel.heap.length });

    infoContent.innerHTML = `
      <div><strong>${t(`structures.${currentStructureKey}`)}</strong></div>
      <div>${escapeHtml(sizeText)}</div>
      <div style="margin-top:8px;color:var(--accent)">${escapeHtml(explanationLog)}</div>
    `;
  }

  function renderDisplay() {
    displayArea.innerHTML = '';

    if (currentStructureKey === 'array') {
      const arrContainer = h('div', { style: 'display:flex;align-items:center;' });
      for (let i = 0; i < activeModel.capacity; i++) {
        const val = activeModel.data[i];
        const isHighlight = activeElement && activeElement.index === i;
        const box = h(
          'div',
          { class: `nx-ds-box${isHighlight ? ' highlight' : ''}` },
          val !== null ? String(val) : '—',
        );
        arrContainer.append(box);
      }
      displayArea.append(arrContainer);
    } else if (currentStructureKey === 'stack') {
      const stackContainer = h('div', {
        style:
          'display:flex;flex-direction:column-reverse;align-items:center;border-bottom:3px solid var(--accent);padding:8px;',
      });
      for (let i = 0; i < activeModel.items.length; i++) {
        const val = activeModel.items[i];
        const box = h('div', { class: 'nx-ds-box' }, String(val));
        stackContainer.append(box);
      }
      displayArea.append(stackContainer);
    } else if (currentStructureKey === 'queue' || currentStructureKey === 'circular') {
      const qContainer = h('div', { style: 'display:flex;align-items:center;' });
      const items = currentStructureKey === 'circular' ? activeModel.buffer : activeModel.items;
      for (let i = 0; i < items.length; i++) {
        const val = items[i];
        let label = val !== null ? String(val) : '—';
        if (currentStructureKey === 'circular') {
          if (i === activeModel.head) label += ' (H)';
          if (i === activeModel.tail) label += ' (T)';
        }
        const box = h('div', { class: 'nx-ds-box' }, label);
        qContainer.append(box);
      }
      displayArea.append(qContainer);
    } else if (currentStructureKey === 'slist' || currentStructureKey === 'dlist') {
      const listContainer = h('div', { style: 'display:flex;align-items:center;' });
      for (let i = 0; i < activeModel.nodes.length; i++) {
        const node = activeModel.nodes[i];
        const box = h('div', { class: 'nx-ds-box' }, String(node.val));
        listContainer.append(box);
        if (i < activeModel.nodes.length - 1) {
          listContainer.append(h('span', { class: 'nx-ds-arrow' }, currentStructureKey === 'dlist' ? '⇄' : '→'));
        }
      }
      displayArea.append(listContainer);
    } else if (currentStructureKey === 'bst' || currentStructureKey === 'avl') {
      renderTreeSvg(activeModel.root);
    } else if (currentStructureKey === 'heap') {
      // Tree view + Array view
      const wrap = h('div', { style: 'display:flex;flex-direction:column;align-items:center;gap:16px;' });
      const arrView = h('div', { style: 'display:flex;align-items:center;' });
      for (let i = 0; i < activeModel.heap.length; i++) {
        const box = h('div', { class: 'nx-ds-box' }, String(activeModel.heap[i]));
        arrView.append(box);
      }
      wrap.append(arrView);
      displayArea.append(wrap);
      renderHeapSvg(activeModel.heap, wrap);
    } else if (currentStructureKey === 'hash') {
      const hashContainer = h('div', { style: 'display:flex;flex-direction:column;gap:6px;' });
      for (let i = 0; i < activeModel.capacity; i++) {
        const row = h('div', { style: 'display:flex;align-items:center;gap:8px;' });
        const idxBox = h('span', { class: 'nx-cs-counter-badge' }, `[${i}]`);
        row.append(idxBox);

        if (activeModel.mode === 'chaining') {
          const chain = activeModel.buckets[i] || [];
          for (const item of chain) {
            row.append(h('div', { class: 'nx-ds-box small' }, String(item)));
            row.append(h('span', { class: 'nx-ds-arrow' }, '→'));
          }
        } else {
          const val = activeModel.buckets[i];
          row.append(h('div', { class: 'nx-ds-box small' }, val !== null ? String(val) : '—'));
        }
        hashContainer.append(row);
      }
      displayArea.append(hashContainer);
    } else if (currentStructureKey === 'trie') {
      renderTrieSvg(activeModel.root);
    }
  }

  function renderTreeSvg(rootNode) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', '580');
    svg.setAttribute('height', '320');
    svg.style.overflow = 'visible';

    function drawNode(node, x, y, dx) {
      if (!node) return;
      if (node.left) {
        const lx = x - dx;
        const ly = y + 55;
        const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        line.setAttribute('x1', String(x));
        line.setAttribute('y1', String(y));
        line.setAttribute('x2', String(lx));
        line.setAttribute('y2', String(ly));
        line.setAttribute('stroke', 'var(--text-3)');
        line.setAttribute('stroke-width', '2');
        svg.appendChild(line);
        drawNode(node.left, lx, ly, dx * 0.55);
      }
      if (node.right) {
        const rx = x + dx;
        const ry = y + 55;
        const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        line.setAttribute('x1', String(x));
        line.setAttribute('y1', String(y));
        line.setAttribute('x2', String(rx));
        line.setAttribute('y2', String(ry));
        line.setAttribute('stroke', 'var(--text-3)');
        line.setAttribute('stroke-width', '2');
        svg.appendChild(line);
        drawNode(node.right, rx, ry, dx * 0.55);
      }

      const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      circle.setAttribute('cx', String(x));
      circle.setAttribute('cy', String(y));
      circle.setAttribute('r', '18');
      circle.setAttribute('fill', 'var(--surface-2)');
      circle.setAttribute('stroke', 'var(--accent)');
      circle.setAttribute('stroke-width', '2');
      svg.appendChild(circle);

      const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      text.setAttribute('x', String(x));
      text.setAttribute('y', String(y + 4));
      text.setAttribute('text-anchor', 'middle');
      text.setAttribute('fill', 'var(--text-1)');
      text.setAttribute('font-size', '12');
      text.setAttribute('font-weight', 'bold');
      text.textContent = String(node.val);
      svg.appendChild(text);
    }

    drawNode(rootNode, 290, 40, 120);
    displayArea.append(svg);
  }

  function renderHeapSvg(heap, parentContainer) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', '580');
    svg.setAttribute('height', '260');

    function drawHeapNode(i, x, y, dx) {
      if (i >= heap.length) return;
      const left = 2 * i + 1;
      const right = 2 * i + 2;

      if (left < heap.length) {
        const lx = x - dx;
        const ly = y + 55;
        const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        line.setAttribute('x1', String(x));
        line.setAttribute('y1', String(y));
        line.setAttribute('x2', String(lx));
        line.setAttribute('y2', String(ly));
        line.setAttribute('stroke', 'var(--text-3)');
        line.setAttribute('stroke-width', '2');
        svg.appendChild(line);
        drawHeapNode(left, lx, ly, dx * 0.55);
      }
      if (right < heap.length) {
        const rx = x + dx;
        const ry = y + 55;
        const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        line.setAttribute('x1', String(x));
        line.setAttribute('y1', String(y));
        line.setAttribute('x2', String(rx));
        line.setAttribute('y2', String(ry));
        line.setAttribute('stroke', 'var(--text-3)');
        line.setAttribute('stroke-width', '2');
        svg.appendChild(line);
        drawHeapNode(right, rx, ry, dx * 0.55);
      }

      const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      circle.setAttribute('cx', String(x));
      circle.setAttribute('cy', String(y));
      circle.setAttribute('r', '18');
      circle.setAttribute('fill', 'var(--surface-2)');
      circle.setAttribute('stroke', 'var(--warning)');
      circle.setAttribute('stroke-width', '2');
      svg.appendChild(circle);

      const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      text.setAttribute('x', String(x));
      text.setAttribute('y', String(y + 4));
      text.setAttribute('text-anchor', 'middle');
      text.setAttribute('fill', 'var(--text-1)');
      text.setAttribute('font-size', '12');
      text.setAttribute('font-weight', 'bold');
      text.textContent = String(heap[i]);
      svg.appendChild(text);
    }

    drawHeapNode(0, 290, 30, 120);
    parentContainer.append(svg);
  }

  function renderTrieSvg(rootNode) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', '580');
    svg.setAttribute('height', '320');

    function drawTrieNode(node, label, x, y, dx) {
      const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      circle.setAttribute('cx', String(x));
      circle.setAttribute('cy', String(y));
      circle.setAttribute('r', '14');
      circle.setAttribute('fill', node.isEndOfWord ? 'var(--success-soft)' : 'var(--surface-2)');
      circle.setAttribute('stroke', node.isEndOfWord ? 'var(--success)' : 'var(--accent)');
      circle.setAttribute('stroke-width', '2');
      svg.appendChild(circle);

      const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      text.setAttribute('x', String(x));
      text.setAttribute('y', String(y + 4));
      text.setAttribute('text-anchor', 'middle');
      text.setAttribute('fill', 'var(--text-1)');
      text.setAttribute('font-size', '11');
      text.textContent = label;
      svg.appendChild(text);

      const children = Object.entries(node.children);
      const childCount = children.length;
      if (childCount === 0) return;

      const spacing = dx / Math.max(1, childCount);
      children.forEach(([char, child], idx) => {
        const cx = x - dx / 2 + (idx + 0.5) * spacing;
        const cy = y + 55;

        const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        line.setAttribute('x1', String(x));
        line.setAttribute('y1', String(y));
        line.setAttribute('x2', String(cx));
        line.setAttribute('y2', String(cy));
        line.setAttribute('stroke', 'var(--text-3)');
        line.setAttribute('stroke-width', '1.5');
        svg.appendChild(line);

        drawTrieNode(child, char, cx, cy, spacing);
      });
    }

    drawTrieNode(rootNode, '•', 290, 30, 260);
    displayArea.append(svg);
  }

  switchStructure(currentStructureKey);
  doc.restore(args?.restoredState);
  engine.subscribe(() => doc.changed());

  return { saveState: doc.saveState, unmount: () => engine.pause() };
}

export const commands = {
  'datastructures.open': (ctx, args) => {
    return ctx.commands?.execute?.('shell.launchApp', { appId: 'nexus.datastructures', args });
  },
};

export const terminal = {
  ds: async (ctx, io) => {
    const args = io.args || [];
    if (args.length === 0) {
      await ctx.commands?.execute?.('shell.launchApp', { appId: 'nexus.datastructures' });
      return 0;
    }

    const type = args[0].toLowerCase();
    if (!['tree', 'avl', 'heap'].includes(type)) {
      io.err('Usage: ds [tree|avl|heap]\n');
      return 1;
    }
    io.out(`${ctx.i18n.t('cli.demo', { type })}\n`);
    if (type === 'avl' || type === 'tree') {
      const tree = new TreeModel(true);
      for (const x of [30, 20, 10]) {
        const g = tree.insert(x);
        let s = g.next();
        while (!s.done) {
          if (s.value?.type === 'rotate')
            io.out(`  ${ctx.i18n.t('cli.rotated', { step: stepText(ctx.i18n, s.value) })}\n`);
          s = g.next();
        }
      }
      io.out(`${ctx.i18n.t('cli.root', { value: tree.root?.val })}\n`);
    } else {
      const heap = new BinaryHeapModel('max');
      for (const x of [10, 40, 20, 50]) {
        const g = heap.insert(x);
        while (!g.next().done);
      }
      io.out(`${ctx.i18n.t('cli.heap', { values: heap.heap.join(', ') })}\n`);
    }
    return 0;
  },
};
