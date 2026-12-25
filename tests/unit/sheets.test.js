import { describe, it, expect } from 'vitest';
import {
  colToLetters,
  lettersToCol,
  parseCellAddress,
  formatCellAddress,
  parseRangeAddress,
  shiftFormula,
  evaluateFormula,
  DependencyGraph,
  ERRORS,
} from '../../src/apps/sheets/engine.js';
import { SpreadsheetModel } from '../../src/apps/sheets/model.js';

describe('Nexus Sheets Formula Engine', () => {
  describe('Coordinate conversions', () => {
    it('converts column index to letters and back', () => {
      expect(colToLetters(0)).toBe('A');
      expect(colToLetters(25)).toBe('Z');
      expect(colToLetters(26)).toBe('AA');
      expect(colToLetters(27)).toBe('AB');
      expect(colToLetters(701)).toBe('ZZ');
      expect(colToLetters(702)).toBe('AAA');

      expect(lettersToCol('A')).toBe(0);
      expect(lettersToCol('Z')).toBe(25);
      expect(lettersToCol('AA')).toBe(26);
      expect(lettersToCol('AB')).toBe(27);
      expect(lettersToCol('ZZ')).toBe(701);
      expect(lettersToCol('AAA')).toBe(702);
    });

    it('parses and formats cell addresses', () => {
      expect(parseCellAddress('A1')).toEqual({
        sheet: undefined,
        col: 0,
        row: 0,
        colFixed: false,
        rowFixed: false,
      });

      expect(parseCellAddress('$B$4')).toEqual({
        sheet: undefined,
        col: 1,
        row: 3,
        colFixed: true,
        rowFixed: true,
      });

      expect(parseCellAddress('Sheet2!$C5')).toEqual({
        sheet: 'Sheet2',
        col: 2,
        row: 4,
        colFixed: true,
        rowFixed: false,
      });

      expect(parseCellAddress("'Sales 2026'!D$10")).toEqual({
        sheet: 'Sales 2026',
        col: 3,
        row: 9,
        colFixed: false,
        rowFixed: true,
      });

      expect(formatCellAddress(0, 0)).toBe('A1');
      expect(formatCellAddress(1, 3, true, true)).toBe('$B$4');
      expect(formatCellAddress(2, 4, true, false, 'Sheet2')).toBe('Sheet2!$C5');
      expect(formatCellAddress(3, 9, false, true, 'Sales 2026')).toBe("'Sales 2026'!D$10");
    });

    it('parses range addresses', () => {
      expect(parseRangeAddress('A1:B5')).toEqual({
        sheet: undefined,
        startCol: 0,
        startRow: 0,
        endCol: 1,
        endRow: 4,
      });

      expect(parseRangeAddress('Sheet1!B2:D10')).toEqual({
        sheet: 'Sheet1',
        startCol: 1,
        startRow: 1,
        endCol: 3,
        endRow: 9,
      });
    });
  });

  describe('Relative formula shifting', () => {
    it('shifts relative cell references and preserves fixed ones', () => {
      expect(shiftFormula('=A1 + B1', 0, 1)).toBe('=A2 + B2');
      expect(shiftFormula('=A1 + B1', 1, 0)).toBe('=B1 + C1');
      expect(shiftFormula('=$A$1 + B1', 1, 1)).toBe('=$A$1 + C2');
      expect(shiftFormula('=SUM(A$1:A$10)', 2, 5)).toBe('=SUM(C$1:C$10)');
    });
  });

  describe('Formula Evaluation', () => {
    const mockData = {
      Sheet1: {
        '0:0': 10, // A1
        '1:0': 20, // B1
        '2:0': 30, // C1
        '0:1': 5, // A2
        '1:1': 15, // B2
        '2:1': 25, // C2
        '0:2': 'apple', // A3
        '1:2': 'banana', // B3
        '2:2': 'apple', // C3
      },
    };

    const ctx = {
      getCellValue: (sheet, col, row) => {
        const s = sheet || 'Sheet1';
        return mockData[s]?.[`${col}:${row}`] ?? '';
      },
      getRangeValues: (sheet, startCol, startRow, endCol, endRow) => {
        const s = sheet || 'Sheet1';
        const rows = [];
        for (let r = startRow; r <= endRow; r++) {
          const row = [];
          for (let c = startCol; c <= endCol; c++) {
            row.push(mockData[s]?.[`${c}:${r}`] ?? '');
          }
          rows.push(row);
        }
        return rows;
      },
    };

    it('evaluates basic math and operators', () => {
      expect(evaluateFormula('=1 + 2 * 3', ctx)).toBe(7);
      expect(evaluateFormula('=(1 + 2) * 3', ctx)).toBe(9);
      expect(evaluateFormula('=2 ^ 3', ctx)).toBe(8);
      expect(evaluateFormula('=10 / 2', ctx)).toBe(5);
      expect(evaluateFormula('=10 / 0', ctx)).toBe(ERRORS.DIV0);
      expect(evaluateFormula('="Hello " & "World"', ctx)).toBe('Hello World');
    });

    it('evaluates cell references', () => {
      expect(evaluateFormula('=A1 + B1', ctx)).toBe(30);
      expect(evaluateFormula('=A1 * A2', ctx)).toBe(50);
      expect(evaluateFormula('=A1 > A2', ctx)).toBe(true);
      expect(evaluateFormula('=A1 = B1', ctx)).toBe(false);
    });

    it('evaluates Math functions: SUM, AVERAGE, MIN, MAX, ROUND, ABS, SQRT, POWER, MOD, STDEV, MEDIAN', () => {
      expect(evaluateFormula('=SUM(A1:C1)', ctx)).toBe(60);
      expect(evaluateFormula('=AVERAGE(A1:C1)', ctx)).toBe(20);
      expect(evaluateFormula('=MIN(A1:C2)', ctx)).toBe(5);
      expect(evaluateFormula('=MAX(A1:C2)', ctx)).toBe(30);
      expect(evaluateFormula('=ROUND(3.14159, 2)', ctx)).toBe(3.14);
      expect(evaluateFormula('=ABS(-42)', ctx)).toBe(42);
      expect(evaluateFormula('=SQRT(144)', ctx)).toBe(12);
      expect(evaluateFormula('=POWER(2, 8)', ctx)).toBe(256);
      expect(evaluateFormula('=MOD(10, 3)', ctx)).toBe(1);
      expect(evaluateFormula('=MEDIAN(1, 5, 2, 8, 7)', ctx)).toBe(5);
      expect(evaluateFormula('=ROUND(STDEV(2, 4, 4, 4, 5, 5, 7, 9), 2)', ctx)).toBe(2.14);
    });

    it('evaluates Counting & Conditionals: COUNT, COUNTA, COUNTIF, SUMIF, AVERAGEIF, IF, IFS, AND, OR, NOT', () => {
      expect(evaluateFormula('=COUNT(A1:C2)', ctx)).toBe(6);
      expect(evaluateFormula('=COUNTA(A1:C3)', ctx)).toBe(9);
      expect(evaluateFormula('=COUNTIF(A3:C3, "apple")', ctx)).toBe(2);
      expect(evaluateFormula('=COUNTIF(A1:C2, ">15")', ctx)).toBe(3);
      const flags = { ...ctx, getRangeValues: () => [[true, false, true]] };
      expect(evaluateFormula('=COUNTIF(A1:C1, "TRUE")', flags)).toBe(2);
      expect(evaluateFormula('=COUNTIF(A1:C1, TRUE)', flags)).toBe(2);
      expect(evaluateFormula('=COUNTIF(A1:C1, "<>TRUE")', flags)).toBe(1);
      expect(evaluateFormula('=COUNTIF(A1:C1, "*")', flags)).toBe(0);
      expect(evaluateFormula('=SUMIF(A1:C1, ">10")', ctx)).toBe(50);
      expect(evaluateFormula('=AVERAGEIF(A1:C1, ">10")', ctx)).toBe(25);

      expect(evaluateFormula('=IF(A1 > 5, "Big", "Small")', ctx)).toBe('Big');
      expect(evaluateFormula('=IF(A2 > 10, "Big", "Small")', ctx)).toBe('Small');
      expect(evaluateFormula('=IFS(A1 < 5, "Low", A1 = 10, "Exact", A1 > 10, "High")', ctx)).toBe('Exact');

      expect(evaluateFormula('=AND(A1 > 0, B1 > 0)', ctx)).toBe(true);
      expect(evaluateFormula('=AND(A1 > 0, B1 < 0)', ctx)).toBe(false);
      expect(evaluateFormula('=OR(A1 < 0, B1 > 0)', ctx)).toBe(true);
      expect(evaluateFormula('=NOT(A1 = B1)', ctx)).toBe(true);
    });

    it('evaluates Text functions: CONCAT, LEFT, RIGHT, MID, LEN, UPPER, LOWER, TRIM', () => {
      expect(evaluateFormula('=CONCAT("Foo", "Bar", "Baz")', ctx)).toBe('FooBarBaz');
      expect(evaluateFormula('=LEFT("Nexus", 3)', ctx)).toBe('Nex');
      expect(evaluateFormula('=RIGHT("Nexus", 2)', ctx)).toBe('us');
      expect(evaluateFormula('=MID("Nexus OS", 7, 2)', ctx)).toBe('OS');
      expect(evaluateFormula('=LEN("Arcade")', ctx)).toBe(6);
      expect(evaluateFormula('=UPPER("nexus")', ctx)).toBe('NEXUS');
      expect(evaluateFormula('=LOWER("NEXUS")', ctx)).toBe('nexus');
      expect(evaluateFormula('=TRIM("   spacious   ")', ctx)).toBe('spacious');
    });

    it('evaluates Date functions: DATE, YEAR, MONTH, DAY, TODAY', () => {
      expect(evaluateFormula('=DATE(2026, 11, 10)', ctx)).toBe('2026-11-10');
      expect(evaluateFormula('=YEAR("2026-11-10")', ctx)).toBe(2026);
      expect(evaluateFormula('=MONTH("2026-11-10")', ctx)).toBe(11);
      expect(evaluateFormula('=DAY("2026-11-10")', ctx)).toBe(10);
      expect(typeof evaluateFormula('=TODAY()', ctx)).toBe('string');
    });

    it('evaluates Lookup functions: VLOOKUP, XLOOKUP, INDEX, MATCH', () => {
      // Table:
      // Row 0: 10, 20, 30
      // Row 1: 5, 15, 25
      expect(evaluateFormula('=VLOOKUP(10, A1:C2, 2, true)', ctx)).toBe(20);
      expect(evaluateFormula('=VLOOKUP(5, A1:C2, 3, true)', ctx)).toBe(25);
      expect(evaluateFormula('=VLOOKUP(999, A1:C2, 2, true)', ctx)).toBe(ERRORS.NA);

      expect(evaluateFormula('=XLOOKUP(10, A1:C1, A2:C2)', ctx)).toBe(5);
      expect(evaluateFormula('=XLOOKUP(30, A1:C1, A2:C2)', ctx)).toBe(25);
      expect(evaluateFormula('=XLOOKUP(999, A1:C1, A2:C2, "Not Found")', ctx)).toBe('Not Found');

      expect(evaluateFormula('=INDEX(A1:C2, 1, 2)', ctx)).toBe(20);
      expect(evaluateFormula('=INDEX(A1:C2, 2, 3)', ctx)).toBe(25);

      expect(evaluateFormula('=MATCH(20, A1:C1, 0)', ctx)).toBe(2);
      expect(evaluateFormula('=MATCH(30, A1:C1, 0)', ctx)).toBe(3);
    });
  });

  describe('Dependency Graph & Cycle Detection', () => {
    it('detects cycles and topological order', () => {
      const graph = new DependencyGraph();

      // A1 -> B1 -> C1
      graph.setDependencies('Sheet1:0:0', ['Sheet1:1:0']);
      graph.setDependencies('Sheet1:1:0', ['Sheet1:2:0']);

      const circular = () => {
        const cells = new Set();
        graph.getEvaluationOrder(['Sheet1:0:0', 'Sheet1:2:0'], cells);
        return cells.size;
      };
      expect(circular()).toBe(0);

      // Now create cycle: C1 -> A1
      graph.setDependencies('Sheet1:2:0', ['Sheet1:0:0']);
      expect(circular()).toBe(3);

      // Resolve cycle
      graph.setDependencies('Sheet1:2:0', []);
      expect(circular()).toBe(0);

      // Evaluation order when C1 changes
      const order = graph.getEvaluationOrder(['Sheet1:2:0']);
      expect(order).toEqual(['Sheet1:1:0', 'Sheet1:0:0']);
    });
  });

  describe('SpreadsheetModel Document Operations', () => {
    it('manages cells, formats, and recomputes dependencies', () => {
      const model = new SpreadsheetModel();
      const sheet = model.getActiveSheet();

      model.setCell(sheet.id, 0, 0, '100'); // A1
      model.setCell(sheet.id, 0, 1, '200'); // A2
      model.setCell(sheet.id, 0, 2, '=SUM(A1:A2)', undefined, 'currency'); // A3

      expect(model.getCell(sheet.id, 0, 2).value).toBe(300);
      expect(model.getDisplayValue(sheet.id, 0, 2)).toContain('300');

      // Update A1 -> A3 should automatically recompute
      model.setCell(sheet.id, 0, 0, '500');
      expect(model.getCell(sheet.id, 0, 2).value).toBe(700);
    });

    it('supports undo and redo', () => {
      const model = new SpreadsheetModel();
      const sheet = model.getActiveSheet();

      model.setCell(sheet.id, 0, 0, 'Alpha');
      expect(model.getCell(sheet.id, 0, 0).raw).toBe('Alpha');

      model.setCell(sheet.id, 0, 0, 'Beta');
      expect(model.getCell(sheet.id, 0, 0).raw).toBe('Beta');

      expect(model.undo()).toBe(true);
      expect(model.getCell(sheet.id, 0, 0).raw).toBe('Alpha');

      expect(model.redo()).toBe(true);
      expect(model.getCell(sheet.id, 0, 0).raw).toBe('Beta');
    });

    it('sorts a range by column', () => {
      const model = new SpreadsheetModel();
      const sheet = model.getActiveSheet();

      model.setCell(sheet.id, 0, 0, 'Banana');
      model.setCell(sheet.id, 1, 0, '3');
      model.setCell(sheet.id, 0, 1, 'Apple');
      model.setCell(sheet.id, 1, 1, '10');
      model.setCell(sheet.id, 0, 2, 'Cherry');
      model.setCell(sheet.id, 1, 2, '1');

      // Sort rows 0..2 by column 0 (name) ascending
      model.sortRange(sheet.id, 0, 0, 1, 2, 0, true);
      expect(model.getCell(sheet.id, 0, 0).raw).toBe('Apple');
      expect(model.getCell(sheet.id, 0, 1).raw).toBe('Banana');
      expect(model.getCell(sheet.id, 0, 2).raw).toBe('Cherry');

      // Sort rows 0..2 by column 1 (number) ascending
      model.sortRange(sheet.id, 0, 0, 1, 2, 1, true);
      expect(model.getCell(sheet.id, 0, 0).raw).toBe('Cherry');
      expect(model.getCell(sheet.id, 1, 0).raw).toBe('1');
      expect(model.getCell(sheet.id, 0, 1).raw).toBe('Banana');
      expect(model.getCell(sheet.id, 1, 1).raw).toBe('3');
      expect(model.getCell(sheet.id, 0, 2).raw).toBe('Apple');
      expect(model.getCell(sheet.id, 1, 2).raw).toBe('10');
    });

    it('exports and imports TSV and CSV', () => {
      const model = new SpreadsheetModel();
      const sheet = model.getActiveSheet();

      model.setCell(sheet.id, 0, 0, 'Item');
      model.setCell(sheet.id, 1, 0, 'Qty');
      model.setCell(sheet.id, 0, 1, 'Pen');
      model.setCell(sheet.id, 1, 1, '5');

      const tsv = model.exportTSV(sheet.id, 0, 0, 1, 1);
      expect(tsv).toBe('Item\tQty\nPen\t5');

      const csv = model.exportCSV(sheet.id);
      expect(csv).toBe('Item,Qty\nPen,5');

      // Import TSV into new sheet
      const s2 = model.addSheet('Imported');
      model.importTSV(s2.id, 0, 0, 'City\tPop\nBerlin\t3700000');
      expect(model.getCell(s2.id, 0, 0).raw).toBe('City');
      expect(model.getCell(s2.id, 1, 1).raw).toBe('3700000');
    });

    it('manages charts in sheets', () => {
      const model = new SpreadsheetModel();
      const sheet = model.getActiveSheet();

      model.addChart(sheet.id, {
        type: 'bar',
        title: 'Quarterly Sales',
        range: 'A1:B4',
        col: 5,
        row: 1,
      });

      expect(sheet.charts.length).toBe(1);
      expect(sheet.charts[0].title).toBe('Quarterly Sales');

      model.removeChart(sheet.id, sheet.charts[0].id);
      expect(sheet.charts.length).toBe(0);
    });
  });
});
describe('formulas and cells as people type them', () => {
  /** A sheet with these cells. @param {Record<string, string>} cells */
  const sheet = (cells) => {
    const model = new SpreadsheetModel();
    for (const [name, raw] of Object.entries(cells)) {
      const { col, row } = /** @type {any} */ (parseCellAddress(name));
      model.setCell('sheet1', col, row, raw);
    }
    const value = (/** @type {string} */ name) => {
      const { col, row } = /** @type {any} */ (parseCellAddress(name));
      return model.getCell('sheet1', col, row)?.value;
    };
    return { model, value };
  };

  it('reads `;` between arguments, and does not hang on a sign it does not know', () => {
    const { value } = sheet({
      A1: '2',
      B1: '3',
      C1: '=SUM(A1;B1)',
      C2: '=A1#ä',
      C3: '=#REF!+1',
      C4: '=5)',
      C5: '=50%+1',
    });
    expect(['C1', 'C2', 'C3', 'C4', 'C5'].map(value)).toEqual([5, ERRORS.VALUE, ERRORS.REF, ERRORS.VALUE, 1.5]);
  });

  it('compares and finds numbers that were typed into cells', () => {
    const { value } = sheet({
      A1: '10',
      A2: '9',
      A3: '0',
      B1: 'ten',
      B2: 'nine',
      C1: '=A1>A2',
      C2: '=IF(A3,"yes","no")',
      C3: '=VLOOKUP(9,A1:B2,2,FALSE)',
      C4: '=COUNTIF(A1:A3,9)',
      C5: '=MATCH(9,A1:A3,0)',
      C6: '=SUMIF(A1:A3,10)',
      C7: '=AND(A1,A3)',
      C8: '=NOT(A3)',
    });
    expect(['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8'].map(value)).toEqual([
      true, 'no', 'nine', 1, 2, 10, false, true,
    ]); // prettier-ignore
  });

  it('keeps the rows together when a range has empty cells', () => {
    const { value } = sheet({
      A1: 'a',
      A3: 'b',
      B1: '1',
      B2: '2',
      B3: '3',
      C1: '=SUMIF(A1:A3,"b",B1:B3)',
      C2: '=XLOOKUP("b",A1:A3,B1:B3)',
      C3: '=MATCH("b",A1:A3,0)',
      C4: '=AVERAGEIF(A1:A3,"b",B1:B3)',
    });
    expect(['C1', 'C2', 'C3', 'C4'].map(value)).toEqual([3, '3', 3, 3]);
  });

  it('computes again after a cell is emptied, after a CSV import and across sheets', () => {
    const { model, value } = sheet({ A1: '5', B1: '=A1*2' });
    model.setCell('sheet1', 0, 0, '');
    expect(value('B1')).toBe(0);
    model.importCSV('sheet1', '=B1+1,=C1+1,5');
    expect(value('A1')).toBe(7);
    model.addSheet('Two');
    model.setCell('Two', 0, 0, '=sheet1!C1');
    model.setCell('sheet1', 2, 0, '6');
    expect(model.getCell('Two', 0, 0).value).toBe('6');
  });
});

