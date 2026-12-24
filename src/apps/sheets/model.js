// @ts-check
import { guardFormula, unguardFormula } from '../../ui/csv.js';
import { formatLocalDate } from '../../ui/dates.js';
import {
  evaluateFormula,
  extractDependencies,
  renameSheetInFormula,
  shiftFormula,
  DependencyGraph,
  ERRORS,
} from './engine.js';

/** The decimal sign of this browser: cells show their numbers with it. */
const DECIMAL = (1.5).toLocaleString().includes(',') ? ',' : '.';

/**
 * A number written with thousands separators or a decimal comma as a plain number (1.234,5 → 1234.5).
 * Any other text stays as it is, also one with four groups (an IP address).
 * @param {string} text
 * @param {string} decimal
 */
function plainNumber(text, decimal) {
  const number = text.trim();
  const [group, pattern] =
    decimal === ','
      ? ['.', /^[+-]?(\d+|\d{1,3}(\.\d{3}){1,2})(,\d+)?$/]
      : [',', /^[+-]?(\d+|\d{1,3}(,\d{3}){1,2})(\.\d+)?$/];
  return pattern.test(number) ? number.replaceAll(group, '').replace(decimal, '.') : text;
}

/** A typed or pasted text; a number may have the commas of this browser's language. @param {string} text */
export const readInput = (text) => (text.includes(',') ? plainNumber(text, DECIMAL) : text);

/**
 * Splits CSV or TSV text. Empty rows stay: the rows after them keep their place.
 * @param {string} text
 * @param {string} delimiter
 */
function splitRows(text, delimiter) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') field += text[i++];
      else quoted = false;
    } else if (c === '"' && !field) {
      quoted = true;
    } else if (c === delimiter) {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      rows.push([...row, field]);
      row = [];
      field = '';
    } else {
      field += c;
    }
  }
  if (field || row.length) rows.push([...row, field]);
  return rows;
}

/**
 * Pasted rows for a selection: one cell fills all of it, a larger block keeps its size.
 * @template T
 * @param {T[][]} rows
 * @param {number} width
 * @param {number} height
 */
const fillRows = (rows, width, height) =>
  rows.length === 1 && rows[0].length === 1 ? Array(height).fill(Array(width).fill(rows[0][0])) : rows;

/** Quotes a field that holds the delimiter, a quote or a line break. */
const quoteField = (/** @type {string} */ text, /** @type {string} */ delimiter) =>
  text.includes(delimiter) || /["\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;

/** The full number of a cell (a shown one is rounded), or the text it shows. @param {any} cell */
const plainValue = (cell) =>
  cell && cell.format !== 'date' && String(cell.value).trim() && !isNaN(Number(cell.value))
    ? String(cell.value)
    : formatValue(cell?.value, cell?.format);

/**
 * Cell formatting helper.
 * @param {any} val
 * @param {string} [format]
 * @returns {string}
 */
export function formatValue(val, format = 'general') {
  if (val === null || val === undefined || val === '') return '';
  if (typeof val === 'string' && val.startsWith('#')) return val;

  const num = Number(val);
  const isNum = !isNaN(num) && typeof val !== 'boolean';

  switch (format) {
    case 'number':
    case 'number-2':
      return isNum
        ? num.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
        : String(val);
    case 'number-0':
      return isNum ? Math.round(num).toLocaleString() : String(val);
    case 'currency':
      return isNum ? num.toLocaleString(undefined, { style: 'currency', currency: 'EUR' }) : String(val);
    case 'currency-usd':
      return isNum ? num.toLocaleString('en-US', { style: 'currency', currency: 'USD' }) : String(val);
    case 'percent':
      return isNum ? `${(num * 100).toFixed(1)}%` : String(val);
    case 'date':
      // A point in time (NOW(), a timestamp) shows its local day, like TODAY() and DAY().
      if (isNum || /^\d{4}-\d{2}-\d{2}T.*Z$/.test(val)) {
        const d = new Date(isNum ? num : val);
        if (!isNaN(d.getTime())) return formatLocalDate(d);
      }
      if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}/.test(val)) return val.slice(0, 10);
      return String(val);
    default:
      if (isNum && !Number.isInteger(num)) {
        return num.toLocaleString(undefined, { maximumFractionDigits: 4 });
      }
      return String(val);
  }
}

