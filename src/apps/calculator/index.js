// @ts-check
// Nexus Calculator: Standard, Scientific, Programmer (8/16/32/64-bit with clickable bits),
// Graphing canvas plot & root finder, Matrix & Equation solvers, and Statistics.
import { button, h, replace } from '../../ui/dom.js';
import { evaluate, formatResult } from '../../ui/calc.js';
import {
  computeStatistics,
  findRoot,
  formatProgrammerValues,
  performBitwiseOp,
  sampleGraphPoints,
  solveLinear2x2,
  solveQuadratic,
  toggleBit,
} from './model.js';
import './styles.css';

/**
 * Terminal command handler: `calc <expression>`.
 * @type {Record<string, (ctx: import('../../kernel/types').HeadlessContext, io: import('../../kernel/types').TerminalIo) => Promise<number>>}
 */
export const terminal = {
  async calc(ctx, io) {
    const expr = io.args.join(' ').trim();
    if (!expr) {
      io.err('Usage: calc <expression> (e.g. calc 2pi + sqrt(16))\n');
      return 1;
    }
    const val = evaluate(expr);
    if (val === null) {
      io.err(`${ctx.i18n.t('cli.failed', { expr })}\n`);
      return 1;
    }
    io.out(`${formatResult(val, (n) => String(n))}\n`);
    return 0;
  },
};

/** @type {import('../../kernel/types').AppModule['commands']} */
export const commands = {
  'calculator.open': (ctx) => ctx.commands.execute('shell.launchApp', { appId: 'nexus.calculator' }),
};

/**
 * @param {HTMLElement} root
 * @param {import('../../kernel/types').AppContext} ctx
 * @param {import('../../kernel/types').LaunchArgs} [args]
 */
