// @ts-check
import { checkDocument, followFile } from '../../ui/document.js';
import { h, icon } from '../../ui/dom.js';
import { resolvePath } from '../../ui/paths.js';
import { BEAT_PRESETS } from './presets.js';
import { BeatScheduler } from './scheduler.js';
import './styles.css';
import { DRUM_NAMES } from './synth-drums.js';
import { audioBufferToWav } from '../../ui/wav.js';

/** Starts or stops the beat of the newest window. @type {(() => unknown) | null} */
let active = null;

/** @type {import('../../kernel/types').AppModule['commands']} */
export const commands = {
  'beatlab.toggle': (ctx) => (active ? active() : ctx.commands.execute('shell.launchApp', { appId: 'nexus.beatlab' })),
};

/** @type {import('../../kernel/types').AppModule['terminal']} */
export const terminal = {
  beatlab: async (ctx, io) => {
    const args = io.args[0] ? { path: resolvePath(io.args[0], io.cwd, ctx.fs.home) } : {};
    await ctx.commands.execute('shell.launchApp', { appId: 'nexus.beatlab', args });
    return 0;
  },
};

/**
 * Beat Lab Drum Sequencer Application.
 * @param {HTMLElement} container
 * @param {import('../../kernel/types').AppContext} ctx
 * @param {import('../../kernel/types').LaunchArgs} [args]
 */