/**
 * Spreadsheet Document Model with multiple sheets, virtual layout,
 * incremental formula recalculation, undo/redo, and CSV/TSV handling.
 */
export class SpreadsheetModel {
  /**
   * @param {object} [data]
   */
  constructor(data = {}) {
    this.title = data.title || 'Untitled Spreadsheet';
    this.sheets = data.sheets || [
      {
        id: 'sheet1',
        name: 'Sheet1',
        rowCount: 1000,
        colCount: 52,
        colWidths: {},
        rowHeights: {},
        frozenRows: 0,
        frozenCols: 0,
        cells: {},
        charts: [],
      },
    ];
    this.activeSheetId = data.activeSheetId || this.sheets[0].id;
    this.graph = new DependencyGraph();

    /** @type {Array<string>} History stack (JSON snapshots) */
    this.undoStack = [];
    /** @type {Array<string>} Redo stack */
    this.redoStack = [];
    this.maxHistory = 100;
    this.batching = false;

    this.rebuildGraphAndCompute();
  }

  /**
   * Retrieves active sheet object.
   */
  getActiveSheet() {
    let s = this.sheets.find((sheet) => sheet.id === this.activeSheetId);
    if (!s) {
      s = this.sheets[0];
      this.activeSheetId = s.id;
    }
    return s;
  }

  /**
   * Gets a sheet by ID or Name.
   * @param {string} idOrName
   */
  getSheet(idOrName) {
    return this.sheets.find((s) => s.id === idOrName || s.name.toLowerCase() === idOrName.toLowerCase());
  }

  /**
   * Pushes current state to undo history.
   */
  pushHistory() {
    if (this.batching) return;
    const snapshot = JSON.stringify(this.toJSON());
    this.undoStack.push(snapshot);
    // Fewer steps for a very large document: 100 of its snapshots would fill the memory of the tab.
    while (this.undoStack.length > Math.min(this.maxHistory, Math.max(5, 1e8 / snapshot.length))) {
      this.undoStack.shift();
    }
    this.redoStack = [];
  }

  /** Makes all changes in `run` one undo step. @param {() => void} run */
  batch(run) {
    this.pushHistory();
    this.batching = true;
    try {
      run();
    } finally {
      this.batching = false;
    }
  }

  /**
   * Undoes the last action.
   */
  undo() {
    if (this.undoStack.length === 0) return false;
    this.redoStack.push(JSON.stringify(this.toJSON()));
    const snapshot = JSON.parse(this.undoStack.pop());
    this.loadJSON(snapshot);
    return true;
  }

  /**
   * Redoes the last undone action.
   */
  redo() {
    if (this.redoStack.length === 0) return false;
    this.undoStack.push(JSON.stringify(this.toJSON()));
    const snapshot = JSON.parse(this.redoStack.pop());
    this.loadJSON(snapshot);
    return true;
  }

  /**
   * Rebuilds all dependencies and computes every formula in the workbook.
   */
  rebuildGraphAndCompute() {
    this.graph = new DependencyGraph();

    // Register all dependencies
    for (const sheet of this.sheets) {
      for (const [key, cell] of Object.entries(sheet.cells)) {
        if (cell.raw && typeof cell.raw === 'string' && cell.raw.startsWith('=')) {
          const [colStr, rowStr] = key.split(':');
          const cellKey = `${sheet.name}:${colStr}:${rowStr}`;
          this.graph.setDependencies(cellKey, this.dependenciesOf(cell.raw, sheet));
        }
      }
    }

    // Evaluate all cells
    for (const sheet of this.sheets) {
      for (const key of Object.keys(sheet.cells)) {
        this.evaluateCell(sheet, key, false);
      }
    }
    // Formulas that use other formulas, now in the right order.
    this.evaluateDependents([...this.graph.dependents.keys()]);
  }

  /**
   * The cells a formula uses, as keys of the graph.
   * @param {string} raw
   * @param {any} sheet
   */
  dependenciesOf(raw, sheet) {
    return extractDependencies(raw, sheet.name).map(
      (d) => `${this.getSheet(d.sheet)?.name ?? d.sheet}:${d.col}:${d.row}`,
    );
  }