describe('CSV files and sorting', () => {
  const cells = (/** @type {SpreadsheetModel} */ model) =>
    Object.fromEntries(Object.entries(model.getActiveSheet().cells).map(([key, cell]) => [key, cell.raw]));

  it('reads a German CSV: `;`, decimal commas and the mark at the start of the file', () => {
    const model = new SpreadsheetModel();
    model.importCSV(
      'sheet1',
      '\uFEFFName;Betrag;Notiz\r\nMüller;1.234,56;"a;b, c"\r\nJörg;-99,5;"1\n2"\r\nIP;10.0.0.1;01234\r\n',
    );
    expect(cells(model)).toEqual({
      '0:0': 'Name', '1:0': 'Betrag', '2:0': 'Notiz',
      '0:1': 'Müller', '1:1': '1234.56', '2:1': 'a;b, c',
      '0:2': 'Jörg', '1:2': '-99.5', '2:2': '1\n2',
      '0:3': 'IP', '1:3': '10.0.0.1', '2:3': '01234',
    }); // prettier-ignore
    model.importCSV('sheet1', 'Name,Amount\nA,"1,234.56"\n"Doe, J",2.5');
    expect(cells(model)).toEqual({
      '0:0': 'Name', '1:0': 'Amount', '0:1': 'A', '1:1': '1234.56', '0:2': 'Doe, J', '1:2': '2.5',
    }); // prettier-ignore
  });

  it('shows all rows and columns of a large file', () => {
    const model = new SpreadsheetModel();
    model.importCSV('sheet1', `${'x,'.repeat(59)}x\n`.repeat(1500));
    expect(model.getActiveSheet()).toMatchObject({ rowCount: 1500, colCount: 60 });
  });

  it('exports the full numbers, so that they are the same when they come back', () => {
    const model = new SpreadsheetModel();
    ['0.123456789', '1234.5', '=1/3'].forEach((raw, row) =>
      model.setCell('sheet1', 0, row, raw, undefined, row === 1 ? 'currency' : undefined),
    );
    const csv = model.exportCSV('sheet1');
    expect(csv).toBe(`0.123456789\n1234.5\n${1 / 3}`);
    const tsv = model.exportTSV('sheet1', 0, 0, 0, 2);
    model.importTSV('sheet1', 1, 0, tsv);
    expect([0, 1, 2].map((row) => Number(model.getCell('sheet1', 1, row).raw))).toEqual([0.123456789, 1234.5, 1 / 3]);
  });

  it('copies a text with a tab or line break as one cell', () => {
    const model = new SpreadsheetModel();
    model.setCell('sheet1', 0, 0, 'one\n"two"\tthree');
    model.setCell('sheet1', 1, 0, '5" screen');
    model.importTSV('sheet1', 0, 3, model.exportTSV('sheet1', 0, 0, 1, 0));
    expect([0, 1].map((col) => model.getCell('sheet1', col, 3).raw)).toEqual(['one\n"two"\tthree', '5" screen']);
  });

  it('sorts empty cells to the end and lets formulas use their own row', () => {
    const model = new SpreadsheetModel();
    expect(shiftFormula('=IF(A1>5,"Q1",$B1)', 0, 1)).toBe('=IF(A2>5,"Q1",$B2)');
    model.importCSV('sheet1', '3,=A1*2\n,\n1,=A3*2\nx,\n2,=A5*2');
    model.sortRange('sheet1', 0, 0, 1, 4, 0, true);
    const { cells: sorted } = model.getActiveSheet();
    expect([0, 1, 2, 3, 4].map((row) => sorted[`0:${row}`]?.raw)).toEqual(['1', '2', '3', 'x', undefined]);
    expect([0, 1, 2].map((row) => sorted[`1:${row}`])).toMatchObject([
      { raw: '=A1*2', value: 2 },
      { raw: '=A2*2', value: 4 },
      { raw: '=A3*2', value: 6 },
    ]);
  });
});

