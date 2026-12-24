// @ts-check
import { fileTimestamp } from '../../ui/dates.js';
import { h, icon } from '../../ui/dom.js';
import { createDrafts } from '../../ui/drafts.js';
import { createAppFrame } from '../../ui/frame/app-frame.js';
import { findDuration, recordedEnding } from '../../ui/media.js';
import { baseName } from '../../ui/paths.js';
import { audioBufferToWav } from '../../ui/wav.js';
import './styles.css';

function formatRecorderTime(sec) {
  if (isNaN(sec) || sec < 0) return '00:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const ms = Math.floor((sec % 1) * 10);
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}.${ms}`;
}

/** A reload loses at most this much of a running recording. */
const PART_MS = 2000;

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
  const drafts = createDrafts(ctx);
  /** Records the same stream in parts, which are stored until the whole file is saved. @type {MediaRecorder | null} */
  let partRecorder = null;
  /** The running recording: its key in the drafts, when it started, its length, how many parts it has, and if the whole file is stored. */
  let running = { recording: '', started: 0, seconds: 0, parts: 0, saved: false };
  /** Resolves when the last recording is stored. */
  let finished = Promise.resolve();
  /** One save after the other: two at once would take the same free name. @type {Promise<unknown>} */
  let saving = Promise.resolve();
  /** @type {AudioContext | null} */
  let audioCtx = null;
  /** @type {AnalyserNode | null} */
  let analyser = null;

  /** @type {ReturnType<typeof setInterval> | null} */
  let timerInterval = null;
  let animFrameId = 0;

  /** The marked seconds of the running recording. @type {number[]} */
  let bookmarks = [];

  /** @type {Array<{ id: string, name: string, path: string, blob: Blob, duration: number, date: number, bookmarks: number[] }>} */
  let recordings = [];
  let selectedRecordingIndex = -1;

  // Playback audio element
  const player = typeof Audio !== 'undefined' ? new Audio() : null;
  if (player) findDuration(player);
  let playbackSpeed = 1.0;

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

  const bookmarkRow = h('div', { style: 'display: flex; flex-wrap: wrap; gap: 8px; justify-content: center;' });

  playbackPanel.append(playbackProgress, playbackTime, bookmarkRow, playbackControls);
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

  /** Counts from the current time on. A hidden tab slows timers down, so the clock gives the time. */
  function runTimer() {
    const startedAt = performance.now() - running.seconds * 1000;
    // eslint-disable-next-line no-restricted-syntax -- stopRecording() clears it; unmount calls stopRecording()
    timerInterval = setInterval(() => {
      running.seconds = (performance.now() - startedAt) / 1000;
      timerLabel.textContent = formatRecorderTime(running.seconds);
    }, 100);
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
      player?.pause();
      audioCtx = new (window.AudioContext || /** @type {any} */ (window).webkitAudioContext)();
      const source = audioCtx.createMediaStreamSource(mediaStream);
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);

      mediaRecorder = new MediaRecorder(mediaStream);
      // The data can arrive after the next recording has started: each one keeps its own.
      /** @type {Blob[]} */
      const audioChunks = [];
      /** @type {number[]} */
      const marks = (bookmarks = []);

      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunks.push(e.data);
      };

      const current = (running = {
        recording: crypto.randomUUID(),
        started: Date.now(),
        seconds: 0,
        parts: 0,
        saved: false,
      });
      finished = new Promise((resolve) => {
        /** @type {MediaRecorder} */ (mediaRecorder).onstop = async () => {
          const type = audioChunks[0]?.type || 'audio/webm';
          const audioBlob = new Blob(audioChunks, { type });
          const path = `${recordingsDir}/Recording_${fileTimestamp()}${recordedEnding(type)}`;
          const save = () => saveRecording(audioBlob, path, current.seconds, marks);
          const saved = saving.then(save, save);
          saving = saved;
          current.saved = await saved;
          // If it could not be saved, the next start tries again with the parts.
          if (current.saved) await dropParts(current.recording, current.parts);
          resolve();
        };
      });

      // Without parts: only then the browser writes the length into the file.
      mediaRecorder.start();
      keepParts(mediaStream, current);
      state = 'recording';
      timerLabel.classList.add('is-recording');

      btnRecord.classList.add('is-active');
      btnPause.replaceChildren(icon('pause', { size: 22 }));
      btnPause.style.display = 'inline-flex';
      btnStop.style.display = 'inline-flex';
      btnBookmark.style.display = 'inline-flex';
      playbackPanel.style.display = 'none';

      runTimer();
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

  /** @param {MediaStream} stream @param {typeof running} current */
  function keepParts(stream, current) {
    try {
      const recorder = (partRecorder = new MediaRecorder(stream));
      recorder.ondataavailable = async ({ data }) => {
        if (!data.size) return;
        const n = current.parts++;
        const bytes = new Uint8Array(await data.arrayBuffer());
        if (current.saved) return; // it was still being read while the file was saved
        drafts.set(`${current.recording}:${n}`, () => ({ ...current, n, bytes, type: data.type }));
      };
      recorder.start(PART_MS);
    } catch (error) {
      partRecorder = null;
      ctx.log.warn('This recording cannot be kept over a reload', error);
    }
  }

  /** The first part goes first: without it the others are not a recording. */
  async function dropParts(/** @type {string} */ recording, /** @type {number} */ count) {
    for (let n = 0; n < count; n++) await drafts.drop(`${recording}:${n}`);
    await drafts.drop(`${recording}:marks`);
  }

  /** Saves the recordings that a reload or a closed browser tab interrupted. */
  async function recover() {
    /** @type {Map<string, any[]>} */
    const recordings = new Map();
    for (const part of (await drafts.list()).left) {
      recordings.set(part.recording, [...(recordings.get(part.recording) ?? []), part]);
    }
    for (const [recording, all] of recordings) {
      const marks = all.find((part) => part.marks)?.marks ?? [];
      const parts = all.filter((part) => part.bytes).sort((a, b) => a.n - b.n);
      let saved = true;
      if (parts[0]?.n === 0) {
        const type = parts[0].type || 'audio/webm';
        const blob = new Blob(
          parts.map((part) => part.bytes),
          { type },
        );
        const path = `${recordingsDir}/Recording_${fileTimestamp(new Date(parts[0].started))}${recordedEnding(type)}`;
        saved = await saveRecording(blob, path, 0, marks, ctx.i18n.t('messages.recovered'));
      }
      if (saved) await dropParts(recording, (parts.at(-1)?.n ?? -1) + 1);
    }
  }

  function pauseRecording() {
    if (state === 'recording' && mediaRecorder) {
      mediaRecorder.pause();
      partRecorder?.pause();
      state = 'paused';
      btnPause.replaceChildren(icon('play', { size: 22 }));
      if (timerInterval) clearInterval(timerInterval);
    } else if (state === 'paused' && mediaRecorder) {
      mediaRecorder.resume();
      partRecorder?.resume();
      state = 'recording';
      btnPause.replaceChildren(icon('pause', { size: 22 }));
      runTimer();
    }
  }

  function stopRecording() {
    if (mediaRecorder && state !== 'idle') {
      mediaRecorder.stop();
      if (partRecorder) {
        partRecorder.ondataavailable = null; // the whole file has the rest
        if (partRecorder.state !== 'inactive') partRecorder.stop();
        partRecorder = null;
      }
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
    bookmarks.push(running.seconds);
    const [{ recording }, marks] = [running, bookmarks];
    drafts.set(`${recording}:marks`, () => ({ recording, marks }));
    ctx.notifications.show({
      title: ctx.i18n.t('messages.bookmark'),
      body: ctx.i18n.t('messages.bookmarkAt', { time: formatRecorderTime(running.seconds) }),
    });
  };

  // Save recording to VFS /Music/Recordings
  /**
   * The bookmarks are stored with the file, so they stay when it gets another name.
   * @param {Blob} blob @param {string} wantedPath @param {number} duration @param {number[]} marks
   * @param {string} [message] @returns {Promise<boolean>} true if it is stored
   */
  async function saveRecording(blob, wantedPath, duration, marks, message = ctx.i18n.t('messages.saved')) {
    const path = await ctx.fs.uniquePath(wantedPath);
    const filename = baseName(path);
    let saved = true;
    try {
      await ctx.fs.writeFile(path, blob, { createParents: true, meta: { bookmarks: marks } });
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
      duration,
      date: Date.now(),
      bookmarks: marks,
    });
    // The new recording is first in the list: the selected one moves down.
    if (selectedRecordingIndex >= 0) selectedRecordingIndex++;

    renderRecordingsList();
    ctx.notifications.show(
      saved
        ? { title: message, body: ctx.i18n.t('messages.savedTo', { path }) }
        : { title: ctx.i18n.t('dialog.saveFailed', { name: filename }) },
    );
    return saved;
  }

  // Scan existing recordings in /Music/Recordings
  async function scanVfsRecordings() {
    try {
      const entries = await ctx.fs.list(recordingsDir);
      /** Older recordings have their bookmarks here, by path. @type {Record<string, number[]>} */
      const marks = (await ctx.storage.kv.get('bookmarks')) ?? {};
      for (const entry of entries) {
        if (entry.type === 'file' && /\.(webm|wav|ogg|m4a|mp3)$/i.test(entry.name)) {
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
              bookmarks: entry.meta?.bookmarks ?? marks[path] ?? [],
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
    bookmarkRow.replaceChildren(
      ...rec.bookmarks.map((time) =>
        h(
          'button',
          { class: 'nx-btn is-ghost', type: 'button', onclick: () => (player.currentTime = time) },
          icon('bookmark', { size: 14 }),
          formatRecorderTime(time),
        ),
      ),
    );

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

  /** The sound of a recording, or null (after a message) if the file is damaged. */
  async function decode(rec) {
    try {
      return await new OfflineAudioContext(1, 1, 48000).decodeAudioData(await rec.blob.arrayBuffer());
    } catch (error) {
      ctx.log.warn('Could not read the recording', error);
      void ctx.dialog.alert(ctx.i18n.t('dialog.openFailed', { name: rec.name }));
      return null;
    }
  }

  const withoutExtension = (name) => name.replace(/\.[^.]+$/, '');

  btnDownload.onclick = async () => {
    if (selectedRecordingIndex < 0) return;
    const rec = recordings[selectedRecordingIndex];
    const audio = await decode(rec);
    if (!audio) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(audioBufferToWav(audio));
    a.download = `${withoutExtension(rec.name)}.wav`;
    a.click();
    // The download has started with the click; the URL is not needed after it.
    setTimeout(() => URL.revokeObjectURL(a.href), 0);
  };

  // Trim keeps the recording and saves the part as a new one.
  btnTrim.onclick = async () => {
    if (selectedRecordingIndex < 0) return;
    const rec = recordings[selectedRecordingIndex];
    const audio = await decode(rec);
    if (!audio) return;
    const dur = audio.duration;
    const startStr = await ctx.dialog.prompt(ctx.i18n.t('recorder.trimStart'), '0');
    if (startStr === null) return;
    const endStr = await ctx.dialog.prompt(
      ctx.i18n.t('recorder.trimEnd', { max: dur.toFixed(1) }),
      String(dur.toFixed(1)),
    );
    if (endStr === null) return;

    const [start, end] = [startStr, endStr].map((text) =>
      Math.round(Math.min(dur, Math.max(0, parseFloat(text.replace(',', '.')))) * audio.sampleRate),
    );
    if (!(end > start)) {
      void ctx.dialog.alert(ctx.i18n.t('dialog.trimInvalid'));
      return;
    }
    const part = new AudioBuffer({
      numberOfChannels: audio.numberOfChannels,
      length: end - start,
      sampleRate: audio.sampleRate,
    });
    for (let c = 0; c < audio.numberOfChannels; c++) {
      part.copyToChannel(audio.getChannelData(c).subarray(start, end), c);
    }
    const from = start / audio.sampleRate;
    await saveRecording(
      audioBufferToWav(part),
      `${recordingsDir}/${withoutExtension(rec.name)}_trim.wav`,
      part.duration,
      rec.bookmarks.filter((time) => time >= from && time <= from + part.duration).map((time) => time - from),
    );
  };

  setTimeout(() => {
    canvas.width = canvas.clientWidth || 600;
    canvas.height = canvas.clientHeight || 140;
    drawLiveWaveform();
  }, 50);

  void scanVfsRecordings()
    // Two browser tabs that start together must not both save it.
    .then(() => navigator.locks?.request('nexus.recorder-recovery', recover))
    .catch((error) => ctx.log.warn('Could not recover a recording', error));

  container.append(root);
  toggleActive = toggle;

  return {
    unmount() {
      if (toggleActive === toggle) toggleActive = null;
      stopRecording();
      void finished.then(() => drafts.close()); // until then nobody else may take the parts
      if (player) player.pause();
      if (playerUrl) URL.revokeObjectURL(playerUrl);
      if (animFrameId) cancelAnimationFrame(animFrameId);
    },
  };
}