  /** Computes all formulas that use these cells. @param {string[]} cellKeys "sheet:col:row" */
  evaluateDependents(cellKeys) {
    const circular = new Set();
    for (const cellKey of [...this.graph.getEvaluationOrder(cellKeys, circular), ...circular]) {
      const [sheetName, col, row] = cellKey.split(':');
      const sheet = this.getSheet(sheetName);
      const key = `${col}:${row}`;
      if (!sheet?.cells[key]) continue; // a file can have two sheets with one name: the cell can be in the second
      if (circular.has(cellKey)) sheet.cells[key].value = ERRORS.REF;
      else this.evaluateCell(sheet, key, false);
    }
  }

  /**
   * Evaluates a single cell in a sheet.
   * @param {any} sheet
   * @param {string} key "col:row"
   * @param {boolean} [recomputeDependents=true]
   */
  evaluateCell(sheet, key, recomputeDependents = true) {
    const cell = sheet.cells[key];

    if (!cell) {
      // An emptied cell: only the formulas that use it change.
    } else if (!cell.raw || typeof cell.raw !== 'string' || !cell.raw.startsWith('=')) {
      cell.value = cell.raw;
    } else {
      const ctx = {
        getCellValue: (targetSheet, col, row) => {
          const s = this.getSheet(targetSheet || sheet.name);
          if (!s) return ERRORS.REF;
          const targetCell = s.cells[`${col}:${row}`];
          return targetCell ? targetCell.value : '';
        },
        getRangeValues: (targetSheet, startCol, startRow, endCol, endRow) => {
          const s = this.getSheet(targetSheet || sheet.name);
          if (!s) return ERRORS.REF;
          const rows = [];
          for (let r = startRow; r <= endRow; r++) {
            const row = [];
            for (let c = startCol; c <= endCol; c++) {
              const targetCell = s.cells[`${c}:${r}`];
              row.push(targetCell ? targetCell.value : '');
            }
            rows.push(row);
          }
          return rows;
        },
      };

      cell.value = evaluateFormula(cell.raw, ctx, sheet.name);
    }

    if (recomputeDependents) {
      const [colStr, rowStr] = key.split(':');
      this.evaluateDependents([`${sheet.name}:${colStr}:${rowStr}`]);
    }
  }

  /**
   * Sets the content and styling of a cell.
   * @param {string} sheetId
   * @param {number} col
   * @param {number} row
   * @param {string} raw
   * @param {object} [style]
   * @param {string} [format]
   */
  setCell(sheetId, col, row, raw, style = undefined, format = undefined) {
    const sheet = this.getSheet(sheetId);
    if (!sheet) return;

    const key = `${col}:${row}`;
    // Leaving an editor without a change is no undo step.
    if (!style && !format && (raw ?? '') === (sheet.cells[key]?.raw ?? '')) return;
    this.pushHistory();

    const cellKey = `${sheet.name}:${col}:${row}`;

    // If empty raw string and no style, delete cell
    if ((raw === '' || raw === null || raw === undefined) && !style && !format) {
      delete sheet.cells[key];
      this.graph.removeCell(cellKey);
      this.evaluateCell(sheet, key, true);
      return;
    }

    if (!sheet.cells[key]) {
      sheet.cells[key] = { raw: '', value: '' };
    }
    const cell = sheet.cells[key];
    cell.raw = raw;
    if (style !== undefined) cell.style = { ...(cell.style || {}), ...style };
    if (format !== undefined) cell.format = format;

    // Update dependency graph
    if (typeof raw === 'string' && raw.startsWith('=')) {
      this.graph.setDependencies(cellKey, this.dependenciesOf(raw, sheet));
    } else {
      this.graph.removeCell(cellKey);
    }

    this.evaluateCell(sheet, key, true);
  }

  /**
   * Gets a cell object.
   * @param {string} sheetId
   * @param {number} col
   * @param {number} row
   */
  getCell(sheetId, col, row) {
    const sheet = this.getSheet(sheetId);
    if (!sheet) return null;
    return sheet.cells[`${col}:${row}`] || null;
  }