it('undo takes back a change of many cells in one step, and a cell without a change is no step', () => {
  const model = new SpreadsheetModel();
  model.setCell('sheet1', 0, 0, 'a');
  model.setCell('sheet1', 0, 0, 'a');
  model.setCell('sheet1', 5, 5, '');
  model.batch(() => [0, 1, 2].forEach((row) => model.setCell('sheet1', 0, row, 'b')));
  model.undo();
  expect(model.getActiveSheet().cells).toMatchObject({ '0:0': { raw: 'a' } });
  model.undo();
  expect(model.getActiveSheet().cells).toEqual({});
});

describe('formulas that were wrong or stopped the app', () => {
  it('calculates a formula of plain cells only once when a workbook opens', () => {
    const model = new SpreadsheetModel();
    model.setCell(model.activeSheetId, 1, 0, '2');
    model.setCell(model.activeSheetId, 1, 1, '3');
    model.setCell(model.activeSheetId, 0, 0, '=B1+B2');
    const calculated = [];
    const evaluateCell = model.evaluateCell;
    model.evaluateCell = function (sheet, key, ...rest) {
      calculated.push(key);
      return evaluateCell.call(this, sheet, key, ...rest);
    };
    model.loadJSON(JSON.parse(JSON.stringify(model.toJSON())));
    expect(calculated.sort()).toEqual(['0:0', '1:0', '1:1']);
    expect(model.getActiveSheet().cells['0:0'].value).toBe(5);
  });

  /** @param {Record<string, string>} raws  "col:row" → content */
  const values = (raws, then = {}) => {
    const model = new SpreadsheetModel();
    for (const [key, raw] of [...Object.entries(raws), ...Object.entries(then)])
      model.setCell('sheet1', ...key.split(':').map(Number), raw);
    return Object.fromEntries(Object.entries(model.getActiveSheet().cells).map(([key, cell]) => [key, cell.value]));
  };
  const result = (/** @type {string} */ formula) => values({ '9:9': formula })['9:9'];

  it.each([
    ['="a"&"-"&"b"', 'a-b'],
    ['="+"&"%"&"&"&"="', '+%&='],
    ['=1e5+1.5E-1', 100000.15],
    ['=1.2.3', '#VALUE!'],
    ['=SUM(A1:B)', '#VALUE!'],
    ['=ROUND(-2.5,0)', -3],
    ['=ROUND(1.005,2)', 1.01],
    ['=ROUND(1250,-2)', 1300],
    ['=ROUND(-0.2)', 0],
    ['=MONTH("01.02.2026")', 2],
    ['=DAY("31.12.2026")', 31],
    ['=YEAR("1.2.2026")', 2026],
  ])('%s', (formula, value) => expect(result(formula)).toBe(value));

  it('does not move the number 1e5 when it fills down', () => {
    expect(shiftFormula('=1e5+A1', 0, 1)).toBe('=1e5+A2');
  });

  it('opens a workbook file with two sheets of one name', () => {
    const sheet = (id, cells) => ({ id, name: 'Sheet2', rowCount: 9, colCount: 9, cells });
    const sheets = [
      sheet('a', { '0:0': { raw: '=B1' }, '2:0': { raw: '5' } }),
      sheet('b', { '1:0': { raw: '=A1' }, '3:0': { raw: '=C1+1' } }),
    ];
    const model = new SpreadsheetModel({ sheets });
    expect(model.sheets.map(({ cells }) => Object.values(cells).map((c) => c.raw))).toEqual([
      ['=B1', '5'],
      ['=A1', '=C1+1'],
    ]);
    expect(model.sheets[1].cells['3:0'].value).toBe(6);
  });

  it('marks every cell of a circle at once, and heals all when it is broken', () => {
    const circle = { '0:0': '=B1', '1:0': '=C1', '2:0': '=A1', '3:0': '=A1+1' };
    expect(Object.values(values(circle))).toEqual(Array(4).fill('#REF!'));
    expect(values(circle, { '1:0': '5' })).toEqual({ '0:0': '5', '1:0': '5', '2:0': '5', '3:0': 6 });
  });

  it('a total shows the error of a cell instead of leaving it out', () => {
    expect(values({ '0:0': '1', '0:1': '=1/0', '0:2': '=SUM(A1:A2)' })['0:2']).toBe('#DIV/0!');
  });

  it.each([
    ['=COUNTIF(A1:A7,"a*")', 2],
    ['=COUNTIF(A1:A7,"?pple")', 1],
    ['=COUNTIF(A1:A7,"<>a*")', 5],
    ['=COUNTIF(A1:A7,"*")', 5], // texts only
    ['=COUNTIF(A1:A7,"5~*")', 1],
    ['=COUNTIF(A1:A7,"(b).c")', 1],
    ['=SUMIF(A1:A7,"=A*",B1:B7)', 3],
    ['=AVERAGEIF(A1:A7,"a*",B1:B7)', 1.5],
    ['=COUNTIF(A1:A7,">5")', 1], // no text is more than 5
    ['=COUNTIF(A1:A7,"#1")', 1], // a text with # is no error
    ['=A7&"!"', '#1!'],
  ])('criteria: %s', (formula, expected) => {
    const texts = ['Apple', 'avocado', '5*', '(b).c', '12', '3', '#1'];
    const cells = Object.fromEntries(texts.flatMap((v, r) => [[`0:${r}`, v], [`1:${r}`, String(r + 1)]])); // prettier-ignore
    expect(values({ ...cells, '9:9': formula })['9:9']).toBe(expected);
  });

  it('SUMIF and AVERAGEIF show the error of a cell they need', () => {
    const cells = { '0:0': 'a', '1:0': '=1/0', '0:1': 'b', '1:1': '2' };
    const sum = (name, key) => values({ ...cells, '9:9': `=${name}(A1:A2,"${key}",B1:B2)` })['9:9'];
    expect([sum('SUMIF', 'a'), sum('SUMIF', 'b'), sum('AVERAGEIF', 'a')]).toEqual(['#DIV/0!', 2, '#DIV/0!']);
  });

  describe('sheets that a formula names', () => {
    const raws = [
      '=Sheet2!A1+sheet2!A2',
      "=SUM('Sheet2'!A1:A2)",
      '="Sheet2!A1"&Sheet2!$A$1',
      '=COUNTIF(Sheet2!A1:A2,1)',
    ];
    const workbook = () => {
      const model = new SpreadsheetModel();
      const { id } = model.addSheet('Sheet2');
      model.setCell(id, 0, 0, '1');
      model.setCell(id, 0, 1, '2');
      raws.forEach((raw, r) => model.setCell('sheet1', 0, r, raw));
      const column = (key) => raws.map((_, r) => model.getCell('sheet1', 0, r)[key]);
      return { model, id, column };
    };

    it('renaming a sheet renames it in the formulas', () => {
      const { model, id, column } = workbook();
      expect(model.renameSheet(id, 'My data')).toBe(true);
      expect(column('raw')).toEqual([
        "='My data'!A1+'My data'!A2",
        "=SUM('My data'!A1:A2)",
        '="Sheet2!A1"&\'My data\'!$A$1',
        "=COUNTIF('My data'!A1:A2,1)",
      ]);
      expect(column('value')).toEqual([3, 3, 'Sheet2!A11', 1]);
      model.setCell(id, 0, 0, '5');
      expect(column('value')[1]).toBe(7);
      model.undo();
      model.undo();
      expect(column('raw')).toEqual(raws);
    });

    it('does not take a name that is taken or that a formula cannot hold', () => {
      const { model, id } = workbook();
      const taken = model.sheets[0].name;
      expect([taken, "it's", 'a:b', 'a!b', ' '].map((name) => model.renameSheet(id, name))).toEqual(
        Array(5).fill(false),
      );
      expect(model.renameSheet(id, 'SHEET2')).toBe(true);
    });

    it('deleting a sheet gives #REF!, never a wrong number', () => {
      const { model, id, column } = workbook();
      model.deleteSheet(id);
      expect(column('value')).toEqual(Array(4).fill('#REF!'));
    });
  });

  it('pastes formulas with moved references, after a cut with the same ones', () => {
    const model = new SpreadsheetModel();
    for (const [c, r, raw] of [[0, 0, '1'], [0, 1, '2'], [0, 2, '4'], [1, 0, '=A1*$A$2']]) model.setCell('sheet1', c, r, raw); // prettier-ignore
    model.setCell('sheet1', 1, 0, '=A1*$A$2', { bold: true }, 'currency');
    const copied = model.copyRange('sheet1', 1, 0, 1, 0);
    model.pasteRange('sheet1', 1, 2, copied);
    expect(model.getCell('sheet1', 1, 2)).toMatchObject({ raw: '=A3*$A$2', value: 8, format: 'currency' });
    model.undo();
    expect(model.getCell('sheet1', 1, 2)).toBeNull();
    model.pasteRange('sheet1', 1, 2, { ...copied, cut: true });
    expect(model.getCell('sheet1', 1, 2).raw).toBe('=A1*$A$2');
    model.setCell('sheet1', 2, 2, '=SUM(A1:A3)');
    model.pasteRange('sheet1', 2, 1, model.copyRange('sheet1', 2, 2, 2, 2));
    expect(model.getCell('sheet1', 2, 1).value).toBe('#REF!');
  });

  it('pastes one copied cell into every selected cell, in one undo step', () => {
    const model = new SpreadsheetModel();
    for (const [c, r, raw] of [[0, 0, '1'], [0, 1, '2'], [0, 2, '4'], [1, 0, '=A1*10']]) model.setCell('sheet1', c, r, raw); // prettier-ignore
    const raws = () => [1, 2].map((c) => [0, 1, 2].map((r) => model.getCell('sheet1', c, r)?.raw));
    const before = raws();
    const copied = model.copyRange('sheet1', 1, 0, 1, 0);
    model.pasteRange('sheet1', 1, 1, copied, 2, 2);
    expect(raws()).toEqual([['=A1*10', '=A2*10', '=A3*10'], [undefined, '=B2*10', '=B3*10']]); // prettier-ignore
    expect(model.getCell('sheet1', 2, 2).value).toBe(400);
    model.undo();
    expect(raws()).toEqual(before);

    model.importTSV('sheet1', 1, 1, '7\r\n', 2, 2); // copied in another app
    expect(raws()).toEqual([['=A1*10', '7', '7'], [undefined, '7', '7']]); // prettier-ignore
    model.undo();
    model.pasteRange('sheet1', 1, 1, { ...copied, cut: true }, 2, 2); // a cut cell moves, it does not multiply
    expect(raws()).toEqual([['=A1*10', '=A1*10', undefined], Array(3).fill(undefined)]);
  });

  it('computes a running balance over 10,000 rows', () => {
    const cells = Object.fromEntries(
      Array.from({ length: 10_000 }, (_, r) => [
        [`0:${r}`, { raw: '1' }],
        [`1:${r}`, { raw: r ? `=B${r}+A${r + 1}` : '=A1' }],
      ]).flat(),
    );
    const sheet = { ...new SpreadsheetModel().getActiveSheet(), rowCount: 10_000, cells };
    const model = new SpreadsheetModel({ sheets: [sheet] });
    expect(model.getCell('sheet1', 1, 9999).value).toBe(10_000);
    model.setCell('sheet1', 0, 0, '2');
    expect(model.getCell('sheet1', 1, 9999).value).toBe(10_001);
  });
});