export async function mount(container, ctx, args = {}) {
  let AudioCtxClass = window.AudioContext || /** @type {any} */ (window).webkitAudioContext;
  let audioCtx = AudioCtxClass ? new AudioCtxClass() : null;
  let dest = audioCtx ? audioCtx.destination : null;

  const scheduler = new BeatScheduler(audioCtx, dest, (step, _patternKey) => {
    highlightStep(step);
  });

  // Load default preset (Synthwave Arcade)
  const defaultPreset = BEAT_PRESETS['synthwave-arcade'];
  scheduler.bpm = defaultPreset.bpm;
  scheduler.swing = defaultPreset.swing;
  scheduler.patterns.A = JSON.parse(JSON.stringify(defaultPreset.pattern));

  const restored = args.restoredState;
  /** The project file that Save writes. @type {string | null} */
  let currentPath = null;
  let isDirty = false;
  const markDirty = () => {
    isDirty = true;
    ctx.window?.stateChanged();
  };
  const file = followFile(ctx, {
    restored,
    path: () => currentPath,
    isDirty: () => isDirty,
    askReplace: (name) => ctx.i18n.t('confirmChanged', { name }),
    moved: (path) => {
      currentPath = path;
      ctx.window?.stateChanged();
    },
    removed: markDirty,
    reload: async (path) => {
      if (!(await openProject(path))) markDirty(); // the old version is in no file now
      renderMatrix();
    },
  });

  const root = h('div', { class: 'nx-beatlab' });

  // Topbar
  const topbar = h('header', { class: 'nx-beatlab-topbar' });

  const btnPlay = h(
    'button',
    {
      class: 'nx-btn is-primary',
      type: 'button',
      onclick: () => togglePlay(),
    },
    icon('play', { size: 18 }),
    h('span', { text: ctx.i18n.t('controls.play') }),
  );

  const bpmLabel = h('span', {
    style: 'font-variant-numeric: tabular-nums; font-size: 13px;',
    text: `${scheduler.bpm} BPM`,
  });
  const bpmSlider = h('input', {
    'aria-label': ctx.i18n.t('controls.tempo'),
    class: 'nx-slider',
    type: 'range',
    min: '50',
    max: '200',
    value: String(scheduler.bpm),
    style: 'width: 90px;',
    oninput: (e) => {
      scheduler.bpm = parseInt(/** @type {HTMLInputElement} */ (e.target).value, 10);
      bpmLabel.textContent = `${scheduler.bpm} BPM`;
      markDirty();
    },
  });

  const swingLabel = h('span', {
    style: 'font-variant-numeric: tabular-nums; font-size: 13px;',
    text: `${scheduler.swing}% Swing`,
  });
  const swingSlider = h('input', {
    'aria-label': ctx.i18n.t('controls.swing'),
    class: 'nx-slider',
    type: 'range',
    min: '0',
    max: '70',
    value: String(scheduler.swing),
    style: 'width: 80px;',
    oninput: (e) => {
      scheduler.swing = parseInt(/** @type {HTMLInputElement} */ (e.target).value, 10);
      swingLabel.textContent = `${scheduler.swing}% Swing`;
      markDirty();
    },
  });

  // Pattern A, B, C, D selector
  const patternSelect = h(
    'select',
    {
      'aria-label': ctx.i18n.t('controls.pattern'),
      class: 'nx-select',
      style: 'width: 100px;',
      onchange: (e) => {
        scheduler.currentPatternKey = /** @type {HTMLSelectElement} */ (e.target).value;
        renderMatrix();
      },
    },
    h('option', { value: 'A', text: 'Pattern A' }),
    h('option', { value: 'B', text: 'Pattern B' }),
    h('option', { value: 'C', text: 'Pattern C' }),
    h('option', { value: 'D', text: 'Pattern D' }),
  );

  // Preset selector
  let chosenPreset = 'synthwave-arcade';
  const presetSelect = h(
    'select',
    {
      'aria-label': ctx.i18n.t('controls.kit'),
      class: 'nx-select',
      style: 'width: 130px;',
      onchange: async () => {
        const pKey = presetSelect.value;
        const p = BEAT_PRESETS[pKey];
        // Another preset or an empty pattern is no work of the user.
        const current = scheduler.patterns[scheduler.currentPatternKey];
        const isOwn =
          Object.values(current).some((steps) => steps.some(Boolean)) &&
          !Object.values(BEAT_PRESETS).some((preset) => JSON.stringify(preset.pattern) === JSON.stringify(current));
        if (isDirty && isOwn && !(await ctx.dialog.confirm(ctx.i18n.t('confirmUnsaved')))) {
          presetSelect.value = chosenPreset;
          return;
        }
        chosenPreset = pKey;
        if (p) {
          scheduler.bpm = p.bpm;
          scheduler.swing = p.swing;
          scheduler.patterns[scheduler.currentPatternKey] = JSON.parse(JSON.stringify(p.pattern));
          bpmSlider.value = String(p.bpm);
          bpmLabel.textContent = `${p.bpm} BPM`;
          swingSlider.value = String(p.swing);
          swingLabel.textContent = `${p.swing}% Swing`;
          renderMatrix();
          markDirty();
        }
      },
    },
    h('option', { value: 'synthwave-arcade', text: 'Synthwave' }),
    h('option', { value: '808-trap', text: '808 Trap' }),
    h('option', { value: '909-techno', text: '909 Techno' }),
    h('option', { value: 'lofi-groove', text: 'Lo-Fi Hip Hop' }),
  );

  const btnExportWav = h(
    'button',
    {
      class: 'nx-btn is-ghost',
      type: 'button',
      onclick: () => exportSongAsWav(),
    },
    icon('download', { size: 16 }),
    h('span', { text: ctx.i18n.t('controls.exportWav') }),
  );

  const btnSaveProject = h(
    'button',
    {
      class: 'nx-btn is-ghost',
      type: 'button',
      onclick: () => saveProject(),
    },
    icon('hard-drive', { size: 16 }),
    h('span', { text: ctx.i18n.t('controls.save') }),
  );

  topbar.append(
    h(
      'div',
      { style: 'display: flex; flex-wrap: wrap; gap: 12px; align-items: center;' },
      btnPlay,
      bpmSlider,
      bpmLabel,
      swingSlider,
      swingLabel,
    ),
    h(
      'div',
      { style: 'display: flex; flex-wrap: wrap; gap: 8px; align-items: center;' },
      patternSelect,
      presetSelect,
      btnSaveProject,
      btnExportWav,
    ),
  );

  // Matrix sequencer grid
  const main = h('main', { class: 'nx-beatlab-main nx-beatlab-grid' });
  root.append(topbar, main);

  async function togglePlay() {
    if (audioCtx && audioCtx.state === 'suspended') {
      try {
        await audioCtx.resume();
      } catch {
        /* ignore */
      }
    }
    if (scheduler.isPlaying) {
      scheduler.stop();
      btnPlay.replaceChildren(icon('play', { size: 18 }), h('span', { text: ctx.i18n.t('controls.play') }));
      clearStepHighlights();
    } else {
      scheduler.start();
      btnPlay.replaceChildren(icon('stop', { size: 18 }), h('span', { text: ctx.i18n.t('controls.stop') }));
    }
  }

  function clearStepHighlights() {
    const steps = main.querySelectorAll('.nx-beatlab-step');
    steps.forEach((s) => s.classList.remove('is-current'));
  }

  function highlightStep(stepIndex) {
    clearStepHighlights();
    const currentSteps = main.querySelectorAll(`.nx-beatlab-step[data-step="${stepIndex}"]`);
    currentSteps.forEach((s) => s.classList.add('is-current'));
  }

  // Render 8 drum tracks x 16 steps
  function renderMatrix() {
    const curPattern = scheduler.patterns[scheduler.currentPatternKey] || scheduler.patterns.A;

    main.replaceChildren(
      ...DRUM_NAMES.map((track) => {
        const cfg = scheduler.trackConfig[track];
        const steps = curPattern[track] || new Array(16).fill(0);

        // Mute & Solo buttons
        const btnMute = h('button', {
          class: `nx-beatlab-ms${cfg.mute ? ' is-active-mute' : ''}`,
          type: 'button',
          text: 'M',
          title: ctx.i18n.t('controls.mute'),
          onclick: () => {
            cfg.mute = !cfg.mute;
            btnMute.classList.toggle('is-active-mute', cfg.mute);
            markDirty();
          },
        });

        const btnSolo = h('button', {
          class: `nx-beatlab-ms${cfg.solo ? ' is-active-solo' : ''}`,
          type: 'button',
          text: 'S',
          title: ctx.i18n.t('controls.solo'),
          onclick: () => {
            cfg.solo = !cfg.solo;
            btnSolo.classList.toggle('is-active-solo', cfg.solo);
            markDirty();
          },
        });

        const trackTitle = track.charAt(0).toUpperCase() + track.slice(1);
        const info = h(
          'div',
          { class: 'nx-beatlab-track-info' },
          h('span', { text: trackTitle }),
          h('div', { class: 'nx-beatlab-track-btns' }, btnMute, btnSolo),
        );

        const stepsRow = h(
          'div',
          { class: 'nx-beatlab-steps' },
          ...steps.map((vel, sIdx) => {
            const isBeatStart = sIdx % 4 === 0;
            const stepBtn = h('div', {
              class: `nx-beatlab-step${isBeatStart ? ' is-beat-start' : ''}${vel > 0 ? ' is-active' : ''}`,
              dataset: { step: String(sIdx) },
              title: ctx.i18n.t('controls.step', { n: sIdx + 1, track }),
              onclick: () => {
                const newVel = steps[sIdx] > 0 ? 0 : 0.85;
                steps[sIdx] = newVel;
                stepBtn.classList.toggle('is-active', newVel > 0);
                markDirty();
              },
            });
            return stepBtn;
          }),
        );

        return h('div', { class: 'nx-beatlab-row nx-beatlab-track' }, info, stepsRow);
      }),
    );
  }

  // Export song as WAV
  async function exportSongAsWav() {
    const filename = `Beat_${Date.now()}.wav`;
    try {
      ctx.notifications.show({ title: ctx.i18n.t('messages.exporting'), body: ctx.i18n.t('messages.rendering') });
      const renderedBuffer = await scheduler.renderOffline(4);
      const wavBlob = audioBufferToWav(renderedBuffer);

      const targetPath = `${ctx.fs.home}/Music/${filename}`;
      await ctx.fs.writeFile(targetPath, wavBlob, { createParents: true });

      // Trigger download
      const a = document.createElement('a');
      a.href = URL.createObjectURL(wavBlob);
      a.download = filename;
      a.click();

      ctx.notifications.show({
        title: ctx.i18n.t('messages.exported'),
        body: ctx.i18n.t('messages.exportedTo', { path: targetPath }),
      });
    } catch (err) {
      ctx.log.warn('Could not export the song', err);
      void ctx.dialog.alert(ctx.i18n.t('saveFailed', { name: filename }));
    }
  }

  // Save project .nbeat
  const projectData = () => ({
    bpm: scheduler.bpm,
    swing: scheduler.swing,
    patterns: scheduler.patterns,
    songChain: scheduler.songChain,
    trackConfig: scheduler.trackConfig,
  });

  async function saveProject() {
    const path = currentPath ?? `${ctx.fs.home}/Music/Project_${Date.now()}.nbeat`;
    const filename = path.split('/').pop();
    try {
      if (!(await file.mayWrite(path))) return;
      const jsonStr = JSON.stringify(projectData(), null, 2);
      await file.write(path, jsonStr, { createParents: true, mime: 'application/json' });
      currentPath = path;
      isDirty = JSON.stringify(projectData(), null, 2) !== jsonStr;
      ctx.window?.stateChanged();
      ctx.notifications.show({ title: ctx.i18n.t('messages.saved'), body: ctx.i18n.t('messages.savedTo', { path }) });
    } catch (err) {
      ctx.log.warn('Could not save the project', err);
      void ctx.dialog.alert(ctx.i18n.t('saveFailed', { name: filename }));
    }
  }

  /** @param {any} data */
  function showProject(data) {
    for (const track of DRUM_NAMES) {
      for (const [key, pattern] of Object.entries(scheduler.patterns)) {
        const steps = data.patterns[key]?.[track];
        pattern[track] = Array.isArray(steps) ? steps : Array(16).fill(0);
      }
      Object.assign(scheduler.trackConfig[track], data.trackConfig?.[track]);
    }
    scheduler.songChain = data.songChain ?? scheduler.songChain;
    // Through the sliders, because they keep the values in range.
    bpmSlider.value = String(data.bpm);
    swingSlider.value = String(data.swing);
    for (const slider of [bpmSlider, swingSlider]) slider.dispatchEvent(new Event('input'));
  }

  /** @param {string} path @returns {Promise<boolean>} false if it cannot be opened */
  async function openProject(path) {
    try {
      const text = checkDocument(await file.read(path), 'patterns');
      if (text.trim()) showProject(JSON.parse(text));
      currentPath = path;
      isDirty = false;
      return true;
    } catch (error) {
      ctx.log.warn('Could not open the project', error);
      void ctx.dialog.alert(ctx.i18n.t('openFailed', { name: path.split('/').pop() }));
      return false;
    }
  }

  const path = /** @type {string | undefined} */ (args.intent?.path ?? args.path);
  if (restored?.project) {
    showProject(restored.project);
    currentPath = restored.path ?? null;
    isDirty = restored.dirty === true;
    // Without unsaved work the file counts. If it is gone, the work is only here.
    if (currentPath && !isDirty && !(await openProject(currentPath))) markDirty();
  } else if (path) await openProject(path);
  renderMatrix();

  container.append(root);
  active = togglePlay;

  return {
    canClose: async () => !isDirty || ctx.dialog.confirm(ctx.i18n.t('confirmUnsaved')),
    saveState: () => ({ project: projectData(), path: currentPath, dirty: isDirty, fileMark: file.mark() }),
    unmount() {
      if (active === togglePlay) active = null;
      scheduler.stop();
      if (audioCtx) audioCtx.close();
    },
  };
}
