// @ts-check
import { h } from '../../ui/dom.js';
import { VisualizerEngine, exportPng, renderVisualizerControls } from '../../ui/visualizer/engine.js';
import { createLabDocument } from '../../ui/visualizer/lab-document.js';
import {
  encodeIEEE754,
  explainFloatProblem,
  formatInteger,
  getStepByStepDivision,
  simulateIntegerAddition,
} from './number-engine.js';
import { CPU_PRESETS, Nexus8Cpu, assembleNexus8, runCpu } from './cpu-engine.js';
import './styles.css';

/** @type {import('../../kernel/types').AppModule['mount']} */
export async function mount(container, ctx, args) {
  const t = (/** @type {string} */ k, /** @type {Record<string, unknown>} */ v = {}) => ctx.i18n.t(k, v);

  let activeTab = 'numbers'; // 'numbers' | 'cpu'

  // --- Number Lab State ---
  let intVal = -42;
  let intBits = 8;
  let floatVal = 0.15625;
  /** @type {'half' | 'single' | 'double'} */
  let floatPrec = 'single';
  let addA = 42;
  let addB = 95;

  // --- CPU State ---
  let selectedPresetKey = 'counter';
  let asmCode = CPU_PRESETS.counter.code;
  const cpu = new Nexus8Cpu();
  let binaryMap = assembleNexus8(asmCode);
  cpu.memory.set(binaryMap.binary);

  const engine = new VisualizerEngine({
    defaultSpeed: 150,
    getSnapshot: () => ({
      memory: new Uint8Array(cpu.memory),
      A: cpu.A,
      B: cpu.B,
      C: cpu.C,
      PC: cpu.PC,
      SP: cpu.SP,
      flags: { ...cpu.flags },
      cycles: cpu.cycles,
      halted: cpu.halted,
      stage: cpu.stage,
      output: [...cpu.output],
    }),
    restoreSnapshot: (snap) => {
      cpu.memory.set(snap.memory);
      cpu.A = snap.A;
      cpu.B = snap.B;
      cpu.C = snap.C;
      cpu.PC = snap.PC;
      cpu.SP = snap.SP;
      cpu.flags = { ...snap.flags };
      cpu.cycles = snap.cycles;
      cpu.halted = snap.halted;
      cpu.stage = snap.stage;
      cpu.output = [...snap.output];
      renderCpuViews();
    },
    onStep: (step) => {
      if (step.registers) {
        cpu.A = step.registers.A;
        cpu.B = step.registers.B;
        cpu.C = step.registers.C;
        cpu.PC = step.registers.PC;
        cpu.SP = step.registers.SP;
      }
      if (step.flags) cpu.flags = { ...step.flags };
      if (step.stage) cpu.stage = step.stage;
      if (step.output) cpu.output = [...step.output];
      renderCpuViews();
    },
    onReset: () => {
      resetCpuState();
    },
  });

  // UI Root
  const root = h('div', { class: 'nx-archlab-app' });
  const header = h('div', { class: 'nx-archlab-header' });
  const content = h('div', { class: 'nx-archlab-main' });

  // Tab buttons
  const tabNumBtn = h('button', { class: 'nx-cs-btn active' }, t('tabs.numbers'));
  const tabCpuBtn = h('button', { class: 'nx-cs-btn' }, t('tabs.cpu'));

  tabNumBtn.addEventListener('click', () => {
    activeTab = 'numbers';
    tabNumBtn.classList.add('active');
    tabCpuBtn.classList.remove('active');
    engine.pause();
    renderView();
  });

  tabCpuBtn.addEventListener('click', () => {
    activeTab = 'cpu';
    tabCpuBtn.classList.add('active');
    tabNumBtn.classList.remove('active');
    renderView();
  });

  header.append(h('div', { style: 'display:flex;gap:6px;' }, tabNumBtn, tabCpuBtn));
  root.append(header, content);
  container.append(root);

  function resetCpuState() {
    cpu.reset();
    binaryMap = assembleNexus8(asmCode);
    cpu.memory.set(binaryMap.binary);
    engine.init(runCpu, cpu, 2000);
    renderCpuViews();
  }

  const doc = createLabDocument(ctx, {
    suggestedName: () => 'program.csstate',
    get: () => ({ asmCode }),
    set: (data) => {
      if (typeof data?.asmCode !== 'string') throw new Error(t('controls.invalid'));
      asmCode = data.asmCode;
      const editor = content.querySelector('textarea');
      if (editor) editor.value = asmCode;
      resetCpuState();
    },
  });

  function renderView() {
    content.innerHTML = '';
    if (activeTab === 'numbers') {
      renderNumbersTab();
    } else {
      renderCpuTab();
    }
  }

  // --- TAB 1: NUMBER REPRESENTATION ---
  function renderNumbersTab() {
    const wrap = h('div', { class: 'nx-archlab-content' });

    // 1. Controls Bar
    const controlsBar = h('div', { style: 'display:flex;gap:12px;align-items:center;flex-wrap:wrap;' }, [
      h('span', { style: 'font-size:12px;color:var(--text-2)' }, t('numbers.input')),
      h('input', {
        'aria-label': t('numbers.input').replace(/:$/, ''),
        type: 'number',
        class: 'nx-input small',
        value: String(intVal),
        id: 'num-int-input',
        style: 'width:100px;',
      }),
      h('span', { style: 'font-size:12px;color:var(--text-2)' }, t('numbers.bits')),
      h(
        'select',
        { 'aria-label': t('numbers.bits').replace(/:$/, ''), class: 'nx-input small', id: 'num-bits-select' },
        [
          h('option', { value: '4', selected: intBits === 4 }, t('numbers.nBits', { n: 4 })),
          h('option', { value: '8', selected: intBits === 8 }, t('numbers.nBits', { n: 8 })),
          h('option', { value: '16', selected: intBits === 16 }, t('numbers.nBits', { n: 16 })),
          h('option', { value: '32', selected: intBits === 32 }, t('numbers.nBits', { n: 32 })),
        ],
      ),
    ]);

    const intInput = /** @type {HTMLInputElement} */ (controlsBar.querySelector('#num-int-input'));
    const bitsSelect = /** @type {HTMLSelectElement} */ (controlsBar.querySelector('#num-bits-select'));

    intInput?.addEventListener('input', () => {
      intVal = Math.trunc(Number(intInput.value)) || 0;
      updateIntegerCards();
      updateBaseSteps();
    });

    bitsSelect?.addEventListener('change', () => {
      intBits = parseInt(bitsSelect.value, 10) || 8;
      updateIntegerCards();
      updateAdditionResult();
    });

    wrap.append(controlsBar);

    // 2. Integer Formats Grid
    const formatsContainer = h('div', {
      style: 'display:grid;grid-template-columns:repeat(auto-fit, minmax(220px, 1fr));gap:10px;',
    });
    wrap.append(formatsContainer);

    function updateIntegerCards() {
      formatsContainer.innerHTML = '';
      const rep = formatInteger(intVal, intBits);

      const makeCard = (title, val, inRange, note = '') =>
        h('div', { class: 'nx-archlab-panel' }, [
          h('h4', {}, title),
          h(
            'div',
            {
              style: `font-size:16px;font-family:var(--font-mono);font-weight:bold;color:${inRange ? 'var(--accent)' : 'var(--danger)'}`,
            },
            val,
          ),
          note ? h('div', { style: 'font-size:11px;color:var(--text-2);margin-top:4px;' }, note) : '',
        ]);

      formatsContainer.append(
        makeCard(
          t('numbers.twosComp'),
          rep.twosComplement.inRange ? rep.twosComplement.binary : t('numbers.overflow'),
          rep.twosComplement.inRange,
          `${t('numbers.range')}: [${rep.twosComplement.min}, ${rep.twosComplement.max}] | Hex: ${rep.hex ?? t('numbers.overflow')}`,
        ),
        makeCard(
          t('numbers.unsigned'),
          rep.unsigned.inRange ? rep.unsigned.value : t('numbers.overflow'),
          rep.unsigned.inRange,
          `Max: ${rep.unsigned.max}`,
        ),
        makeCard(
          t('numbers.signMag'),
          rep.signMagnitude.inRange ? rep.signMagnitude.binary : t('numbers.overflow'),
          rep.signMagnitude.inRange,
          t('numbers.signMagNote'),
        ),
        makeCard(
          t('numbers.onesComp'),
          rep.onesComplement.inRange ? rep.onesComplement.binary : t('numbers.overflow'),
          rep.onesComplement.inRange,
          t('numbers.onesCompNote'),
        ),
      );
    }
    updateIntegerCards();

    // 3. Binary Addition & Flags
    // The inputs stay in place while the user types; only the result is renewed.
    const sumText = h('span', { style: 'font-family:var(--font-mono)' });
    const flagsBar = h('div', { class: 'nx-flags-bar' });
    function updateAdditionResult() {
      const addRes = simulateIntegerAddition(addA, addB, intBits);
      sumText.textContent = `-> ${t('numbers.sum')}: ${addRes.sum} (0b${addRes.binarySum})`;
      flagsBar.replaceChildren(
        h('div', { class: `nx-flag-badge${addRes.flags.C ? ' active' : ''}` }, `Carry (C): ${addRes.flags.C}`),
        h('div', { class: `nx-flag-badge${addRes.flags.V ? ' active' : ''}` }, `Overflow (V): ${addRes.flags.V}`),
        h('div', { class: `nx-flag-badge${addRes.flags.Z ? ' active' : ''}` }, `Zero (Z): ${addRes.flags.Z}`),
        h('div', { class: `nx-flag-badge${addRes.flags.S ? ' active' : ''}` }, `Sign (S): ${addRes.flags.S}`),
      );
    }
    updateAdditionResult();
    wrap.append(
      h('div', { class: 'nx-archlab-panel' }, [
        h('h4', {}, t('numbers.addition')),
        h('div', { style: 'display:flex;gap:8px;align-items:center;margin-bottom:8px;' }, [
          h('span', {}, 'A:'),
          h('input', {
            'aria-label': `${t('numbers.addition')} A`,
            type: 'number',
            class: 'nx-input small',
            value: String(addA),
            style: 'width:80px',
            oninput: (e) => {
              addA = Math.trunc(Number(/** @type {HTMLInputElement} */ (e.target).value)) || 0;
              updateAdditionResult();
            },
          }),
          h('span', {}, 'B:'),
          h('input', {
            'aria-label': `${t('numbers.addition')} B`,
            type: 'number',
            class: 'nx-input small',
            value: String(addB),
            style: 'width:80px',
            oninput: (e) => {
              addB = Math.trunc(Number(/** @type {HTMLInputElement} */ (e.target).value)) || 0;
              updateAdditionResult();
            },
          }),
          sumText,
        ]),
        flagsBar,
      ]),
    );

    // 4. IEEE 754 Inspector
    const ieeeResult = h('div');
    const headerRow = h('div', { style: 'display:flex;justify-content:space-between;align-items:center;' }, [
      h('h4', { style: 'margin:0' }, t('numbers.ieeeTitle')),
      h('div', { style: 'display:flex;gap:8px;align-items:center;' }, [
        h('input', {
          'aria-label': t('numbers.ieeeTitle'),
          type: 'number',
          step: 'any',
          class: 'nx-input small',
          value: String(floatVal),
          style: 'width:120px;',
          oninput: (e) => {
            floatVal = Number(/** @type {HTMLInputElement} */ (e.target).value); // keeps -0
            updateIeeeResult();
          },
        }),
        h(
          'select',
          {
            'aria-label': t('numbers.precision').replace(/:$/, ''),
            class: 'nx-input small',
            onchange: (e) => {
              floatPrec = /** @type {any} */ (/** @type {HTMLSelectElement} */ (e.target).value);
              updateIeeeResult();
            },
          },
          [
            h('option', { value: 'half', selected: floatPrec === 'half' }, t('numbers.half')),
            h('option', { value: 'single', selected: floatPrec === 'single' }, t('numbers.single')),
            h('option', { value: 'double', selected: floatPrec === 'double' }, t('numbers.double')),
          ],
        ),
      ]),
    ]);

    function updateIeeeResult() {
      const ieee = encodeIEEE754(floatVal, floatPrec);
      const bitStrip = h('div', { class: 'nx-bit-strip' });
      // Sign bit
      bitStrip.append(
        h('div', { class: 'nx-bit-box sign' }, [h('span', {}, ieee.signBit), h('span', { class: 'nx-bit-idx' }, 's')]),
      );
      // Exponent bits
      for (let i = 0; i < ieee.expBits.length; i++) {
        bitStrip.append(
          h('div', { class: 'nx-bit-box exp' }, [
            h('span', {}, ieee.expBits[i]),
            h('span', { class: 'nx-bit-idx' }, `e${ieee.expBits.length - 1 - i}`),
          ]),
        );
      }
      // Mantissa bits
      for (let i = 0; i < ieee.mantissaBits.length; i++) {
        bitStrip.append(
          h('div', { class: 'nx-bit-box mantissa' }, [
            h('span', {}, ieee.mantissaBits[i]),
            h('span', { class: 'nx-bit-idx' }, `m${i}`),
          ]),
        );
      }

      const formulaInfo = h('div', { style: 'margin-top:8px;font-family:var(--font-mono);font-size:12px;' }, [
        h(
          'p',
          {},
          `${t('numbers.valueType')}: ${ieee.type} | ${t('numbers.formula')}: ${ieee.formula.replace('fraction', t('numbers.fraction'))}`,
        ),
        h(
          'p',
          { style: 'color:var(--text-2)' },
          `${t('numbers.signShort')}: ${ieee.signBit === '0' ? '+1' : '-1'} | Exp (raw): ${parseInt(ieee.expBits, 2)} | Exp (val): ${ieee.expVal ?? '–'}`,
        ),
      ]);

      ieeeResult.replaceChildren(bitStrip, formulaInfo);
    }
    updateIeeeResult();

    const floatProbBtn = h('button', { class: 'nx-cs-btn small', style: 'margin-top:8px;' }, t('numbers.floatProblem'));
    const probExplainer = h('div', {
      style: 'display:none;margin-top:8px;padding:8px;background:var(--surface-2);border-radius:6px;font-size:11px;',
    });
    floatProbBtn.addEventListener('click', () => {
      const prob = explainFloatProblem();
      probExplainer.style.display = probExplainer.style.display === 'none' ? 'block' : 'none';
      probExplainer.innerHTML =
        `<strong>0.1 + 0.2 === 0.3?</strong> ${prob.equal ? 'true' : 'false'}<br>` +
        `0.1 = ${prob.a.exact}<br>` +
        `0.2 = ${prob.b.exact}<br>` +
        `${t('numbers.sum')} = ${prob.sum.exact}<br>` +
        `${t('numbers.expected')} = ${prob.expected.exact}<br>` +
        `${t('numbers.difference')} = ${prob.diff}<br><br>${t('numbers.floatExplanation')}`;
    });

    wrap.append(h('div', { class: 'nx-archlab-panel' }, headerRow, ieeeResult, floatProbBtn, probExplainer));

    // 5. Step-by-Step Base Conversion
    const stepsIntro = h('p', { style: 'color:var(--text-2)' });
    const stepsList = h('ul', {
      style: 'padding-left:16px;font-family:var(--font-mono);font-size:11px;margin:4px 0;',
    });
    function updateBaseSteps() {
      stepsIntro.textContent = t('numbers.divisionSteps', { value: Math.abs(intVal) });
      stepsList.replaceChildren(
        ...getStepByStepDivision(Math.abs(intVal), 2).map((step) =>
          h('li', {}, step.division.replace('remainder', t('numbers.remainder'))),
        ),
      );
    }
    updateBaseSteps();
    wrap.append(h('div', { class: 'nx-archlab-panel' }, h('h4', {}, t('numbers.baseConv')), stepsIntro, stepsList));

    content.append(wrap);
  }

  // --- TAB 2: NEXUS-8 CPU SIMULATOR ---
  let memGridEl = null;
  let regBarEl = null;
  let flagBarEl = null;
  let outputBoxEl = null;

  function renderCpuViews() {
    if (regBarEl) {
      regBarEl.innerHTML =
        `A: <strong>0x${cpu.A.toString(16).padStart(2, '0').toUpperCase()}</strong> (${cpu.A}) | ` +
        `B: <strong>0x${cpu.B.toString(16).padStart(2, '0').toUpperCase()}</strong> | ` +
        `C: <strong>0x${cpu.C.toString(16).padStart(2, '0').toUpperCase()}</strong> | ` +
        `PC: <strong>0x${cpu.PC.toString(16).padStart(2, '0').toUpperCase()}</strong> | ` +
        `SP: <strong>0x${cpu.SP.toString(16).padStart(2, '0').toUpperCase()}</strong> | ` +
        `${t('cpu.cycles')}: <strong>${cpu.cycles}</strong> | ` +
        `${t('cpu.stage')}: <span style="color:var(--accent);font-weight:bold">${cpu.stage}</span>`;
    }

    if (flagBarEl) {
      flagBarEl.innerHTML = `Flags: [Z:${cpu.flags.Z} C:${cpu.flags.C} V:${cpu.flags.V} N:${cpu.flags.N}]`;
    }

    if (outputBoxEl) {
      outputBoxEl.textContent = binaryMap.error
        ? t('cpu.badLine', binaryMap.error)
        : cpu.output.length > 0
          ? cpu.output.join(', ')
          : `(${t('cpu.empty')})`;
    }

    if (memGridEl) {
      memGridEl.innerHTML = '';
      for (let i = 0; i < 256; i++) {
        const val = cpu.memory[i];
        const isPC = i === cpu.PC;
        const isSP = i === cpu.SP;
        const cell = h(
          'div',
          {
            class: `nx-mem-cell${isPC ? ' pc' : ''}${isSP ? ' sp' : ''}`,
            title: `[0x${i.toString(16).padStart(2, '0')}]: ${val}`,
          },
          val.toString(16).padStart(2, '0').toUpperCase(),
        );
        memGridEl.append(cell);
      }
    }
  }

  function renderCpuTab() {
    const wrap = h('div', { class: 'nx-archlab-content' });

    // Controls Row
    const controlsRow = h('div', { style: 'display:flex;flex-wrap:wrap;gap:8px;align-items:center;' });

    const presetSelect = h('select', { 'aria-label': t('cpu.preset').replace(/:$/, ''), class: 'nx-input small' }, [
      ...Object.entries(CPU_PRESETS).map(([k, p]) =>
        h(
          'option',
          { value: k, selected: k === selectedPresetKey },
          p.name[ctx.i18n.locale === 'de' ? 'de' : 'en'] || p.name.en,
        ),
      ),
    ]);
    presetSelect.addEventListener('change', async () => {
      if (!(await doc.mayDiscard())) {
        presetSelect.value = selectedPresetKey;
        return;
      }
      selectedPresetKey = presetSelect.value;
      asmCode = CPU_PRESETS[selectedPresetKey].code;
      editorTextarea.value = asmCode;
      resetCpuState();
      doc.markSaved();
    });

    const assembleBtn = h('button', { class: 'nx-cs-btn primary' }, t('cpu.assemble'));
    assembleBtn.addEventListener('click', () => {
      asmCode = editorTextarea.value;
      resetCpuState();
    });

    const saveBtn = h('button', { class: 'nx-cs-btn' }, t('controls.save'));
    saveBtn.addEventListener('click', () => {
      asmCode = editorTextarea.value;
      return doc.save();
    });

    const loadBtn = h('button', { class: 'nx-cs-btn' }, t('controls.load'));
    loadBtn.addEventListener('click', () => doc.load());

    const pngBtn = h('button', { class: 'nx-cs-btn' }, t('controls.exportPng'));
    pngBtn.addEventListener('click', () => doc.run(() => exportPng(split, 'cpu-state.png', ctx.fs)));

    controlsRow.append(presetSelect, assembleBtn, saveBtn, loadBtn, pngBtn);
    wrap.append(controlsRow);

    // Visualizer Engine Controls
    wrap.append(renderVisualizerControls(engine, { locale: () => ctx.i18n.locale }));

    // Split Layout: Editor on left, CPU inspection on right
    const split = h('div', { style: 'display:grid;grid-template-columns:1fr 1.2fr;gap:12px;flex:1;min-height:0;' });

    // Left: Assembly Editor
    const editorCard = h('div', { class: 'nx-archlab-panel', style: 'display:flex;flex-direction:column;' }, [
      h('h4', {}, t('cpu.code')),
    ]);
    const editorTextarea = h('textarea', {
      class: 'nx-input',
      style: 'flex:1;font-family:var(--font-mono);font-size:12px;line-height:1.4;resize:none;min-height:240px;',
    });
    editorTextarea.value = asmCode;
    editorTextarea.addEventListener('input', () => {
      asmCode = editorTextarea.value;
      doc.changed();
    });
    editorCard.append(editorTextarea);

    // Right: Status, Registers, Flags, Memory
    const inspectCard = h('div', { class: 'nx-archlab-panel', style: 'display:flex;flex-direction:column;gap:8px;' });

    regBarEl = h('div', {
      style: 'font-family:var(--font-mono);font-size:12px;background:var(--surface-2);padding:6px;border-radius:4px;',
    });
    flagBarEl = h('div', { style: 'font-family:var(--font-mono);font-size:11px;color:var(--text-2);' });
    outputBoxEl = h('div', {
      style:
        'font-family:var(--font-mono);font-size:12px;color:var(--accent);background:var(--surface-2);padding:6px;border-radius:4px;',
    });

    inspectCard.append(
      h('h4', { style: 'margin:0' }, t('cpu.registers')),
      regBarEl,
      flagBarEl,
      h('h4', { style: 'margin:4px 0 0 0' }, t('cpu.output')),
      outputBoxEl,
      h('h4', { style: 'margin:4px 0 0 0' }, t('cpu.memory')),
    );

    memGridEl = h('div', { class: 'nx-mem-grid' });
    inspectCard.append(memGridEl);

    split.append(editorCard, inspectCard);
    wrap.append(split);
    content.append(wrap);

    resetCpuState();
  }

  renderView();
  doc.restore(args?.restoredState);

  return { canClose: doc.mayDiscard, saveState: doc.saveState, unmount: () => engine.pause() };
}

