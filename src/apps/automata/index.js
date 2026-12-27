// @ts-check
import { escapeHtml, h, icon } from '../../ui/dom.js';
import {
  VisualizerEngine,
  exportPng,
  exportSvg,
  fitDrawing,
  pointerPlace,
  renderVisualizerControls,
} from '../../ui/visualizer/engine.js';
import { createLabDocument } from '../../ui/visualizer/lab-document.js';
import {
  EPSILON,
  batchTestWords,
  complementDfa,
  convertNfaToDfa,
  hasEpsilon,
  isDeterministic,
  minimizeDfa,
  regexToNfa,
  simulateWord,
  validateAutomaton,
} from './engine.js';
import { AUTOMATA_PRESETS } from './presets.js';
import './styles.css';

/** @type {import('../../kernel/types').AppModule['mount']} */
export async function mount(container, ctx, args) {
  const t = (/** @type {string} */ k, /** @type {Record<string, unknown>} */ v = {}) => ctx.i18n.t(k, v);

  const defaultPreset = AUTOMATA_PRESETS.div3;
  /** @type {import('./engine').Automaton} */
  let automaton = {
    isDfa: defaultPreset.isDfa,
    alphabet: [...defaultPreset.alphabet],
    states: defaultPreset.states.map((s) => ({ ...s })),
    transitions: defaultPreset.transitions.map((tr) => ({ ...tr })),
  };

  let activeTool = 'select'; // 'select' | 'addState' | 'addTransition' | 'toggleStart' | 'toggleFinal' | 'delete'
  let inputWord = '110';
  /** @type {Set<string>} */
  let activeStateIds = new Set();
  let simulationMessage = '';
  /** @type {Array<{ word: string, accepted: boolean }>} */
  let batchResults = [];

  const engine = new VisualizerEngine({
    defaultSpeed: 400,
    onStep: (step) => {
      if (step.activeStates) {
        activeStateIds = new Set(step.activeStates);
      }
      if (step.message) simulationMessage = t(step.message, step.vars);
      updateInfo();
      renderSvg();
    },
    onReset: () => {
      activeStateIds.clear();
      simulationMessage = '';
      updateInfo();
      renderSvg();
    },
  });

  const doc = createLabDocument(ctx, {
    suggestedName: () => 'automaton.csstate',
    get: () => automaton,
    set: (data) => {
      if (!Array.isArray(data?.states) || !Array.isArray(data.transitions)) return false;
      automaton = data;
      resetSimulation();
    },
  });

  // UI Setup
  const root = h('div', { class: 'nx-automata-app' });
  const header = h('div', { class: 'nx-automata-header' });
  const controlsRow = h('div', { class: 'nx-automata-controls-row' });

  // Preset select
  const presetSelect = h('select', { 'aria-label': t('controls.preset').replace(/:$/, ''), class: 'nx-input small' }, [
    h('option', { value: '', disabled: true, selected: true }, t('controls.preset')),
    ...Object.entries(AUTOMATA_PRESETS).map(([k, p]) =>
      h('option', { value: k }, p.name[ctx.i18n.locale === 'de' ? 'de' : 'en'] || p.name.en),
    ),
  ]);
  presetSelect.addEventListener('change', async () => {
    const p = AUTOMATA_PRESETS[presetSelect.value];
    presetSelect.selectedIndex = 0;
    if (p && (await doc.mayDiscard())) {
      automaton = {
        isDfa: p.isDfa,
        alphabet: [...p.alphabet],
        states: p.states.map((s) => ({ ...s })),
        transitions: p.transitions.map((tr) => ({ ...tr })),
      };
      resetSimulation();
      doc.markSaved();
    }
  });

  // Tool Mode Select
  const toolSelect = h('select', { 'aria-label': t('controls.tool').replace(/:$/, ''), class: 'nx-input small' }, [
    h('option', { value: 'select', selected: true }, t('controls.select')),
    h('option', { value: 'addState' }, t('controls.addState')),
    h('option', { value: 'addTransition' }, t('controls.addTransition')),
    h('option', { value: 'toggleStart' }, t('controls.toggleStart')),
    h('option', { value: 'toggleFinal' }, t('controls.toggleFinal')),
    h('option', { value: 'delete' }, t('controls.delete')),
  ]);
  toolSelect.addEventListener('change', () => {
    activeTool = toolSelect.value;
    transitionSourceStateId = null;
  });

  // Conversion Menu Select
  const convertSelect = h('select', { 'aria-label': t('controls.convert'), class: 'nx-input small' }, [
    h('option', { value: '', disabled: true, selected: true }, t('controls.convert')),
    h('option', { value: 'nfaToDfa' }, t('controls.nfaToDfa')),
    h('option', { value: 'minimize' }, t('controls.minimize')),
    h('option', { value: 'regexToNfa' }, t('controls.regexToNfa')),
    h('option', { value: 'complement' }, t('controls.complement')),
  ]);
  convertSelect.addEventListener('change', async () => {
    const val = convertSelect.value;
    try {
      if (val === 'nfaToDfa') {
        automaton = convertNfaToDfa(automaton);
      } else if (val === 'minimize') {
        automaton = minimizeDfa(automaton);
      } else if (val === 'regexToNfa') {
        const regex = await ctx.dialog.prompt(t('prompts.regex'), '(a|b)*abb');
        const nfa = regex && regexToNfa(regex.trim());
        if (nfa && (await doc.mayDiscard())) automaton = nfa;
      } else if (val === 'complement') {
        automaton = complementDfa(automaton);
      }
      resetSimulation();
    } catch (err) {
      await ctx.dialog.alert(t('prompts.conversionError', { error: t(err.message) }));
    }
    convertSelect.selectedIndex = 0;
  });

  // Batch Test Button
  const batchBtn = h('button', { class: 'nx-cs-btn' }, t('controls.batchTest'));
  batchBtn.addEventListener('click', async () => {
    const input = await ctx.dialog.prompt(t('prompts.words'), '0, 11, 110, 1001, 1010');
    if (input) {
      const words = input.split(/[\s,]+/).filter(Boolean);
      batchResults = batchTestWords(automaton, words);
      updateInfo();
    }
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
  exportPngBtn.addEventListener('click', () => doc.run(() => exportPng(svg, 'automaton.png', ctx.fs)));

  const exportSvgBtn = h('button', { class: 'nx-cs-btn', title: t('controls.exportSvg') }, icon('image', { size: 14 }));
  exportSvgBtn.addEventListener('click', () => doc.run(() => exportSvg(svg, 'automaton.svg', ctx.fs)));

  controlsRow.append(presetSelect, toolSelect, convertSelect, batchBtn, saveBtn, loadBtn, exportPngBtn, exportSvgBtn);
  header.append(controlsRow);

  // Simulation Bar
  const simBar = h('div', { class: 'nx-automata-sim-bar' });
  const wordLabel = h('span', { style: 'font-size:var(--text-xs);color:var(--text-2)' }, t('controls.word'));
  const wordInput = h('input', {
    'aria-label': t('controls.word').replace(/:$/, ''),
    type: 'text',
    class: 'nx-input small',
    value: inputWord,
    style: 'width:120px;font-family:var(--font-mono)',
  });
  wordInput.addEventListener('input', () => {
    inputWord = wordInput.value;
    engine.init(simulateWord, automaton, inputWord);
    engine.reset(); // the shown run belongs to the word before
  });

  const simBtn = h('button', { class: 'nx-cs-btn primary' }, t('controls.simulate'));
  simBtn.addEventListener('click', () => {
    engine.init(simulateWord, automaton, inputWord);
    engine.play();
  });

  simBar.append(wordLabel, wordInput, simBtn);

  // Engine controls
  const engineToolbar = renderVisualizerControls(engine, { locale: () => ctx.i18n.locale });

  // Main Canvas & Sidebar
  const main = h('div', { class: 'nx-automata-main nx-side-split' });
  const canvasWrap = h('div', { class: 'nx-automata-canvas-wrap' });
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'nx-automata-svg');
  canvasWrap.append(svg);

  const sidebar = h('div', { class: 'nx-automata-sidebar nx-side-panel' });
  const infoPanel = h('div', { class: 'nx-automata-panel' });
  infoPanel.append(h('h4', {}, t('info.title')));
  const infoContent = h('div');
  infoPanel.append(infoContent);

  sidebar.append(infoPanel);
  main.append(canvasWrap, sidebar);
  root.append(header, simBar, engineToolbar, main);
  container.append(root);

  let fitted = automaton;
  function resetSimulation() {
    activeStateIds.clear();
    simulationMessage = '';
    batchResults = batchTestWords(
      automaton,
      batchResults.map((r) => r.word),
    );
    engine.init(simulateWord, automaton, inputWord);
    updateInfo();
    renderSvg();
    if (fitted !== automaton) fitDrawing(svg, automaton.states); // another automaton, not an edit of this one
    fitted = automaton;
    doc.changed();
  }

  function updateInfo() {
    const val = validateAutomaton(automaton);

    let batchHtml = '';
    if (batchResults.length > 0) {
      const rows = batchResults.map(
        (r) =>
          `<tr><td>${escapeHtml(r.word) || 'ε'}</td><td><span class="${r.accepted ? 'nx-badge-accept' : 'nx-badge-reject'}">${r.accepted ? t('info.accepted') : t('info.rejected')}</span></td></tr>`,
      );
      batchHtml = `
        <h4 style="margin-top:12px;">${t('info.batchTitle')}</h4>
        <table class="nx-batch-table">
          <thead><tr><th>${t('info.word')}</th><th>${t('info.verdict')}</th></tr></thead>
          <tbody>${rows.join('')}</tbody>
        </table>
      `;
    }

    infoContent.innerHTML = `
      <div>${t('info.type')}: <strong>${isDeterministic(automaton) ? 'DFA' : hasEpsilon(automaton) ? t('info.nfa') : 'NFA'}</strong></div>
      <div>${t('info.states')}: <strong>${automaton.states.length}</strong></div>
      <div>${t('info.alphabet')}: <strong>{${escapeHtml(val.alphabet.join(', '))}}</strong></div>
      <div>${t('info.complete')}: <strong>${val.isCompleteDfa ? t('info.yes') : t('info.no')}</strong></div>
      ${simulationMessage ? `<div style="margin-top:8px;color:var(--accent)"><strong>${t('info.simulation')}:</strong><br>${escapeHtml(simulationMessage)}</div>` : ''}
      ${batchHtml}
    `;
  }

  // ─── SVG Rendering ───
  let draggedState = null;
  let transitionSourceStateId = null;

  function renderSvg() {
    svg.innerHTML = '';

    const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
    defs.innerHTML = `
      <marker id="aut-arrow" viewBox="0 0 10 10" refX="22" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
        <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--text-3)" />
      </marker>
      <marker id="aut-arrow-start" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
        <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--accent)" />
      </marker>
    `;
    svg.appendChild(defs);

    const stateMap = new Map(automaton.states.map((s) => [s.id, s]));

    // Draw Transitions: one arrow for all symbols between two states
    /** @type {Map<string, import('./engine').AutomatonTransition[]>} */
    const arrows = new Map();
    const arrowKey = (/** @type {string} */ from, /** @type {string} */ to) => JSON.stringify([from, to]);
    for (const tr of automaton.transitions) {
      const key = arrowKey(tr.from, tr.to);
      arrows.set(key, [...(arrows.get(key) ?? []), tr]);
    }
    for (const group of arrows.values()) {
      const tr = group[group.length - 1];
      const symbols = group.map((g) => g.symbol || EPSILON).join(', ');
      const u = stateMap.get(tr.from);
      const v = stateMap.get(tr.to);
      if (!u || !v) continue;
      const deletable = (/** @type {SVGElement} */ arrow) => {
        arrow.style.cursor = 'pointer';
        arrow.addEventListener('click', (ev) => {
          ev.stopPropagation();
          if (activeTool === 'delete') {
            automaton.transitions = automaton.transitions.filter((t) => t.id !== tr.id);
            resetSimulation();
          }
        });
      };

      if (u.id === v.id) {
        // Self-loop
        const loop = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        const x = u.x || 100;
        const y = u.y || 100;
        const d = `M ${x - 10} ${y - 18} C ${x - 25} ${y - 50}, ${x + 25} ${y - 50}, ${x + 10} ${y - 18}`;
        loop.setAttribute('d', d);
        loop.setAttribute('fill', 'none');
        loop.setAttribute('stroke', 'var(--text-3)');
        loop.setAttribute('stroke-width', '2');
        loop.setAttribute('marker-end', 'url(#aut-arrow)');
        deletable(loop);
        svg.appendChild(loop);

        const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        text.setAttribute('x', String(x));
        text.setAttribute('y', String(y - 52));
        text.setAttribute('text-anchor', 'middle');
        text.setAttribute('fill', 'var(--warning)');
        text.setAttribute('font-size', '12');
        text.setAttribute('font-weight', 'bold');
        text.textContent = symbols;
        svg.appendChild(text);
      } else {
        // Curve transition line
        let ux = u.x || 100;
        let uy = u.y || 100;
        let vx = v.x || 200;
        let vy = v.y || 100;
        // With an arrow back, each one moves to its own side, and its symbols with it.
        const length = Math.hypot(vx - ux, vy - uy) || 1;
        const side = arrows.has(arrowKey(v.id, u.id)) ? [(vy - uy) / length, (ux - vx) / length] : null;
        if (side) {
          ux += side[0] * 6;
          uy += side[1] * 6;
          vx += side[0] * 6;
          vy += side[1] * 6;
        }

        const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        line.setAttribute('x1', String(ux));
        line.setAttribute('y1', String(uy));
        line.setAttribute('x2', String(vx));
        line.setAttribute('y2', String(vy));
        line.setAttribute('stroke', 'var(--text-3)');
        line.setAttribute('stroke-width', '2');
        line.setAttribute('marker-end', 'url(#aut-arrow)');

        deletable(line);
        svg.appendChild(line);

        // Transition symbol
        const midX = (ux + vx) / 2 + (side ? side[0] * 12 : 0);
        const midY = (uy + vy) / 2 + (side ? side[1] * 12 + 4 : -6);
        const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        text.setAttribute('x', String(midX));
        text.setAttribute('y', String(midY));
        text.setAttribute('text-anchor', 'middle');
        text.setAttribute('fill', 'var(--warning)');
        text.setAttribute('font-size', '12');
        text.setAttribute('font-weight', 'bold');
        text.textContent = symbols;
        svg.appendChild(text);
      }
    }

    // Draw States
    for (const s of automaton.states) {
      const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      g.style.cursor = 'pointer';

      const x = s.x || 100;
      const y = s.y || 100;

      // Start state arrow
      if (s.isStart) {
        const startArrow = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        startArrow.setAttribute('x1', String(x - 45));
        startArrow.setAttribute('y1', String(y));
        startArrow.setAttribute('x2', String(x - 22));
        startArrow.setAttribute('y2', String(y));
        startArrow.setAttribute('stroke', 'var(--accent)');
        startArrow.setAttribute('stroke-width', '2.5');
        startArrow.setAttribute('marker-end', 'url(#aut-arrow-start)');
        svg.appendChild(startArrow);
      }

      // Outer circle
      const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      circle.setAttribute('cx', String(x));
      circle.setAttribute('cy', String(y));
      circle.setAttribute('r', '22');

      const isActive = activeStateIds.has(s.id);
      circle.setAttribute('fill', isActive ? 'var(--accent-soft)' : 'var(--surface-2)');
      circle.setAttribute('stroke', isActive ? 'var(--warning)' : 'var(--accent)');
      circle.setAttribute('stroke-width', isActive ? '3.5' : '2');
      g.appendChild(circle);

      // Inner circle for Accepting (final) state
      if (s.isAccepting) {
        const innerCircle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        innerCircle.setAttribute('cx', String(x));
        innerCircle.setAttribute('cy', String(y));
        innerCircle.setAttribute('r', '17');
        innerCircle.setAttribute('fill', 'none');
        innerCircle.setAttribute('stroke', isActive ? 'var(--warning)' : 'var(--accent)');
        innerCircle.setAttribute('stroke-width', '1.5');
        g.appendChild(innerCircle);
      }

      // Label
      const label = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      label.setAttribute('x', String(x));
      label.setAttribute('y', String(y + 4));
      label.setAttribute('text-anchor', 'middle');
      label.setAttribute('fill', 'var(--text-1)');
      label.setAttribute('font-size', '11');
      label.setAttribute('font-weight', 'bold');
      label.textContent = s.label || s.id;
      g.appendChild(label);

      // Event listeners
      g.addEventListener('pointerdown', async (ev) => {
        ev.stopPropagation();
        if (activeTool === 'select') {
          draggedState = s;
        } else if (activeTool === 'delete') {
          automaton.states = automaton.states.filter((st) => st.id !== s.id);
          automaton.transitions = automaton.transitions.filter((t) => t.from !== s.id && t.to !== s.id);
          resetSimulation();
        } else if (activeTool === 'toggleStart') {
          const isStart = !s.isStart;
          for (const st of automaton.states) st.isStart = false; // an automaton has one start state
          s.isStart = isStart;
          resetSimulation();
        } else if (activeTool === 'toggleFinal') {
          s.isAccepting = !s.isAccepting;
          resetSimulation();
        } else if (activeTool === 'addTransition') {
          if (!transitionSourceStateId) {
            transitionSourceStateId = s.id;
            circle.setAttribute('stroke', 'var(--warning)');
          } else {
            ev.preventDefault(); // the press must not take the focus from the dialog
            const sym = await ctx.dialog.prompt(t('prompts.symbol'), '0');
            if (sym !== null) {
              const from = transitionSourceStateId;
              // "0,1" or "01" is one transition for each symbol
              for (const symbol of sym.replaceAll('eps', EPSILON).replace(/[\s,]+/g, '') || EPSILON) {
                if (automaton.transitions.some((tr) => tr.from === from && tr.to === s.id && tr.symbol === symbol))
                  continue;
                automaton.transitions.push({ id: `tr_${Date.now()}_${symbol}`, from, to: s.id, symbol });
              }
              transitionSourceStateId = null;
              resetSimulation();
            } else {
              transitionSourceStateId = null;
              renderSvg();
            }
          }
        }
      });

      svg.appendChild(g);
    }
  }

  svg.addEventListener('pointermove', (e) => {
    if (draggedState && activeTool === 'select') {
      const { x, y } = pointerPlace(svg, e);
      Object.assign(draggedState, { x, y });
      renderSvg();
    }
  });

  window.addEventListener(
    'pointerup',
    () => {
      if (draggedState) doc.changed();
      draggedState = null;
    },
    { signal: ctx.signal },
  );

  svg.addEventListener('click', (e) => {
    if (activeTool === 'addState') {
      const { x, y } = pointerPlace(svg, e);
      let number = automaton.states.length;
      while (automaton.states.some((s) => s.id === `q${number}`)) number++;
      const id = `q${number}`;
      automaton.states.push({ id, label: id, isStart: false, isAccepting: false, x, y });
      resetSimulation();
    }
  });

  resetSimulation();
  doc.restore(args?.restoredState);
  ctx.window?.onResize(() => fitDrawing(svg, automaton.states)); // the first call comes at once

  return { canClose: doc.mayDiscard, saveState: doc.saveState, unmount: () => engine.pause() };
}

export const commands = {
  'automata.open': (ctx, args) => {
    return ctx.commands?.execute?.('shell.launchApp', { appId: 'nexus.automata', args });
  },
};

export const terminal = {
  automata: async (ctx, io) => {
    const args = io.args || [];
    if (args.length === 0) {
      await ctx.commands?.execute?.('shell.launchApp', { appId: 'nexus.automata' });
      return 0;
    }

    const presetKey = Object.keys(AUTOMATA_PRESETS).find((k) => k.toLowerCase() === args[0].toLowerCase());
    const word = args[1] ?? '110';
    const preset = AUTOMATA_PRESETS[presetKey];
    if (!preset) {
      io.err(`Usage: automata [${Object.keys(AUTOMATA_PRESETS).join('|')}] [word]\n`);
      return 1;
    }

    io.out(`${ctx.i18n.t('cli.simulating', { word, name: preset.name[ctx.i18n.locale] })}\n`);
    const gen = simulateWord(
      {
        isDfa: preset.isDfa,
        alphabet: preset.alphabet,
        states: preset.states,
        transitions: preset.transitions,
      },
      word,
    );

    let step = gen.next();
    while (!step.done) {
      if (step.value?.message) io.out(`  ${ctx.i18n.t(step.value.message, step.value.vars)}\n`);
      step = gen.next();
    }

    return 0;
  },
};