  /**
   * Gets formatted display string for a cell.
   * @param {string} sheetId
   * @param {number} col
   * @param {number} row
   */
  getDisplayValue(sheetId, col, row) {
    const cell = this.getCell(sheetId, col, row);
    if (!cell) return '';
    return formatValue(cell.value, cell.format);
  }

  /**
   * Adds a new sheet.
   * @param {string} name
   */
  addSheet(name) {
    this.pushHistory();
    const id = 'sheet_' + Math.random().toString(36).slice(2, 8);
    const sheetName = name || `Sheet${this.sheets.length + 1}`;
    const newSheet = {
      id,
      name: sheetName,
      rowCount: 1000,
      colCount: 52,
      colWidths: {},
      rowHeights: {},
      frozenRows: 0,
      frozenCols: 0,
      cells: {},
      charts: [],
    };
    this.sheets.push(newSheet);
    this.activeSheetId = id;
    return newSheet;
  }

  /**
   * Deletes a sheet by ID.
   * @param {string} id
   */
  deleteSheet(id) {
    if (this.sheets.length <= 1) return false;
    this.pushHistory();
    this.sheets = this.sheets.filter((s) => s.id !== id);
    if (this.activeSheetId === id) {
      this.activeSheetId = this.sheets[0].id;
    }
    this.rebuildGraphAndCompute();
    return true;
  }