export const commands = {
  'archlab.open': (ctx, args) => {
    return ctx.commands?.execute?.('shell.launchApp', { appId: 'nexus.archlab', args });
  },
};

export const terminal = {
  archlab: async (ctx, io) => {
    const { t } = ctx.i18n;
    const args = io.args || [];
    if (args.length === 0) {
      await ctx.commands?.execute?.('shell.launchApp', { appId: 'nexus.archlab' });
      return 0;
    }

    const sub = args[0].toLowerCase();
    if (sub === 'num') {
      const val = parseInt(args[1] || '42', 10);
      if (Number.isNaN(val)) {
        io.err('Usage: archlab num <val>\n');
        return 1;
      }
      const rep = formatInteger(val, 8);
      const orOverflow = (part, text) => (part.inRange ? text : t('numbers.overflow'));
      io.out(
        `${t('cli.integer', { value: String(val) })}\n` +
          `  Hex: ${rep.hex ?? t('numbers.overflow')}\n` +
          `  ${t('numbers.twosComp')}: ${orOverflow(rep.twosComplement, rep.twosComplement.binary)}\n` +
          `  ${t('numbers.signMag')}: ${orOverflow(rep.signMagnitude, rep.signMagnitude.binary)}\n` +
          `  ${t('numbers.onesComp')}: ${orOverflow(rep.onesComplement, rep.onesComplement.binary)}\n` +
          `  ${t('numbers.unsigned')}: ${orOverflow(rep.unsigned, rep.unsigned.value)}\n`,
      );
      return 0;
    }

    if (sub === 'ieee') {
      const val = parseFloat(args[1] || '0.15625');
      const ieee = encodeIEEE754(val, 'single');
      io.out(
        `${t('cli.ieee', { value: String(val) })}\n` +
          `  ${t('numbers.sign')}: ${ieee.signBit}\n` +
          `  ${t('numbers.exponent')}: ${ieee.expBits} (${parseInt(ieee.expBits, 2)} → ${ieee.expVal ?? '–'})\n` +
          `  ${t('numbers.mantissa')}: ${ieee.mantissaBits}\n` +
          `  ${t('numbers.formula')}: ${ieee.formula.replace('fraction', t('numbers.fraction'))}\n`,
      );
      return 0;
    }

    if (sub === 'cpu') {
      const preset = CPU_PRESETS[args[1] || 'counter'];
      if (!preset) {
        io.err(`Usage: archlab cpu <${Object.keys(CPU_PRESETS).join('|')}>\n`);
        return 1;
      }
      const cpu = new Nexus8Cpu();
      const bin = assembleNexus8(preset.code);
      cpu.memory.set(bin.binary);

      io.out(`${t('cli.running', { name: preset.name[ctx.i18n.locale] })}\n`);
      const runner = runCpu(cpu, 500);
      let step = runner.next();
      while (!step.done) {
        step = runner.next();
      }
      io.out(`${t('cli.finished', { cycles: cpu.cycles, output: cpu.output.join(', ') })}\n`);
      return 0;
    }

    io.err(`Usage: archlab [num <val> | ieee <float> | cpu <preset>]\n`);
    return 1;
  },
};
