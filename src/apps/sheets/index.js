// @ts-check
import { emptyState } from '../../ui/components.js';
import { checkDocument, followFile, readUtf8 } from '../../ui/document.js';
import { capturePointer, h, icon } from '../../ui/dom.js';
import { resolvePath } from '../../ui/paths.js';
import { colToLetters, shiftFormula, parseRangeAddress, formatCellAddress } from './engine.js';
import { SpreadsheetModel, formatValue, readInput } from './model.js';
import './styles.css';

const DEFAULT_ROW_HEIGHT = 24;
const DEFAULT_COL_WIDTH = 80;
const HEADER_WIDTH = 44;
const HEADER_HEIGHT = 24;

/** @type {import('../../kernel/types').AppModule['commands']} */
export const commands = {
  'sheets.new': (ctx) => ctx.commands.execute('shell.launchApp', { appId: 'nexus.sheets', args: { newFile: true } }),
};

/** @type {import('../../kernel/types').AppModule['terminal']} */
export const terminal = {
  sheets: async (ctx, io) => {
    const args = io.args[0] ? { path: resolvePath(io.args[0], io.cwd, ctx.fs.home) } : {};
    await ctx.commands.execute('shell.launchApp', { appId: 'nexus.sheets', args });
    return 0;
  },
};

/**
 * Named mount function required by kernel registry.
 * @param {HTMLElement} container
 * @param {import('../../kernel/types').AppContext} ctx
 * @param {any} [args]
 */