  /**
   * Renames a sheet, also in the formulas that name it.
   * @param {string} id
   * @param {string} newName
   * @returns {boolean} false for a name that is taken, or that a formula cannot hold
   */
  renameSheet(id, newName) {
    const sheet = this.getSheet(id);
    const name = newName.trim();
    if (!sheet || !name || /[':!]/.test(name) || ![undefined, sheet].includes(this.getSheet(name))) return false;
    this.pushHistory();
    for (const { cells } of this.sheets) {
      for (const cell of Object.values(cells)) {
        if (String(cell.raw).startsWith('=')) cell.raw = renameSheetInFormula(cell.raw, sheet.name, name);
      }
    }
    sheet.name = name;
    this.rebuildGraphAndCompute();
    return true;
  }

  /**
   * Sorts a 2D range by a specific column.
   * @param {string} sheetId
   * @param {number} startCol
   * @param {number} startRow
   * @param {number} endCol
   * @param {number} endRow
   * @param {number} sortCol
   * @param {boolean} [ascending=true]
   */
  sortRange(sheetId, startCol, startRow, endCol, endRow, sortCol, ascending = true) {
    const sheet = this.getSheet(sheetId);
    if (!sheet) return;

    this.pushHistory();

    // Collect rows
    const rowsData = [];
    for (let r = startRow; r <= endRow; r++) {
      const rowCells = [];
      for (let c = startCol; c <= endCol; c++) {
        const cell = sheet.cells[`${c}:${r}`];
        rowCells.push(cell ? { ...cell } : null);
      }
      const sortVal = sheet.cells[`${sortCol}:${r}`]?.value ?? '';
      rowsData.push({ rowCells, sortVal, row: r });
    }

    // Sort rows: numbers, then texts; empty cells always last.
    rowsData.sort((a, b) => {
      const vA = a.sortVal;
      const vB = b.sortVal;
      if (vA === '' || vB === '') return Number(vA === '') - Number(vB === '');
      const numA = Number(vA);
      const numB = Number(vB);
      let cmp;
      if (!isNaN(numA) && !isNaN(numB)) {
        cmp = numA - numB;
      } else {
        cmp = Number(isNaN(numA)) - Number(isNaN(numB)) || String(vA).localeCompare(String(vB));
      }
      return ascending ? cmp : -cmp;
    });

    // Write back rows
    for (let i = 0; i < rowsData.length; i++) {
      const targetRow = startRow + i;
      for (let c = 0; c < rowsData[i].rowCells.length; c++) {
        const targetCol = startCol + c;
        const key = `${targetCol}:${targetRow}`;
        const source = rowsData[i].rowCells[c];
        if (source) {
          sheet.cells[key] = { ...source, raw: shiftFormula(source.raw, 0, targetRow - rowsData[i].row) };
        } else {
          delete sheet.cells[key];
        }
      }
    }

    this.rebuildGraphAndCompute();
  }

  /**
   * Exports a range as TSV (Tab Separated Values) for clipboard copy.
   * @param {string} sheetId
   * @param {number} startCol
   * @param {number} startRow
   * @param {number} endCol
   * @param {number} endRow
   * @returns {string}
   */
  exportTSV(sheetId, startCol, startRow, endCol, endRow) {
    const sheet = this.getSheet(sheetId);
    if (!sheet) return '';
    const lines = [];

    for (let r = startRow; r <= endRow; r++) {
      const line = [];
      for (let c = startCol; c <= endCol; c++) {
        const text = plainValue(sheet.cells[`${c}:${r}`]);
        line.push(quoteField(isNaN(Number(text)) ? text : text.replace('.', DECIMAL), '\t'));
      }
      lines.push(line.join('\t'));
    }
    return lines.join('\n');
  }

  /**
   * Imports TSV string starting at targetCol, targetRow. One value fills the selection up to endCol, endRow.
   * @param {string} sheetId
   * @param {number} targetCol
   * @param {number} targetRow
   * @param {string} tsv
   * @param {number} [endCol]
   * @param {number} [endRow]
   */
  importTSV(sheetId, targetCol, targetRow, tsv, endCol = targetCol, endRow = targetRow) {
    const sheet = this.getSheet(sheetId);
    if (!sheet || !tsv) return;

    this.pushHistory();

    const pasted = splitRows(tsv.replace(/^\uFEFF/, ''), '\t');
    const rows = fillRows(pasted, endCol - targetCol + 1, endRow - targetRow + 1);
    for (let r = 0; r < rows.length; r++) {
      for (let c = 0; c < rows[r].length; c++) {
        const key = `${targetCol + c}:${targetRow + r}`;
        if (!sheet.cells[key]) sheet.cells[key] = { raw: '', value: '' };
        sheet.cells[key].raw = readInput(rows[r][c]);
      }
    }
    this.growTo(sheet, targetCol, targetRow, rows);

    this.rebuildGraphAndCompute();
  }

  /**
   * Copies a block of cells: the text for other apps, and the cells with their formulas for pasteRange.
   * @param {string} sheetId
   * @param {number} startCol
   * @param {number} startRow
   * @param {number} endCol
   * @param {number} endRow
   */
  copyRange(sheetId, startCol, startRow, endCol, endRow) {
    const { cells } = this.getSheet(sheetId);
    const rows = [];
    for (let r = startRow; r <= endRow; r++) {
      const row = [];
      for (let c = startCol; c <= endCol; c++) row.push(structuredClone(cells[`${c}:${r}`]));
      rows.push(row);
    }
    return { text: this.exportTSV(sheetId, startCol, startRow, endCol, endRow), col: startCol, row: startRow, rows };
  }

  /**
   * Pastes a block from copyRange. The references of its formulas move with it, but not after a cut.
   * One copied cell fills the selection up to endCol, endRow; a cut cell moves to one place.
   * @param {string} sheetId
   * @param {number} col
   * @param {number} row
   * @param {ReturnType<SpreadsheetModel['copyRange']> & { cut?: boolean }} copied
   * @param {number} [endCol]
   * @param {number} [endRow]
   */
  pasteRange(sheetId, col, row, copied, endCol = col, endRow = row) {
    const sheet = this.getSheet(sheetId);
    if (!sheet) return;
    this.pushHistory();
    const rows = copied.cut ? copied.rows : fillRows(copied.rows, endCol - col + 1, endRow - row + 1);
    const filled = rows !== copied.rows;
    rows.forEach((cells, r) =>
      cells.forEach((cell, c) => {
        const key = `${col + c}:${row + r}`;
        if (!cell) return delete sheet.cells[key];
        const [fromCol, fromRow] = filled ? [copied.col, copied.row] : [copied.col + c, copied.row + r];
        const raw = copied.cut ? cell.raw : shiftFormula(String(cell.raw), col + c - fromCol, row + r - fromRow);
        sheet.cells[key] = { ...structuredClone(cell), raw };
      }),
    );
    this.growTo(sheet, col, row, rows);
    this.rebuildGraphAndCompute();
  }

  /**
   * Makes the grid large enough for the rows that start at a cell.
   * @param {any} sheet
   * @param {number} col
   * @param {number} row
   * @param {string[][]} rows
   */
  growTo(sheet, col, row, rows) {
    sheet.rowCount = Math.max(sheet.rowCount, row + rows.length);
    sheet.colCount = rows.reduce((count, cells) => Math.max(count, col + cells.length), sheet.colCount);
  }

  /**
   * Exports entire sheet to CSV.
   * @param {string} sheetId
   * @returns {string}
   */
  exportCSV(sheetId) {
    const sheet = this.getSheet(sheetId);
    if (!sheet) return '';

    // Find bounding box
    let maxCol = 0;
    let maxRow = 0;
    for (const key of Object.keys(sheet.cells)) {
      const [c, r] = key.split(':').map(Number);
      if (c > maxCol) maxCol = c;
      if (r > maxRow) maxRow = r;
    }

    const rows = [];
    for (let r = 0; r <= maxRow; r++) {
      const row = [];
      for (let c = 0; c <= maxCol; c++) {
        row.push(quoteField(guardFormula(plainValue(sheet.cells[`${c}:${r}`])), ','));
      }
      rows.push(row.join(','));
    }
    return rows.join('\n');
  }

  /**
   * Imports CSV text into a sheet.
   * @param {string} sheetId
   * @param {string} csvText
   * @param {string} [separator] between the fields; without it the first line decides
   */
  importCSV(sheetId, csvText, separator) {
    const sheet = this.getSheet(sheetId);
    if (!sheet) return;

    this.pushHistory();
    sheet.cells = {};

    const text = csvText.replace(/^\uFEFF/, '');
    // Where the comma is the decimal sign, as in German, programs put `;` between the fields.
    const [head] = text.slice(0, 10_000).replace(/"[^"]*"/g, '').trim().split(/[\r\n]/); // prettier-ignore
    const count = (/** @type {string} */ sign) => head.split(sign).length;
    const delimiter = separator ?? [',', ';', '\t'].reduce((best, sign) => (count(sign) > count(best) ? sign : best));
    const rows = splitRows(text, delimiter);
    const decimal =
      delimiter !== ',' && rows.some((row) => row.some((f) => /^\s*[+-]?[\d.]*\d,\d+\s*$/.test(f))) ? ',' : '.';

    for (let r = 0; r < rows.length; r++) {
      for (let c = 0; c < rows[r].length; c++) {
        const raw = plainNumber(unguardFormula(rows[r][c]), decimal);
        if (raw !== '') {
          sheet.cells[`${c}:${r}`] = { raw, value: raw };
        }
      }
    }
    this.growTo(sheet, 0, 0, rows);

    this.rebuildGraphAndCompute();
  }

  /**
   * Adds an embedded chart to a sheet.
   * @param {string} sheetId
   * @param {{ type: 'bar'|'line'|'pie'|'scatter', title: string, range: string, col: number, row: number }} chart
   */
  addChart(sheetId, chart) {
    const sheet = this.getSheet(sheetId);
    if (!sheet) return;
    this.pushHistory();
    const id = 'chart_' + Math.random().toString(36).slice(2, 8);
    sheet.charts.push({
      id,
      type: chart.type || 'bar',
      title: chart.title || 'Chart',
      range: chart.range || 'A1:B5',
      col: chart.col ?? 4,
      row: chart.row ?? 1,
      width: 420,
      height: 260,
    });
  }

  /**
   * Removes an embedded chart.
   * @param {string} sheetId
   * @param {string} chartId
   */
  removeChart(sheetId, chartId) {
    const sheet = this.getSheet(sheetId);
    if (!sheet) return;
    this.pushHistory();
    sheet.charts = sheet.charts.filter((c) => c.id !== chartId);
  }

  /**
   * Serializes model to JSON.
   */
  toJSON() {
    return {
      title: this.title,
      activeSheetId: this.activeSheetId,
      sheets: this.sheets,
    };
  }

  /**
   * Loads state from a JSON object.
   * @param {any} data
   */
  loadJSON(data) {
    if (!data) return;
    this.title = data.title || 'Untitled Spreadsheet';
    if (!data.sheets?.length) throw new Error('A spreadsheet without sheets');
    this.sheets = data.sheets;
    this.activeSheetId = data.activeSheetId || this.sheets[0].id;
    this.rebuildGraphAndCompute();
  }
}
