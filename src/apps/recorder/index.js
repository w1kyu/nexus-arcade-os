// @ts-check
import { fileTimestamp } from '../../ui/dates.js';
import { h, icon } from '../../ui/dom.js';
import { createAppFrame } from '../../ui/frame/app-frame.js';
import { findDuration } from '../../ui/media.js';
import { baseName } from '../../ui/paths.js';
import './styles.css';

function formatRecorderTime(sec) {
  if (isNaN(sec) || sec < 0) return '00:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const ms = Math.floor((sec % 1) * 10);
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}.${ms}`;
}

/** Starts or stops the recording in the newest window. @type {(() => unknown) | null} */
let toggleActive = null;

/** @type {import('../../kernel/types').AppModule['commands']} */
export const commands = {
  'recorder.toggle': async (ctx) => {
    if (!toggleActive) await ctx.commands.execute('shell.launchApp', { appId: 'nexus.recorder' });
    return toggleActive?.();
  },
};

/** @type {import('../../kernel/types').AppModule['terminal']} */
export const terminal = {
  record: async (ctx) => {
    await ctx.commands.execute('shell.launchApp', { appId: 'nexus.recorder' });
    return 0;
  },
};

/**
 * Voice Recorder Application.
 * @param {HTMLElement} container
 * @param {import('../../kernel/types').AppContext} ctx
 */
export async function mount(container, ctx) {
  const recordingsDir = `${ctx.fs.home}/Music/Recordings`;
  const t = (key, fallback) => ctx.i18n.t(key, fallback);

  /** @type {'idle' | 'recording' | 'paused' | 'playback'} */
  let state = 'idle';

  /** @type {MediaStream | null} */
  let mediaStream = null;
  /** @type {MediaRecorder | null} */
  let mediaRecorder = null;
  /** @type {Blob[]} */
  let audioChunks = [];
  /** @type {AudioContext | null} */
  let audioCtx = null;
  /** @type {AnalyserNode | null} */
  let analyser = null;

  let elapsedSec = 0;
  /** @type {ReturnType<typeof setInterval> | null} */
  let timerInterval = null;
  let animFrameId = 0;

  /** @type {Array<{ time: number, label: string }>} */
  let bookmarks = [];

  /** @type {Array<{ id: string, name: string, path: string, blob: Blob, duration: number, date: number, tags: string[] }>} */
  let recordings = [];
  let selectedRecordingIndex = -1;

  // Playback audio element
  const player = typeof Audio !== 'undefined' ? new Audio() : null;
  if (player) findDuration(player);
  let playbackSpeed = 1.0;

  // Trimming state
  let trimStart = 0;
  let trimEnd = 0;

  const root = h('div', { class: 'nx-recorder' });

  // Main recording section
  const main = h('main', { class: 'nx-recorder-main' });
  const timerLabel = h('div', { class: 'nx-recorder-timer', text: '00:00.0' });

  const canvas = /** @type {HTMLCanvasElement} */ (h('canvas', { class: 'nx-recorder-waveform-canvas' }));
  const controlsRow = h('div', { class: 'nx-recorder-controls' });

  const btnRecord = h(
    'button',
    { class: 'nx-recorder-record', type: 'button', title: ctx.i18n.t('recorder.record') },
    icon('mic', { size: 28 }),
  );
  const btnPause = h(
    'button',
    { class: 'nx-btn is-ghost', type: 'button', title: ctx.i18n.t('recorder.pause'), style: 'display: none;' },
    icon('pause', { size: 22 }),
  );
  const btnStop = h(
    'button',
    { class: 'nx-btn is-ghost', type: 'button', title: ctx.i18n.t('recorder.stop'), style: 'display: none;' },
    icon('stop', { size: 22 }),
  );
  const btnBookmark = h(
    'button',
    { class: 'nx-btn is-ghost', type: 'button', title: ctx.i18n.t('recorder.addBookmark'), style: 'display: none;' },
    icon('bookmark', { size: 20 }),
    h('span', { text: ctx.i18n.t('recorder.bookmark') }),
  );

  controlsRow.append(btnPause, btnRecord, btnStop, btnBookmark);

  // Playback & Trimming Section
  const playbackPanel = h('div', { class: 'nx-recorder-trim-panel', style: 'display: none;' });
  const playbackProgress = h('input', { class: 'nx-slider', type: 'range', min: '0', max: '100', value: '0' });
  const playbackTime = h('span', {
    style: 'font-size: 12px; color: var(--nx-text-muted); text-align: center;',
    text: '00:00 / 00:00',
  });

  const speedSelect = h(
    'select',
    {
      class: 'nx-select',
      style: 'width: 72px;',
      onchange: (e) => {
        playbackSpeed = parseFloat(/** @type {HTMLSelectElement} */ (e.target).value);
        if (player) player.playbackRate = playbackSpeed;
      },
    },
    h('option', { value: '0.5', text: '0.5x' }),
    h('option', { value: '0.75', text: '0.75x' }),
    h('option', { value: '1.0', text: '1.0x', selected: true }),
    h('option', { value: '1.25', text: '1.25x' }),
    h('option', { value: '1.5', text: '1.5x' }),
    h('option', { value: '2.0', text: '2.0x' }),
  );

  const btnTrim = h('button', { class: 'nx-btn is-ghost', type: 'button', text: ctx.i18n.t('recorder.trim') });
  const btnDownload = h('button', { class: 'nx-btn is-ghost', type: 'button', text: ctx.i18n.t('recorder.download') });

  const playbackControls = h(
    'div',
    { style: 'display: flex; gap: 8px; justify-content: center; align-items: center;' },
    speedSelect,
    btnTrim,
    btnDownload,
  );

  playbackPanel.append(playbackProgress, playbackTime, playbackControls);
  main.append(timerLabel, canvas, controlsRow, playbackPanel);

  // Sidebar Recordings List
  const sidebar = h('aside', { class: 'nx-recorder-sidebar' });
  const sidebarHeader = h('div', {
    class: 'nx-recorder-sidebar-header',
    text: t('recorder.recordings', 'Saved Recordings'),
  });
  const listEl = h('div', { class: 'nx-recorder-list' });
  sidebar.append(sidebarHeader, listEl);

  // App frame (phase 14.5): the recordings list is the inspector; it stacks under the recorder in
  // narrow windows and on phones.
  const frame = createAppFrame({
    label: t('app.title'),
    locale: () => ctx.i18n.locale,
    content: main,
    inspector: sidebar,
    bare: true,
  });
  root.append(frame.root);

  // Canvas visualizer loop
  function drawLiveWaveform() {
    const cctx = canvas.getContext('2d');
    if (!cctx) return;
    const w = canvas.width;
    const h = canvas.height;
    cctx.clearRect(0, 0, w, h);

    if (state === 'recording' && analyser) {
      const data = new Uint8Array(analyser.frequencyBinCount);
      analyser.getByteTimeDomainData(data);

      cctx.lineWidth = 2.5;
      cctx.strokeStyle = '#ef4444';
      cctx.beginPath();

      const sliceWidth = w / data.length;
      let x = 0;

      for (let i = 0; i < data.length; i++) {
        const v = data[i] / 128.0;
        const y = (v * h) / 2;
        if (i === 0) cctx.moveTo(x, y);
        else cctx.lineTo(x, y);
        x += sliceWidth;
      }
      cctx.stroke();
    } else {
      // Idle straight line
      cctx.lineWidth = 1.5;
      cctx.strokeStyle = '#334155';
      cctx.beginPath();
      cctx.moveTo(0, h / 2);
      cctx.lineTo(w, h / 2);
      cctx.stroke();
    }

    animFrameId = requestAnimationFrame(drawLiveWaveform);
  }

  // Recording controls
  /** True while the microphone prompt is open, so a second click does not ask again. */
  let starting = false;
  async function startRecording() {
    if (starting) return;
    starting = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      // The window can close while the permission prompt is open: release the late stream.
      if (ctx.signal.aborted) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      mediaStream = stream;
      audioCtx = new (window.AudioContext || /** @type {any} */ (window).webkitAudioContext)();
      const source = audioCtx.createMediaStreamSource(mediaStream);
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);

      mediaRecorder = new MediaRecorder(mediaStream);
      audioChunks = [];
      bookmarks = [];

      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunks.push(e.data);
      };

      mediaRecorder.onstop = async () => {
        const mimeType = mediaRecorder?.mimeType || 'audio/webm';
        const audioBlob = new Blob(audioChunks, { type: mimeType });
        await saveRecording(audioBlob);
      };

      mediaRecorder.start(250);
      state = 'recording';
      elapsedSec = 0;
      timerLabel.classList.add('is-recording');

      btnRecord.classList.add('is-active');
      btnPause.replaceChildren(icon('pause', { size: 22 }));
      btnPause.style.display = 'inline-flex';
      btnStop.style.display = 'inline-flex';
      btnBookmark.style.display = 'inline-flex';
      playbackPanel.style.display = 'none';

      // eslint-disable-next-line no-restricted-syntax -- stopRecording() clears it; unmount calls stopRecording()
      timerInterval = setInterval(() => {
        elapsedSec += 0.1;
        timerLabel.textContent = formatRecorderTime(elapsedSec);
      }, 100);
    } catch (err) {
      // The recorder may fail after the microphone stream arrived: release it, or the mic stays on.
      mediaStream?.getTracks().forEach((track) => track.stop());
      mediaStream = null;
      audioCtx?.close().catch(() => {});
      audioCtx = null;
      mediaRecorder = null;
      console.warn('Microphone permission error:', err);
      ctx.notifications.show({ title: ctx.i18n.t('messages.micError'), body: ctx.i18n.t('messages.noMic') });
    } finally {
      starting = false;
    }
  }

  function pauseRecording() {
    if (state === 'recording' && mediaRecorder) {
      mediaRecorder.pause();
      state = 'paused';
      btnPause.replaceChildren(icon('play', { size: 22 }));
      if (timerInterval) clearInterval(timerInterval);
    } else if (state === 'paused' && mediaRecorder) {
      mediaRecorder.resume();
      state = 'recording';
      btnPause.replaceChildren(icon('pause', { size: 22 }));
      // eslint-disable-next-line no-restricted-syntax -- stopRecording() clears it; unmount calls stopRecording()
      timerInterval = setInterval(() => {
        elapsedSec += 0.1;
        timerLabel.textContent = formatRecorderTime(elapsedSec);
      }, 100);
    }
  }

  function stopRecording() {
    if (mediaRecorder && state !== 'idle') {
      mediaRecorder.stop();
      if (mediaStream) {
        mediaStream.getTracks().forEach((track) => track.stop());
      }
      if (audioCtx) audioCtx.close();
      if (timerInterval) clearInterval(timerInterval);

      state = 'idle';
      timerLabel.classList.remove('is-recording');
      btnRecord.classList.remove('is-active');
      btnPause.style.display = 'none';
      btnStop.style.display = 'none';
      btnBookmark.style.display = 'none';
    }
  }

  const toggle = () => (state === 'idle' ? startRecording() : stopRecording());
  btnRecord.onclick = toggle;
  btnPause.onclick = () => pauseRecording();
  btnStop.onclick = () => stopRecording();

  btnBookmark.onclick = () => {
    bookmarks.push({
      time: elapsedSec,
      label: ctx.i18n.t('messages.bookmarkLabel', { time: formatRecorderTime(elapsedSec) }),
    });
    ctx.notifications.show({
      title: ctx.i18n.t('messages.bookmark'),
      body: ctx.i18n.t('messages.bookmarkAt', { time: formatRecorderTime(elapsedSec) }),
    });
  };

  // Save recording to VFS /Music/Recordings
  async function saveRecording(blob) {
    const path = await ctx.fs.uniquePath(`${recordingsDir}/Recording_${fileTimestamp()}.webm`);
    const filename = baseName(path);
    let saved = true;
    try {
      await ctx.fs.writeFile(path, blob, { createParents: true });
    } catch (error) {
      // The recording stays in the list, so it can still be downloaded.
      ctx.log.warn('Could not save the recording', error);
      saved = false;
    }

    recordings.unshift({
      id: path,
      name: filename,
      path,
      blob,
      duration: elapsedSec,
      date: Date.now(),
      tags: [],
    });

    renderRecordingsList();
    ctx.notifications.show(
      saved
        ? { title: ctx.i18n.t('messages.saved'), body: ctx.i18n.t('messages.savedTo', { path }) }
        : { title: ctx.i18n.t('dialog.saveFailed', { name: filename }) },
    );
  }

  // Scan existing recordings in /Music/Recordings
  async function scanVfsRecordings() {
    try {
      const entries = await ctx.fs.list(recordingsDir);
      for (const entry of entries) {
        if (entry.type === 'file' && /\.(webm|wav|ogg|mp3)$/i.test(entry.name)) {
          const path = entry.path;
          if (!recordings.some((r) => r.path === path)) {
            const blob = /** @type {Blob} */ (await ctx.fs.readFile(path, { as: 'blob' }));
            recordings.push({
              id: path,
              name: entry.name,
              path,
              blob,
              duration: 0,
              date: entry.modified,
              tags: [],
            });
          }
        }
      }
      recordings.sort((a, b) => b.date - a.date);
      renderRecordingsList();
    } catch {
      /* /Music/Recordings empty */
    }
  }

  function renderRecordingsList() {
    if (recordings.length === 0) {
      listEl.replaceChildren(
        h('div', {
          style: 'padding: 20px; text-align: center; color: var(--nx-text-muted); font-size: 12px;',
          text: ctx.i18n.t('recorder.empty'),
        }),
      );
      return;
    }

    listEl.replaceChildren(
      ...recordings.map((rec, idx) =>
        h(
          'div',
          {
            class: `nx-recorder-item${idx === selectedRecordingIndex ? ' is-selected' : ''}`,
            onclick: () => selectRecording(idx),
          },
          h('span', { class: 'nx-recorder-item-title', text: rec.name }),
          h(
            'div',
            { class: 'nx-recorder-item-meta' },
            h('span', {
              text: rec.duration ? formatRecorderTime(rec.duration) : `${(rec.blob.size / 1024).toFixed(0)} KB`,
            }),
            h('span', { text: new Date(rec.date).toLocaleDateString() }),
          ),
        ),
      ),
    );
  }

  /** Object URL the player plays; released on the next selection and on close. @type {string | null} */
  let playerUrl = null;

  function selectRecording(index) {
    if (index < 0 || index >= recordings.length || !player) return;
    selectedRecordingIndex = index;
    renderRecordingsList();
    const rec = recordings[index];
    if (playerUrl) URL.revokeObjectURL(playerUrl);
    const url = (playerUrl = URL.createObjectURL(rec.blob));
    player.src = url;
    player.playbackRate = playbackSpeed;

    playbackPanel.style.display = 'flex';
    trimStart = 0;
    trimEnd = rec.duration || 10;

    player.play().catch(() => {});
  }

  if (player) {
    player.addEventListener('timeupdate', () => {
      const cur = player.currentTime;
      const dur = player.duration || 0;
      if (dur > 0) {
        playbackProgress.value = String((cur / dur) * 100);
        playbackTime.textContent = `${formatRecorderTime(cur)} / ${formatRecorderTime(dur)}`;
      }
    });
  }

  playbackProgress.oninput = (e) => {
    if (!player || !player.duration) return;
    const pct = parseFloat(/** @type {HTMLInputElement} */ (e.target).value) / 100;
    player.currentTime = pct * player.duration;
  };

  btnDownload.onclick = () => {
    if (selectedRecordingIndex < 0) return;
    const rec = recordings[selectedRecordingIndex];
    const a = document.createElement('a');
    a.href = URL.createObjectURL(rec.blob);
    a.download = rec.name;
    a.click();
    // The download has started with the click; the URL is not needed after it.
    setTimeout(() => URL.revokeObjectURL(a.href), 0);
  };

  btnTrim.onclick = async () => {
    if (selectedRecordingIndex < 0 || !player) return;
    const rec = recordings[selectedRecordingIndex];
    const dur = player.duration || rec.duration;
    const startStr = await ctx.dialog.prompt(ctx.i18n.t('recorder.trimStart'), '0');
    if (startStr === null) return;
    const endStr = await ctx.dialog.prompt(
      ctx.i18n.t('recorder.trimEnd', { max: dur.toFixed(1) }),
      String(dur.toFixed(1)),
    );
    if (endStr === null) return;

    trimStart = Math.max(0, parseFloat(startStr));
    trimEnd = Math.min(dur, parseFloat(endStr));

    ctx.notifications.show({
      title: ctx.i18n.t('messages.trim'),
      body: ctx.i18n.t('messages.trimText', { from: trimStart, to: trimEnd }),
    });
  };

  setTimeout(() => {
    canvas.width = canvas.clientWidth || 600;
    canvas.height = canvas.clientHeight || 140;
    drawLiveWaveform();
  }, 50);

  scanVfsRecordings();

  container.append(root);
  toggleActive = toggle;

  return {
    unmount() {
      if (toggleActive === toggle) toggleActive = null;
      stopRecording();
      if (player) player.pause();
      if (playerUrl) URL.revokeObjectURL(playerUrl);
      if (animFrameId) cancelAnimationFrame(animFrameId);
    },
  };
}