export async function mount(container, ctx, args = {}) {
  const t = (key, fallback = '') => ctx.i18n.t(key) || fallback;

  function newModel(title = t('app.untitled')) {
    const next = new SpreadsheetModel();
    next.title = title;
    next.sheets[0].name = ctx.i18n.t('sheet.name', { n: 1 });
    return next;
  }
  let model = newModel();
  const sheetName = () => ctx.i18n.t('sheet.name', { n: model.sheets.length + 1 });
  const dialog = /** @type {any} */ (ctx.dialog);
  const restored = args.restoredState;
  let currentFilePath = /** @type {string | null} */ (
    restored ? (restored.path ?? null) : (args.intent?.path ?? args.path ?? null)
  );
  /** The content without the open tab: what a save would change. */
  const content = () => JSON.stringify([model.title, model.sheets]);

  let savedContent = restored?.dirty ? '' : content();

  const file = followFile(ctx, {
    restored,
    path: () => currentFilePath,
    // Text in a cell or in the formula bar is not in the workbook yet.
    isDirty: () => !!container.querySelector('input:focus') || content() !== savedContent,
    askReplace: (name) => ctx.i18n.t('dialog.confirmChanged', { name }),
    moved: (path) => {
      currentFilePath = path;
      ctx.window?.stateChanged();
    },
    removed: () => {
      savedContent = '';
      ctx.window?.stateChanged();
    },
    reload: async (path) => {
      const loaded = await loadFile(path);
      renderAll();
      return loaded;
    },
  });

  /** @param {string} path @returns {Promise<boolean>} false if it cannot be opened */
  async function loadFile(path) {
    const name = path.split('/').pop() ?? '';
    try {
      model = await file.readBytes(path, async (blob) => {
        // A CSV from Excel is often not UTF-8. The file itself stays as it is: a save writes an .nsheet.
        const text = (await readUtf8(blob)) ?? new TextDecoder('windows-1252').decode(await blob.arrayBuffer());
        if (text.includes('\0')) throw new Error('Not a text file');
        const isTable = /\.[ct]sv$/i.test(path);
        const next = newModel(isTable ? name.slice(0, -4) : undefined);
        if (isTable) {
          next.importCSV(next.activeSheetId, text, /\.tsv$/i.test(path) ? '\t' : undefined);
          next.undoStack = [];
        } else if (checkDocument(text, 'sheets').trim()) next.loadJSON(JSON.parse(text));
        return next;
      });
      savedContent = content();
      return true;
    } catch (e) {
      ctx.log.warn('Could not open the file', e);
      void dialog.alert(ctx.i18n.t('dialog.openFailed', { name }));
      return false;
    }
  }

  if (restored?.dirty) model.loadJSON(JSON.parse(restored.doc));
  else if (currentFilePath && ctx.fs && !(await loadFile(currentFilePath))) currentFilePath = null;

  function commitEdits() {
    commitInlineEdit();
    if (document.activeElement === formulaInput) commitFormula(formulaInput.value);
  }

  async function saveFile() {
    commitEdits();
    // Only .nsheet keeps formulas, formats, charts and all sheets.
    const path = /\.nsheet$/i.test(currentFilePath ?? '')
      ? currentFilePath
      : await dialog.saveFile({ suggestedName: `${model.title}.nsheet` });
    if (!path) return;
    let saving;
    try {
      if (!(await file.mayWrite(path))) return;
      saving = content();
      await file.write(path, JSON.stringify(model.toJSON()));
    } catch (error) {
      ctx.log.warn('Could not save the file', error);
      void dialog.alert(ctx.i18n.t('dialog.saveFailed', { name: path.split('/').pop() }));
      return;
    }
    currentFilePath = path;
    savedContent = saving;
    ctx.window?.stateChanged(); // the session forgets the unsaved copy
    ctx.notify({ title: ctx.i18n.t('file.saved') });
  }

  // Active UI state
  let activeCol = 0;
  let activeRow = 0;
  let selectStartCol = 0;
  let selectStartRow = 0;
  let isEditing = false;
  /** The cells of the last copy or cut in this window. @type {any} */
  let copied = null;
  let inlineInputEl = null;

  // Virtual scrolling state
  let scrollTop = 0;
  let scrollLeft = 0;
  let viewportWidth = 800;
  let viewportHeight = 600;

  // Build UI
  const root = h('div', { class: 'nx-sheets', 'data-testid': 'sheets-app' });
  (container.closest('.nx-window') ?? container).addEventListener(
    'keydown',
    (/** @type {any} */ e) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 's') return;
      e.preventDefault();
      void saveFile();
    },
    { signal: ctx.signal },
  );

  // 1. Toolbar
  const formatSelect = h(
    'select',
    {
      'aria-label': ctx.i18n.t('toolbar.format'),
      class: 'nx-select is-xs',
      onchange: (e) => applyFormat(/** @type {HTMLSelectElement} */ (e.target).value),
    },
    h('option', { value: 'general' }, t('toolbar.formatGeneral', 'General')),
    h('option', { value: 'number' }, t('toolbar.formatNumber', 'Number (1,234.56)')),
    h('option', { value: 'currency' }, t('toolbar.formatCurrency', 'Currency (€)')),
    h('option', { value: 'currency-usd' }, t('toolbar.formatCurrencyUsd', 'Currency ($)')),
    h('option', { value: 'percent' }, t('toolbar.formatPercent', 'Percent (%)')),
    h('option', { value: 'date' }, t('toolbar.formatDate', 'Date (YYYY-MM-DD)')),
  );

  const toolbar = h(
    'div',
    { class: 'nx-sheets-toolbar' },
    h(
      'button',
      { class: 'nx-btn is-xs is-ghost', title: t('toolbar.save', 'Save'), onclick: () => void saveFile() },
      icon('save'),
    ),
    h(
      'button',
      {
        class: 'nx-btn is-xs is-ghost',
        title: t('toolbar.undo', 'Undo'),
        onclick: () => {
          model.undo();
          renderAll();
        },
      },
      icon('undo'),
    ),
    h(
      'button',
      {
        class: 'nx-btn is-xs is-ghost',
        title: t('toolbar.redo', 'Redo'),
        onclick: () => {
          model.redo();
          renderAll();
        },
      },
      icon('redo'),
    ),
    h('div', { class: 'nx-sheets-separator' }),
    h(
      'button',
      {
        class: 'nx-btn is-xs is-ghost',
        title: t('toolbar.bold', 'Bold'),
        onclick: () => toggleStyle('bold'),
      },
      h('strong', {}, 'B'),
    ),
    h(
      'button',
      {
        class: 'nx-btn is-xs is-ghost',
        title: t('toolbar.italic', 'Italic'),
        onclick: () => toggleStyle('italic'),
      },
      h('em', {}, 'I'),
    ),
    h('div', { class: 'nx-sheets-separator' }),
    h(
      'button',
      {
        class: 'nx-btn is-xs is-ghost',
        title: t('toolbar.alignLeft', 'Align Left'),
        onclick: () => setAlign('left'),
      },
      icon('view-list'),
    ),
    h(
      'button',
      {
        class: 'nx-btn is-xs is-ghost',
        title: t('toolbar.alignCenter', 'Align Center'),
        onclick: () => setAlign('center'),
      },
      icon('menu'),
    ),
    h(
      'button',
      {
        class: 'nx-btn is-xs is-ghost',
        title: t('toolbar.alignRight', 'Align Right'),
        onclick: () => setAlign('right'),
      },
      icon('view-details'),
    ),
    h('div', { class: 'nx-sheets-separator' }),
    formatSelect,
    h('div', { class: 'nx-sheets-separator' }),
    h(
      'button',
      {
        class: 'nx-btn is-xs is-ghost',
        title: t('toolbar.sortAsc', 'Sort Ascending'),
        onclick: () => sortSelection(true),
      },
      icon('sort'),
      ' ▲',
    ),
    h(
      'button',
      {
        class: 'nx-btn is-xs is-ghost',
        title: t('toolbar.sortDesc', 'Sort Descending'),
        onclick: () => sortSelection(false),
      },
      icon('sort'),
      ' ▼',
    ),
    h('div', { class: 'nx-sheets-separator' }),
    h(
      'button',
      {
        class: 'nx-btn is-xs is-ghost',
        title: t('toolbar.addChart', 'Insert Chart'),
        onclick: showAddChartDialog,
      },
      icon('activity'),
      ` ${ctx.i18n.t('chart.short')}`,
    ),
    h(
      'button',
      {
        class: 'nx-btn is-xs is-ghost',
        title: t('toolbar.exportCsv', 'Export CSV'),
        onclick: exportCsvFile,
      },
      icon('download'),
      ' CSV',
    ),
  );

  // 2. Formula Bar
  const cellAddrDisplay = h('div', { class: 'nx-sheets-cell-addr' }, 'A1');
  const formulaInput = h('input', {
    class: 'nx-input is-xs is-mono nx-sheets-formula',
    placeholder: t('formula.placeholder', 'Enter value or formula (e.g. =SUM(A1:B10))'),
    onkeydown: (e) => {
      if (e.key === 'Enter') {
        viewport.focus(); // the blur commits
      } else if (e.key === 'Escape') {
        updateFormulaBar();
        viewport.focus();
      }
    },
    onblur: () => {
      commitFormula(formulaInput.value);
    },
  });

  const formulaBar = h(
    'div',
    { class: 'nx-sheets-formula-bar' },
    cellAddrDisplay,
    h('span', { class: 'nx-sheets-fx' }, 'fx'),
    formulaInput,
  );

  // 3. Viewport & Grid
  const viewport = h('div', {
    class: 'nx-sheets-viewport',
    tabIndex: 0,
    onscroll: () => {
      scrollTop = viewport.scrollTop;
      scrollLeft = viewport.scrollLeft;
      renderGrid();
    },
    onkeydown: handleKeyDown,
  });

  const grid = h('div', { class: 'nx-sheets-grid' });
  viewport.appendChild(grid);

  // 4. Tabs Bar
  const tabsBar = h('div', { class: 'nx-sheets-tabs-bar' });

  root.appendChild(toolbar);
  root.appendChild(formulaBar);
  root.appendChild(viewport);
  root.appendChild(tabsBar);
  container.appendChild(root);

  // Measure initial size
  requestAnimationFrame(() => {
    renderTabs(); // before the measuring: the tabs take height from the grid
    viewportWidth = viewport.clientWidth || 800;
    viewportHeight = viewport.clientHeight || 600;
    renderGrid();
    updateFormulaBar();
  });

  ctx.window.onResize(onResize);

  function onResize() {
    const [width, height] = [viewport.clientWidth || 800, viewport.clientHeight || 600];
    if (width === viewportWidth && height === viewportHeight) return; // the first call comes right after the first drawing
    viewportWidth = width;
    viewportHeight = height;
    if (isEditing) scrollToActiveCell(); // the keyboard of a phone takes half of the window
    renderGrid();
  }

  function getColWidth(sheet, col) {
    return sheet.colWidths?.[col] || DEFAULT_COL_WIDTH;
  }

  function getRowHeight(sheet, row) {
    return sheet.rowHeights?.[row] || DEFAULT_ROW_HEIGHT;
  }

  function getColOffset(sheet, targetCol) {
    let offset = HEADER_WIDTH;
    for (let c = 0; c < targetCol; c++) {
      offset += getColWidth(sheet, c);
    }
    return offset;
  }

  function getRowOffset(sheet, targetRow) {
    let offset = HEADER_HEIGHT;
    for (let r = 0; r < targetRow; r++) {
      offset += getRowHeight(sheet, r);
    }
    return offset;
  }

  function renderAll() {
    renderTabs();
    renderGrid();
    updateFormulaBar();
  }

  /** The selected cells, from the top left to the bottom right one. */
  function selection() {
    return {
      minCol: Math.min(activeCol, selectStartCol),
      maxCol: Math.max(activeCol, selectStartCol),
      minRow: Math.min(activeRow, selectStartRow),
      maxRow: Math.max(activeRow, selectStartRow),
    };
  }

  /** Changes all selected cells in one undo step. @param {(col: number, row: number, raw: string) => void} change */
  function changeSelection(change) {
    const { minCol, maxCol, minRow, maxRow } = selection();
    model.batch(() => {
      for (let r = minRow; r <= maxRow; r++) {
        for (let c = minCol; c <= maxCol; c++) change(c, r, model.getActiveSheet().cells[`${c}:${r}`]?.raw ?? '');
      }
    });
    renderGrid();
  }

  /** Makes a cell the active one and scrolls it into view. */
  function moveTo(col, row, extend = false) {
    const sheet = model.getActiveSheet();
    activeCol = Math.max(0, Math.min(col, sheet.colCount - 1));
    activeRow = Math.max(0, Math.min(row, sheet.rowCount - 1));
    if (!extend) [selectStartCol, selectStartRow] = [activeCol, activeRow];
    scrollToActiveCell();
    renderGrid();
    updateFormulaBar();
  }

  function scrollToActiveCell() {
    const sheet = model.getActiveSheet();
    const left = getColOffset(sheet, activeCol);
    const top = getRowOffset(sheet, activeRow);
    const right = left + getColWidth(sheet, activeCol);
    const bottom = top + getRowHeight(sheet, activeRow);
    scrollLeft = Math.min(left - HEADER_WIDTH, Math.max(viewport.scrollLeft, right - viewportWidth));
    scrollTop = Math.min(top - HEADER_HEIGHT, Math.max(viewport.scrollTop, bottom - viewportHeight));
    viewport.scrollTo(scrollLeft, scrollTop);
  }

  function renderTabs() {
    tabsBar.innerHTML = '';
    for (const sheet of model.sheets) {
      const tab = h(
        'button',
        {
          class: `nx-sheets-tab ${sheet.id === model.activeSheetId ? 'is-active' : ''}`,
          onclick: () => {
            model.activeSheetId = sheet.id;
            renderAll();
          },
        },
        sheet.name,
      );
      tabsBar.appendChild(tab);
    }

    const addBtn = h(
      'button',
      {
        class: 'nx-btn is-xs is-ghost',
        title: t('sheet.add', 'Add Sheet'),
        onclick: () => {
          model.addSheet(sheetName());
          renderAll();
        },
      },
      icon('plus'),
    );
    tabsBar.appendChild(addBtn);
  }

  function renderGrid() {
    // Every change ends here: the session keeps the unsaved work for the next start.
    ctx.window?.stateChanged();
    // An open editor stays in the page: its removal is a blur, and a blur commits.
    for (const el of [...grid.children]) if (el !== inlineInputEl) el.remove();
    const sheet = model.getActiveSheet();

    const totalWidth = getColOffset(sheet, sheet.colCount);
    const totalHeight = getRowOffset(sheet, sheet.rowCount);

    grid.style.width = `${totalWidth}px`;
    grid.style.height = `${totalHeight}px`;

    // Calculate visible window
    let startCol = 0;
    let endCol = sheet.colCount - 1;
    let currentX = HEADER_WIDTH;
    for (let c = 0; c < sheet.colCount; c++) {
      const w = getColWidth(sheet, c);
      if (currentX + w < scrollLeft) {
        startCol = c + 1;
      }
      if (currentX > scrollLeft + viewportWidth) {
        endCol = c;
        break;
      }
      currentX += w;
    }

    let startRow = 0;
    let endRow = sheet.rowCount - 1;
    let currentY = HEADER_HEIGHT;
    for (let r = 0; r < sheet.rowCount; r++) {
      const h_row = getRowHeight(sheet, r);
      if (currentY + h_row < scrollTop) {
        startRow = r + 1;
      }
      if (currentY > scrollTop + viewportHeight) {
        endRow = r;
        break;
      }
      currentY += h_row;
    }

    // Add extra padding rows/cols for smooth scrolling
    startCol = Math.max(0, startCol - 2);
    endCol = Math.min(sheet.colCount - 1, endCol + 3);
    startRow = Math.max(0, startRow - 3);
    endRow = Math.min(sheet.rowCount - 1, endRow + 5);

    // 1. Corner Header
    const corner = h('div', { class: 'nx-sheets-corner' });
    grid.appendChild(corner);

    // 2. Column Headers
    for (let c = startCol; c <= endCol; c++) {
      const colX = getColOffset(sheet, c);
      const colW = getColWidth(sheet, c);
      const header = h(
        'div',
        {
          class: 'nx-sheets-col-header',
          style: `left: ${colX}px; top: ${scrollTop}px; width: ${colW}px;`,
        },
        colToLetters(c),
      );
      grid.appendChild(header);
    }

    // 3. Row Headers
    for (let r = startRow; r <= endRow; r++) {
      const rowY = getRowOffset(sheet, r);
      const rowH = getRowHeight(sheet, r);
      const header = h(
        'div',
        {
          class: 'nx-sheets-row-header',
          style: `left: ${scrollLeft}px; top: ${rowY}px; height: ${rowH}px;`,
        },
        String(r + 1),
      );
      grid.appendChild(header);
    }

    const { minCol, maxCol, minRow, maxRow } = selection();

    // 4. Cells
    for (let r = startRow; r <= endRow; r++) {
      const rowY = getRowOffset(sheet, r);
      const rowH = getRowHeight(sheet, r);

      for (let c = startCol; c <= endCol; c++) {
        const colX = getColOffset(sheet, c);
        const colW = getColWidth(sheet, c);

        const isAct = c === activeCol && r === activeRow;
        const isSel = c >= minCol && c <= maxCol && r >= minRow && r <= maxRow;

        const cell = sheet.cells[`${c}:${r}`];
        const displayVal = cell ? formatValue(cell.value, cell.format) : '';

        let cellStyle = `left: ${colX}px; top: ${rowY}px; width: ${colW}px; height: ${rowH}px;`;
        if (cell?.style?.bold) cellStyle += ' font-weight: bold;';
        if (cell?.style?.italic) cellStyle += ' font-style: italic;';
        if (cell?.style?.color) cellStyle += ` color: ${cell.style.color};`;
        if (cell?.style?.bgColor) cellStyle += ` background-color: ${cell.style.bgColor};`;
        if (cell?.style?.align) cellStyle += ` text-align: ${cell.style.align};`;

        const cellEl = h(
          'div',
          {
            class: `nx-sheets-cell ${isAct ? 'is-active' : ''} ${isSel ? 'is-selected' : ''}`,
            style: cellStyle,
            onmousedown: (e) => onCellMouseDown(c, r, e),
            // A finger drags from the active cell; from any other cell it scrolls.
            onpointerdown: (e) => isAct && e.pointerType !== 'mouse' && onCellMouseDown(c, r, e),
          },
          displayVal,
        );

        // Fill handle on active or max selection cell
        if (isAct && c === maxCol && r === maxRow) {
          const fillHandle = h('div', {
            class: 'nx-sheets-fill-handle',
            onmousedown: onFillHandleMouseDown,
            onpointerdown: (e) => e.pointerType !== 'mouse' && onFillHandleMouseDown(e),
          });
          cellEl.appendChild(fillHandle);
        }

        grid.appendChild(cellEl);
      }
    }

    // 5. Render Charts
    renderCharts(sheet);
  }

  function renderCharts(sheet) {
    if (!sheet.charts || sheet.charts.length === 0) return;

    for (const chart of sheet.charts) {
      const chartX = getColOffset(sheet, chart.col);
      const chartY = getRowOffset(sheet, chart.row);

      const overlay = h(
        'div',
        {
          class: 'nx-sheets-chart-overlay',
          style: `left: ${chartX}px; top: ${chartY}px; width: ${chart.width}px; height: ${chart.height}px;`,
        },
        h(
          'div',
          { class: 'nx-sheets-chart-header' },
          h('span', {}, chart.title),
          h(
            'button',
            {
              class: 'nx-btn is-xs is-ghost',
              title: t('chart.delete'),
              onclick: () => {
                model.removeChart(sheet.id, chart.id);
                renderGrid();
              },
            },
            icon('close'),
          ),
        ),
      );

      const canvas = /** @type {HTMLCanvasElement} */ (
        h('canvas', {
          class: 'nx-sheets-chart-canvas',
          width: chart.width - 16,
          height: chart.height - 40,
        })
      );
      overlay.appendChild(canvas);
      grid.appendChild(overlay);

      drawChartCanvas(canvas, chart, sheet);
    }
  }

  function drawChartCanvas(canvas, chart, sheet) {
    const ctx2d = canvas.getContext('2d');
    if (!ctx2d) return;

    const range = parseRangeAddress(chart.range);
    if (!range) return;

    // Collect data points from range
    const labels = [];
    const values = [];
    let hasNumbers = false;
    const valueCol = Math.min(range.startCol + 1, range.endCol); // one column: values without labels

    for (let r = range.startRow; r <= range.endRow; r++) {
      const labelCell = valueCol > range.startCol ? sheet.cells[`${range.startCol}:${r}`] : null;
      const valCell = sheet.cells[`${valueCol}:${r}`];
      labels.push(labelCell ? String(labelCell.value) : `R${r + 1}`);
      values.push(valCell ? Number(valCell.value) || 0 : 0);
      hasNumbers ||= !!valCell && valCell.value !== '' && Number.isFinite(Number(valCell.value));
    }
    if (!hasNumbers) {
      canvas.replaceWith(emptyState({ icon: 'activity', title: ctx.i18n.t('chart.empty') }));
      return;
    }

    const w = canvas.width;
    const h_can = canvas.height;
    ctx2d.clearRect(0, 0, w, h_can);

    if (values.length === 0) return;

    const maxVal = Math.max(...values, 1);
    const pad = 30;

    if (chart.type === 'pie') {
      const total = values.reduce((a, b) => a + Math.max(0, b), 0) || 1;
      let startAngle = 0;
      const cx = w / 2;
      const cy = h_can / 2;
      const radius = Math.min(cx, cy) - 20;
      const colors = ['#38bdf8', '#818cf8', '#c084fc', '#f472b6', '#fb7185', '#34d399', '#fbbf24'];

      for (let i = 0; i < values.length; i++) {
        const slice = (Math.max(0, values[i]) / total) * 2 * Math.PI;
        ctx2d.beginPath();
        ctx2d.moveTo(cx, cy);
        ctx2d.arc(cx, cy, radius, startAngle, startAngle + slice);
        ctx2d.fillStyle = colors[i % colors.length];
        ctx2d.fill();
        startAngle += slice;
      }
    } else if (chart.type === 'line') {
      ctx2d.strokeStyle = '#38bdf8';
      ctx2d.lineWidth = 2;
      ctx2d.beginPath();

      const step = (w - pad * 2) / Math.max(values.length - 1, 1);
      for (let i = 0; i < values.length; i++) {
        const x = pad + i * step;
        const y = h_can - pad - (values[i] / maxVal) * (h_can - pad * 2);
        if (i === 0) ctx2d.moveTo(x, y);
        else ctx2d.lineTo(x, y);
      }
      ctx2d.stroke();

      // Draw points
      ctx2d.fillStyle = '#818cf8';
      for (let i = 0; i < values.length; i++) {
        const x = pad + i * step;
        const y = h_can - pad - (values[i] / maxVal) * (h_can - pad * 2);
        ctx2d.beginPath();
        ctx2d.arc(x, y, 4, 0, Math.PI * 2);
        ctx2d.fill();
      }
    } else {
      // Bar chart default
      const barWidth = (w - pad * 2) / values.length - 8;
      ctx2d.fillStyle = '#38bdf8';

      for (let i = 0; i < values.length; i++) {
        const x = pad + i * (barWidth + 8);
        const barHeight = (values[i] / maxVal) * (h_can - pad * 2);
        const y = h_can - pad - barHeight;
        ctx2d.fillRect(x, y, barWidth, barHeight);

        ctx2d.fillStyle = '#94a3b8';
        ctx2d.font = '10px monospace';
        ctx2d.fillText(labels[i].slice(0, 5), x, h_can - 10);
        ctx2d.fillStyle = '#38bdf8';
      }
    }
  }

  /** The column and the row at a point of the screen. @returns {[number, number]} */
  function cellAt(clientX, clientY) {
    const rect = viewport.getBoundingClientRect();
    const x = clientX - rect.left + viewport.scrollLeft;
    const y = clientY - rect.top + viewport.scrollTop;

    const sheet = model.getActiveSheet();
    let c = 0;
    let curX = HEADER_WIDTH;
    while (c < sheet.colCount && curX + getColWidth(sheet, c) < x) {
      curX += getColWidth(sheet, c);
      c++;
    }

    let r = 0;
    let curY = HEADER_HEIGHT;
    while (r < sheet.rowCount && curY + getRowHeight(sheet, r) < y) {
      curY += getRowHeight(sheet, r);
      r++;
    }
    return [Math.min(c, sheet.colCount - 1), Math.min(r, sheet.rowCount - 1)];
  }

  let pointerDrag = false;

  /** Follows the mouse or the finger that pressed, until it is released. */
  function trackDrag(down, onMove, onDrop = () => {}) {
    const mouse = down.type === 'mousedown';
    if (mouse && pointerDrag) return; // a pen sends mouse events, too
    pointerDrag = !mouse;
    if (!mouse) capturePointer(viewport, down.pointerId); // the drag redraws the cells
    const [move, up] = mouse ? ['mousemove', 'mouseup'] : ['pointermove', 'pointerup'];
    const types = [move, up, 'pointercancel'];
    const follow = (ev) => {
      if (ev.pointerId !== down.pointerId) return; // another finger
      if (ev.type === move) return onMove(ev);
      for (const type of types) window.removeEventListener(type, follow);
      pointerDrag = false;
      if (ev.type === up) onDrop(ev);
    };
    for (const type of types) window.addEventListener(type, follow, { signal: ctx.signal });
  }

  function onCellMouseDown(col, row, e) {
    commitEdits(); // before the formula bar shows the new cell

    // Every press draws the grid again, so the browser never sends a double click.
    if (e.detail === 2 && col === activeCol && row === activeRow) {
      e.preventDefault(); // the editor keeps the focus
      startInlineEdit(col, row);
      return;
    }

    if (e.type === 'mousedown') {
      // The redraw removes the pressed cell, and Safari then gives the focus to nothing.
      e.preventDefault();
      viewport.focus({ preventScroll: true });
    }
    activeCol = col;
    activeRow = row;

    if (e.shiftKey) {
      // Expand selection
    } else {
      selectStartCol = col;
      selectStartRow = row;
    }

    updateFormulaBar();
    renderGrid();

    const onMove = (ev) => {
      [activeCol, activeRow] = cellAt(ev.clientX, ev.clientY);
      updateFormulaBar();
      renderGrid();
    };

    trackDrag(e, onMove);
  }

  function onFillHandleMouseDown(e) {
    e.stopPropagation();
    // The touch area is bigger than the handle. A finger sends mouse events only for a tap: it means the cell there.
    const box = e.currentTarget.getBoundingClientRect();
    const beside = e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom;
    if (e.type === 'mousedown' && beside && !pointerDrag) {
      return onCellMouseDown(...cellAt(e.clientX, e.clientY), e);
    }

    const sheet = model.getActiveSheet();
    const { minCol, maxCol, minRow, maxRow } = selection();

    // A finger presses next to the small handle: only the way it moves counts.
    const offset = e.clientY - e.currentTarget.parentElement.getBoundingClientRect().bottom + 1;

    const onUp = (ev) => {
      const [, targetRow] = cellAt(ev.clientX, ev.clientY - offset);
      if (targetRow > maxRow) {
        // Dragged down: replicate rows
        const height = maxRow - minRow + 1;
        model.batch(() => {
          for (let rTarget = maxRow + 1; rTarget <= targetRow; rTarget++) {
            const sourceRow = minRow + ((rTarget - maxRow - 1) % height);

            for (let c = minCol; c <= maxCol; c++) {
              const sourceCell = sheet.cells[`${c}:${sourceRow}`];
              if (sourceCell) {
                const shiftedRaw = shiftFormula(sourceCell.raw, 0, rTarget - sourceRow);
                model.setCell(sheet.id, c, rTarget, shiftedRaw, sourceCell.style, sourceCell.format);
              }
            }
          }
        });
        activeRow = targetRow;
        renderGrid();
      }
    };

    trackDrag(e, () => {}, onUp);
  }

  function startInlineEdit(col, row, initialRaw = model.getActiveSheet().cells[`${col}:${row}`]?.raw ?? '') {
    if (isEditing) commitInlineEdit();
    isEditing = true;

    const sheet = model.getActiveSheet();

    const colX = getColOffset(sheet, col);
    const rowY = getRowOffset(sheet, row);
    const colW = getColWidth(sheet, col);
    const rowH = getRowHeight(sheet, row);

    inlineInputEl = h('input', {
      class: 'nx-sheets-cell-editor',
      style: `left: ${colX}px; top: ${rowY}px; width: ${colW}px; height: ${rowH}px;`,
      value: initialRaw,
      onkeydown: (e) => {
        e.stopPropagation(); // else the grid takes the Enter too and opens the next cell
        if (e.key === 'Enter' || e.key === 'Tab') {
          e.preventDefault();
          commitInlineEdit();
          moveTo(activeCol + (e.key === 'Tab' ? (e.shiftKey ? -1 : 1) : 0), activeRow + (e.key === 'Enter' ? 1 : 0));
          viewport.focus({ preventScroll: true });
        } else if (e.key === 'Escape') {
          cancelInlineEdit();
          viewport.focus({ preventScroll: true });
        }
      },
      onblur: () => commitInlineEdit(),
    });

    grid.appendChild(inlineInputEl);
    scrollToActiveCell();
    inlineInputEl.focus({ preventScroll: true });
  }

  function commitInlineEdit() {
    if (!isEditing || !inlineInputEl) return;
    const { value } = closeInlineEditor();
    model.setCell(model.getActiveSheet().id, activeCol, activeRow, readInput(value));
    renderGrid();
    updateFormulaBar();
  }

  /** Forgets the editor before it goes: its removal is a blur, and a blur commits. */
  function closeInlineEditor() {
    const editor = inlineInputEl;
    inlineInputEl = null;
    isEditing = false;
    editor.remove();
    return editor;
  }

  function cancelInlineEdit() {
    if (inlineInputEl) closeInlineEditor();
    renderGrid();
  }

  function updateFormulaBar() {
    cellAddrDisplay.textContent = formatCellAddress(activeCol, activeRow);
    const sheet = model.getActiveSheet();
    const cell = sheet.cells[`${activeCol}:${activeRow}`];
    formulaInput.value = cell ? cell.raw : '';
    formatSelect.value = cell?.format ?? 'general';
  }

  function commitFormula(val) {
    const sheet = model.getActiveSheet();
    model.setCell(sheet.id, activeCol, activeRow, readInput(val));
    renderGrid();
  }

  function toggleStyle(key) {
    const sheet = model.getActiveSheet();
    const on = !sheet.cells[`${activeCol}:${activeRow}`]?.style?.[key];
    changeSelection((c, r, raw) => model.setCell(sheet.id, c, r, raw, { [key]: on }));
  }

  function setAlign(align) {
    changeSelection((c, r, raw) => model.setCell(model.activeSheetId, c, r, raw, { align }));
  }

  function applyFormat(format) {
    changeSelection((c, r, raw) => model.setCell(model.activeSheetId, c, r, raw, undefined, format));
  }

  function sortSelection(ascending) {
    const sheet = model.getActiveSheet();
    const { minCol, maxCol, minRow, maxRow } = selection();
    model.sortRange(sheet.id, minCol, minRow, maxCol, maxRow, minCol, ascending);
    renderGrid();
    updateFormulaBar();
  }

  function handleKeyDown(e) {
    if (isEditing) return;
    const sheet = model.getActiveSheet();

    const key = (e.ctrlKey || e.metaKey) && !e.altKey ? `mod+${e.key.toLowerCase()}` : e.key;

    if (key === 'ArrowUp') {
      moveTo(activeCol, activeRow - 1, e.shiftKey);
    } else if (key === 'ArrowDown') {
      moveTo(activeCol, activeRow + 1, e.shiftKey);
    } else if (key === 'ArrowLeft') {
      moveTo(activeCol - 1, activeRow, e.shiftKey);
    } else if (key === 'ArrowRight') {
      moveTo(activeCol + 1, activeRow, e.shiftKey);
    } else if (key === 'Delete' || key === 'Backspace') {
      changeSelection((c, r) => model.setCell(sheet.id, c, r, ''));
      updateFormulaBar();
    } else if (key === 'Enter') {
      startInlineEdit(activeCol, activeRow);
    } else if (key === 'mod+z' || key === 'mod+y') {
      if (key === 'mod+y' || e.shiftKey) model.redo();
      else model.undo();
      renderAll();
    } else if (key === 'mod+c' || key === 'mod+x') {
      const { minCol, maxCol, minRow, maxRow } = selection();
      copied = { ...model.copyRange(sheet.id, minCol, minRow, maxCol, maxRow), cut: key === 'mod+x' };
      ctx.clipboard.writeText(copied.text).catch(() => {});
      if (key === 'mod+x') changeSelection((c, r) => model.setCell(sheet.id, c, r, ''));
      updateFormulaBar();
    } else {
      // A typed sign replaces the content of the cell: the browser puts it into the new editor.
      if (key.length === 1 && !e.ctrlKey && !e.metaKey) startInlineEdit(activeCol, activeRow, '');
      return;
    }
    e.preventDefault();
  }

  // Firefox and Safari ask before an app reads the clipboard, but not for a paste. Firefox sends it to the body.
  document.addEventListener(
    'paste',
    (e) => {
      const text = e.clipboardData?.getData('text/plain');
      if (!text || document.activeElement !== viewport) return;
      e.preventDefault();
      const { minCol, maxCol, minRow, maxRow } = selection();
      const sheet = model.getActiveSheet();
      // The clipboard holds only the values: the formulas come from the cells that were copied here.
      if (text.replaceAll('\r\n', '\n') === copied?.text)
        model.pasteRange(sheet.id, minCol, minRow, copied, maxCol, maxRow);
      else model.importTSV(sheet.id, minCol, minRow, text, maxCol, maxRow);
      renderGrid();
      updateFormulaBar();
    },
    { signal: ctx.signal },
  );

  function showAddChartDialog() {
    const sheet = model.getActiveSheet();
    const { minCol, maxCol, minRow, maxRow } = selection();
    const rangeStr = `${formatCellAddress(minCol, minRow)}:${formatCellAddress(maxCol, maxRow)}`;

    model.addChart(sheet.id, {
      type: 'bar',
      title: ctx.i18n.t('chart.newTitle'),
      range: rangeStr,
      col: maxCol + 2,
      row: minRow,
    });
    renderGrid();
  }

  function exportCsvFile() {
    const sheet = model.getActiveSheet();
    const csv = model.exportCSV(sheet.id);
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${sheet.name}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return {
    async canClose() {
      commitEdits();
      return content() === savedContent || dialog.confirm(ctx.i18n.t('dialog.confirmUnsaved'));
    },
    saveState: () => ({
      doc: JSON.stringify(model.toJSON()),
      path: currentFilePath,
      dirty: content() !== savedContent,
      fileMark: file.mark(),
    }),
    unmount() {
      root.remove();
    },
    onSuspend() {},
    onResume() {},
    onIntent(intent) {
      if (intent?.action === 'open' && intent?.data) {
        // Open file passed via intent
        try {
          if (typeof intent.data === 'string') {
            model.loadJSON(JSON.parse(intent.data));
            renderTabs();
            renderGrid();
          }
        } catch (e) {
          console.warn('Failed to parse intent file:', e);
        }
      }
    },
  };
}