export async function mount(root, ctx, args = {}) {
  const restored = /** @type {any} */ (args.restoredState ?? {});
  /** @type {'standard' | 'scientific' | 'programmer' | 'graphing' | 'equations' | 'stats'} */
  let activeMode = restored.activeMode ?? 'standard';

  // Standard/Scientific State
  let currentExpr = restored.currentExpr ?? '';
  let currentDisplay = restored.currentDisplay ?? '0';
  /** What the display shows after "=": a digit then starts a new calculation. */
  let ended = /** @type {'' | 'result' | 'error'} */ (restored.ended ?? '');

  // Programmer State
  let progVal = BigInt(restored.progVal ?? 0);
  /** @type {import('./model.js').WordSize} */
  let progWordSize = restored.progWordSize ?? 64;

  // Graphing and Statistics State
  let fnExpr = restored.fnExpr ?? 'x^2 - 4';
  let dataStr = restored.dataStr ?? '12, 15, 18, 22, 25, 30, 42';

  const container = h('div', { class: 'nx-calculator' });
  replace(root, container);

  /** Keys that have another label on the pad. @type {Record<string, string>} */
  const PAD_LABELS = { '/': '÷', '*': '×', ',': '.', Dead: '^', Enter: '=', Escape: 'C' };
  /** Presses a button of the pad by its label; set while a mode with a pad is open. @type {((label: string) => void) | null} */
  let pressPad = null;
  /** @param {KeyboardEvent} event */
  function onKey(event) {
    const focused = /** @type {HTMLElement} */ (event.target).closest?.('button');
    if (event.key === 'Enter' && focused) focused.click();
    else pressPad?.(PAD_LABELS[event.key] ?? event.key);
  }
  // Shift+digit is a symbol, and which one depends on the keyboard layout: onKey looks at the typed character.
  const digits = [...'0123456789'];
  for (const key of [...digits, ...digits.map((d) => `Shift+${d}`), ...'+-*/%^().,=', 'Enter', 'Escape', 'Backspace'])
    ctx.shortcuts.register(key, onKey);

  /** @type {(() => void) | null} */
  let repaintPlot = null;
  ctx.theme.onChange(() => repaintPlot?.());

  function render() {
    repaintPlot = null;
    // Nav bar with mode selector
    const nav = h(
      'header',
      { class: 'nx-calc-nav' },
      h(
        'div',
        { class: 'nx-calc-modes' },
        button({
          label: ctx.i18n.t('modeStandard'),
          size: 'small',
          variant: activeMode === 'standard' ? 'primary' : 'secondary',
          onClick: () => {
            activeMode = 'standard';
            render();
          },
        }),
        button({
          label: ctx.i18n.t('modeScientific'),
          size: 'small',
          variant: activeMode === 'scientific' ? 'primary' : 'secondary',
          onClick: () => {
            activeMode = 'scientific';
            render();
          },
        }),
        button({
          label: ctx.i18n.t('modeProgrammer'),
          size: 'small',
          variant: activeMode === 'programmer' ? 'primary' : 'secondary',
          onClick: () => {
            activeMode = 'programmer';
            render();
          },
        }),
        button({
          label: ctx.i18n.t('modeGraphing'),
          size: 'small',
          variant: activeMode === 'graphing' ? 'primary' : 'secondary',
          onClick: () => {
            activeMode = 'graphing';
            render();
          },
        }),
        button({
          label: ctx.i18n.t('modeSolver'),
          size: 'small',
          variant: activeMode === 'equations' ? 'primary' : 'secondary',
          onClick: () => {
            activeMode = 'equations';
            render();
          },
        }),
        button({
          label: ctx.i18n.t('modeStats'),
          size: 'small',
          variant: activeMode === 'stats' ? 'primary' : 'secondary',
          onClick: () => {
            activeMode = 'stats';
            render();
          },
        }),
      ),
    );

    const body = h('div', { class: 'nx-calc-body' });
    pressPad = null;

    if (activeMode === 'standard' || activeMode === 'scientific') {
      renderStandardOrScientific(body, activeMode === 'scientific');
    } else if (activeMode === 'programmer') {
      renderProgrammer(body);
    } else if (activeMode === 'graphing') {
      renderGraphing(body);
    } else if (activeMode === 'equations') {
      renderEquations(body);
    } else if (activeMode === 'stats') {
      renderStats(body);
    }

    replace(container, nav, body);
    ctx.window?.stateChanged();
  }

  /**
   * @param {HTMLElement} host
   * @param {boolean} isScientific
   */
  function renderStandardOrScientific(host, isScientific) {
    const displayWrap = h(
      'div',
      { class: 'nx-calc-display-wrap' },
      h('div', { class: 'nx-calc-expr', text: currentExpr }),
      h('div', { class: 'nx-calc-display', text: currentDisplay }),
    );

    const pad = h('div', { class: `nx-calc-pad${isScientific ? ' nx-calc-pad-scientific' : ''}` });

    function pushChar(char) {
      const isOp = ['+', '-', '*', '/', '%', '^'].includes(char);
      if (ended === 'error' || (ended === 'result' && !isOp)) currentDisplay = '0';
      ended = '';
      if (currentDisplay === '0' && !isOp) {
        currentDisplay = char;
      } else {
        currentDisplay += char;
      }
      renderStandardOrScientific(host, isScientific);
    }

    function calculate() {
      const res = evaluate(currentDisplay);
      if (res !== null) {
        currentExpr = `${currentDisplay} =`;
        currentDisplay = formatResult(res, (n) => String(n));
        ended = 'result';
      } else if (ended !== 'error') {
        currentExpr = currentDisplay;
        currentDisplay = ctx.i18n.t('error');
        ended = 'error';
      }
      renderStandardOrScientific(host, isScientific);
    }

    function clear() {
      currentExpr = '';
      currentDisplay = '0';
      ended = '';
      renderStandardOrScientific(host, isScientific);
    }

    /** Deletes the last entry ("sin(" is one entry); a result or an error goes as a whole. */
    function erase() {
      if (ended) return clear();
      currentDisplay = currentDisplay.replace(/((sin|cos|tan|ln|log|sqrt|fact)\(|pi|.)$/, '') || '0';
      renderStandardOrScientific(host, isScientific);
    }

    /** @type {Array<{ label: string, isOp?: boolean, isEquals?: boolean, action: () => void }>} */
    const basicButtons = [
      { label: 'C', action: clear },
      { label: '(', action: () => pushChar('(') },
      { label: ')', action: () => pushChar(')') },
      { label: '÷', isOp: true, action: () => pushChar('/') },

      { label: '7', action: () => pushChar('7') },
      { label: '8', action: () => pushChar('8') },
      { label: '9', action: () => pushChar('9') },
      { label: '×', isOp: true, action: () => pushChar('*') },

      { label: '4', action: () => pushChar('4') },
      { label: '5', action: () => pushChar('5') },
      { label: '6', action: () => pushChar('6') },
      { label: '-', isOp: true, action: () => pushChar('-') },

      { label: '1', action: () => pushChar('1') },
      { label: '2', action: () => pushChar('2') },
      { label: '3', action: () => pushChar('3') },
      { label: '+', isOp: true, action: () => pushChar('+') },

      { label: '0', action: () => pushChar('0') },
      { label: '.', action: () => pushChar('.') },
      { label: '%', action: () => pushChar('%') },
      { label: '=', isEquals: true, action: calculate },
    ];

    /** @type {Array<{ label: string, action: () => void }>} */
    const sciButtons = [
      { label: 'sin', action: () => pushChar('sin(') },
      { label: 'cos', action: () => pushChar('cos(') },
      { label: 'tan', action: () => pushChar('tan(') },
      { label: 'ln', action: () => pushChar('ln(') },
      { label: 'log', action: () => pushChar('log(') },

      { label: 'sqrt', action: () => pushChar('sqrt(') },
      { label: '^', action: () => pushChar('^') },
      { label: 'pi', action: () => pushChar('pi') },
      { label: 'e', action: () => pushChar('e') },
      { label: 'fact', action: () => pushChar('fact(') },
    ];

    pressPad = (label) =>
      label === 'Backspace'
        ? erase()
        : [...basicButtons, ...(isScientific ? sciButtons : [])].find((b) => b.label === label)?.action();

    if (isScientific) {
      for (const btn of sciButtons) {
        pad.appendChild(
          h('button', {
            class: 'nx-calc-key',
            text: btn.label,
            onClick: btn.action,
          }),
        );
      }
    }

    for (const btn of basicButtons) {
      pad.appendChild(
        h('button', {
          class: `nx-calc-key${btn.isOp ? ' is-op' : ''}${btn.isEquals ? ' is-equals' : ''}`,
          text: btn.label,
          onClick: btn.action,
        }),
      );
    }

    const pane = h('div', { style: { display: 'flex', flexDirection: 'column', width: '100%' } }, displayWrap, pad);
    replace(host, pane);
    ctx.window?.stateChanged();
  }

  /**
   * Programmer Mode (HEX, DEC, OCT, BIN, 64 clickable bits)
   * @param {HTMLElement} host
   */
  function renderProgrammer(host) {
    const formatted = formatProgrammerValues(progVal, progWordSize);

    const sizeSel = h(
      'select',
      { class: 'nx-select' },
      h('option', { value: '64', selected: progWordSize === 64, text: '64-bit (QWORD)' }),
      h('option', { value: '32', selected: progWordSize === 32, text: '32-bit (DWORD)' }),
      h('option', { value: '16', selected: progWordSize === 16, text: '16-bit (WORD)' }),
      h('option', { value: '8', selected: progWordSize === 8, text: '8-bit (BYTE)' }),
    );
    sizeSel.addEventListener('change', (e) => {
      progWordSize = /** @type {import('./model.js').WordSize} */ (
        parseInt(/** @type {HTMLSelectElement} */ (e.target).value, 10)
      );
      renderProgrammer(host);
    });

    const basesGrid = h(
      'div',
      { class: 'nx-calc-bases-grid' },
      h(
        'div',
        { class: 'nx-calc-base-row' },
        h('span', { class: 'nx-calc-base-label', text: 'HEX' }),
        h('span', { class: 'nx-calc-base-val', text: formatted.hex }),
      ),
      h(
        'div',
        { class: 'nx-calc-base-row' },
        h('span', { class: 'nx-calc-base-label', text: 'DEC' }),
        h('span', { class: 'nx-calc-base-val', text: formatted.dec }),
      ),
      h(
        'div',
        { class: 'nx-calc-base-row' },
        h('span', { class: 'nx-calc-base-label', text: 'OCT' }),
        h('span', { class: 'nx-calc-base-val', text: formatted.oct }),
      ),
      h(
        'div',
        { class: 'nx-calc-base-row' },
        h('span', { class: 'nx-calc-base-label', text: 'BIN' }),
        h('span', { class: 'nx-calc-base-val', text: formatted.bin }),
      ),
    );

    // 64-bit clickable grid
    const bitCells = [];
    for (let i = progWordSize - 1; i >= 0; i--) {
      const isOn = formatted.bits[i];
      bitCells.push(
        h('div', {
          class: `nx-calc-bit${isOn ? ' is-on' : ''}`,
          text: isOn ? '1' : '0',
          title: `Bit ${i}`,
          onClick: () => {
            progVal = toggleBit(progVal, i, progWordSize);
            renderProgrammer(host);
          },
        }),
      );
    }

    const bitGrid = h('div', { class: 'nx-calc-bits-grid' }, ...bitCells);

    /** @param {'AND' | 'OR' | 'XOR'} op */
    async function withOperand(op) {
      const text = (await ctx.dialog.prompt(ctx.i18n.t('operand')))?.trim();
      if (!text) return;
      if (!/^(0x[0-9a-f]+|0o[0-7]+|0b[01]+|-?\d+|[0-9a-f]+)$/i.test(text)) {
        await ctx.dialog.alert(ctx.i18n.t('operandInvalid', { text }));
        return;
      }
      const isHex = /[a-f]/i.test(text) && !/^0[xob]/i.test(text);
      progVal = performBitwiseOp(op, progVal, BigInt(isHex ? `0x${text}` : text), progWordSize);
      renderProgrammer(host);
    }

    // Bitwise operators
    const opsBar = h(
      'div',
      { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
      button({
        label: 'AND',
        onClick: () => withOperand('AND'),
      }),
      button({
        label: 'OR',
        onClick: () => withOperand('OR'),
      }),
      button({
        label: 'XOR',
        onClick: () => withOperand('XOR'),
      }),
      button({
        label: 'NOT',
        onClick: () => {
          progVal = performBitwiseOp('NOT', progVal, 0n, progWordSize);
          renderProgrammer(host);
        },
      }),
      button({
        label: '<< 1',
        onClick: () => {
          progVal = performBitwiseOp('SHL', progVal, 1n, progWordSize);
          renderProgrammer(host);
        },
      }),
      button({
        label: '>> 1',
        onClick: () => {
          progVal = performBitwiseOp('SHR', progVal, 1n, progWordSize);
          renderProgrammer(host);
        },
      }),
      button({
        label: ctx.i18n.t('clear'),
        variant: 'secondary',
        onClick: () => {
          progVal = 0n;
          renderProgrammer(host);
        },
      }),
    );

    const wrap = h(
      'div',
      { class: 'nx-calc-prog-wrap' },
      h(
        'div',
        { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' } },
        h('span', { style: { fontWeight: '600' }, text: ctx.i18n.t('programmerTitle') }),
        sizeSel,
      ),
      basesGrid,
      h('span', {
        style: { fontSize: '11px', color: 'var(--text-3)' },
        text: ctx.i18n.t('bitHint', { max: progWordSize - 1 }),
      }),
      bitGrid,
      opsBar,
    );

    replace(host, wrap);
    ctx.window?.stateChanged();
  }

  /**
   * Graphing Mode
   * @param {HTMLElement} host
   */
  function renderGraphing(host) {
    let xMin = -10;
    let xMax = 10;

    const fnInput = h('input', { type: 'text', class: 'nx-input', value: fnExpr, style: { flex: '1' } });
    fnInput.addEventListener('input', (e) => {
      fnExpr = /** @type {HTMLInputElement} */ (e.target).value;
      ctx.window?.stateChanged();
    });

    const canvas = /** @type {HTMLCanvasElement} */ (h('canvas', { class: 'nx-calc-canvas', width: 600, height: 360 }));

    let plottedExpr = fnExpr;
    function drawPlot() {
      const ctx2d = canvas.getContext('2d');
      if (!ctx2d) return;

      const w = canvas.width;
      const hCanvas = canvas.height;
      ctx2d.clearRect(0, 0, w, hCanvas);

      // Draw Axes
      ctx2d.strokeStyle = ctx.theme.token('text-3');
      ctx2d.lineWidth = 1;

      // x and y zero lines
      const zeroX = w / 2;
      const zeroY = hCanvas / 2;

      ctx2d.beginPath();
      ctx2d.moveTo(0, zeroY);
      ctx2d.lineTo(w, zeroY);
      ctx2d.moveTo(zeroX, 0);
      ctx2d.lineTo(zeroX, hCanvas);
      ctx2d.stroke();

      // Sample points
      const points = sampleGraphPoints(plottedExpr, xMin, xMax, 300);
      ctx2d.strokeStyle = ctx.theme.token('warning');
      ctx2d.lineWidth = 2;
      ctx2d.beginPath();

      let started = false;
      const scaleX = w / (xMax - xMin);
      const scaleY = hCanvas / 20; // range -10 to +10

      for (const pt of points) {
        if (pt.y === null || isNaN(pt.y)) {
          started = false;
          continue;
        }
        const canvasX = (pt.x - xMin) * scaleX;
        const canvasY = zeroY - pt.y * scaleY;

        if (!started) {
          ctx2d.moveTo(canvasX, canvasY);
          started = true;
        } else {
          ctx2d.lineTo(canvasX, canvasY);
        }
      }
      ctx2d.stroke();
    }

    const plotBtn = button({
      label: ctx.i18n.t('plot'),
      variant: 'primary',
      onClick: () => {
        plottedExpr = fnExpr;
        drawPlot();
        const root = findRoot(fnExpr, 0, 5);
        if (root !== null) {
          rootLabel.textContent = ctx.i18n.t('rootNear', { x: root });
        } else {
          rootLabel.textContent = ctx.i18n.t('noRoot');
        }
      },
    });

    const rootLabel = h('span', { style: { fontSize: '12px', color: 'var(--warning)', fontWeight: '600' } });

    const toolbar = h(
      'div',
      { style: { display: 'flex', gap: '8px', alignItems: 'center' } },
      h('span', { text: 'f(x) =' }),
      fnInput,
      plotBtn,
    );

    const wrap = h('div', { class: 'nx-calc-graph-wrap' }, toolbar, canvas, rootLabel);
    replace(host, wrap);
    repaintPlot = drawPlot;
    drawPlot();
  }

  /**
   * Equations Mode (Linear 2x2 & Quadratic)
   * @param {HTMLElement} host
   */
  function renderEquations(host) {
    // 2x2: a1 x + b1 y = c1
    let a1 = 2,
      b1 = 3,
      c1 = 8;
    let a2 = 1,
      b2 = -1,
      c2 = 1;
    const resLinear = h('div', { style: { fontSize: '14px', fontWeight: '700', color: 'var(--success)' } });

    function solveSys() {
      const sol = solveLinear2x2(a1, b1, c1, a2, b2, c2);
      if (sol) {
        resLinear.textContent = ctx.i18n.t('linearResult', { x: sol.x, y: sol.y });
      } else {
        resLinear.textContent = ctx.i18n.t('noSolution');
      }
    }
    solveSys();

    // Quadratic: ax^2 + bx + c = 0
    let qa = 1,
      qb = -5,
      qc = 6;
    const resQuad = h('div', { style: { fontSize: '14px', fontWeight: '700', color: 'var(--success)' } });

    function solveQ() {
      const q = solveQuadratic(qa, qb, qc);
      if (q.isComplex) {
        resQuad.textContent = ctx.i18n.t('complexRoots', { re: q.real1, im: q.real2 });
      } else {
        resQuad.textContent = ctx.i18n.t('roots', { x1: q.real1, x2: q.real2 });
      }
    }
    solveQ();

    const wrap = h(
      'div',
      { style: { padding: '20px', display: 'flex', flexDirection: 'column', gap: '20px', overflowY: 'auto' } },
      h(
        'div',
        {
          style: {
            padding: '16px',
            background: 'var(--surface-1)',
            borderRadius: '8px',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          },
        },
        h('strong', { text: ctx.i18n.t('linearSolver') }),
        h('div', { text: `${ctx.i18n.t('row')} 1: 2x + 3y = 8` }),
        h('div', { text: `${ctx.i18n.t('row')} 2: 1x - 1y = 1` }),
        resLinear,
      ),
      h(
        'div',
        {
          style: {
            padding: '16px',
            background: 'var(--surface-1)',
            borderRadius: '8px',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          },
        },
        h('strong', { text: ctx.i18n.t('quadSolver') }),
        h('div', { text: `${ctx.i18n.t('equation')}: 1x² - 5x + 6 = 0` }),
        resQuad,
      ),
    );

    replace(host, wrap);
  }

  /**
   * Statistics Mode
   * @param {HTMLElement} host
   */
  function renderStats(host) {
    const ta = h('textarea', { class: 'nx-textarea', value: dataStr, style: { width: '100%', height: '80px' } });
    const statsBox = h('div', {
      style: {
        display: 'grid',
        gridTemplateColumns: 'repeat(3, 1fr)',
        gap: '12px',
        padding: '14px',
        background: 'var(--surface-1)',
        borderRadius: '8px',
      },
    });

    function update() {
      const nums = ta.value
        .split(/[,;\s]+/)
        .map(parseFloat)
        .filter((n) => !isNaN(n));
      const s = computeStatistics(nums);

      statsBox.innerHTML = '';
      statsBox.appendChild(
        h(
          'div',
          {},
          h('div', {
            style: { fontSize: '11px', color: 'var(--text-3)' },
            text: ctx.i18n.t('statsCount'),
          }),
          h('div', { style: { fontSize: '18px', fontWeight: '700' }, text: String(s.count) }),
        ),
      );
      statsBox.appendChild(
        h(
          'div',
          {},
          h('div', {
            style: { fontSize: '11px', color: 'var(--text-3)' },
            text: ctx.i18n.t('statsMean'),
          }),
          h('div', { style: { fontSize: '18px', fontWeight: '700', color: 'var(--warning)' }, text: String(s.mean) }),
        ),
      );
      statsBox.appendChild(
        h(
          'div',
          {},
          h('div', {
            style: { fontSize: '11px', color: 'var(--text-3)' },
            text: ctx.i18n.t('statsMedian'),
          }),
          h('div', { style: { fontSize: '18px', fontWeight: '700' }, text: String(s.median) }),
        ),
      );
      statsBox.appendChild(
        h(
          'div',
          {},
          h('div', {
            style: { fontSize: '11px', color: 'var(--text-3)' },
            text: ctx.i18n.t('statsStdDev'),
          }),
          h('div', { style: { fontSize: '18px', fontWeight: '700' }, text: String(s.stdDev) }),
        ),
      );
      statsBox.appendChild(
        h(
          'div',
          {},
          h('div', {
            style: { fontSize: '11px', color: 'var(--text-3)' },
            text: ctx.i18n.t('statsSum'),
          }),
          h('div', { style: { fontSize: '18px', fontWeight: '700' }, text: String(s.sum) }),
        ),
      );
    }

    ta.addEventListener('input', () => {
      dataStr = ta.value;
      ctx.window?.stateChanged();
      update();
    });
    update();

    const wrap = h(
      'div',
      { style: { padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' } },
      h('label', { style: { fontSize: '12px', fontWeight: '600' } }, ctx.i18n.t('statsData'), ta),
      statsBox,
    );

    replace(host, wrap);
  }

  render();

  return {
    saveState: () => ({
      activeMode,
      currentExpr,
      currentDisplay,
      ended,
      progVal: String(progVal), // JSON has no BigInt
      progWordSize,
      fnExpr,
      dataStr,
    }),
  };
}
