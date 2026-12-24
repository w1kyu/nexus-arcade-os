// @ts-check
import { fileTimestamp } from '../../ui/dates.js';
import { h, icon } from '../../ui/dom.js';
import { recordedEnding } from '../../ui/media.js';
import { baseName } from '../../ui/paths.js';
import './styles.css';

function formatDuration(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

/** Starts or stops the recording in the newest window. @type {(() => unknown) | null} */
let toggleActive = null;

/** @type {import('../../kernel/types').AppModule['commands']} */
export const commands = {
  'screenrecorder.toggle': async (ctx) => {
    if (!toggleActive) await ctx.commands.execute('shell.launchApp', { appId: 'nexus.screenrecorder' });
    return toggleActive?.();
  },
};

/** @type {import('../../kernel/types').AppModule['terminal']} */
export const terminal = {
  screenrecord: async (ctx) => {
    await ctx.commands.execute('shell.launchApp', { appId: 'nexus.screenrecorder' });
    return 0;
  },
};

/**
 * Screen Recorder application.
 * @param {HTMLElement} container
 * @param {import('../../kernel/types').AppContext} ctx
 */
export async function mount(container, ctx) {
  let isRecording = false;
  let isPaused = false;
  let elapsedSec = 0;
  /** @type {ReturnType<typeof setInterval> | null} */
  let timerInterval = null;

  /** @type {MediaStream | null} */
  let displayStream = null;
  /** @type {MediaStream | null} */
  let micStream = null;
  /** Mixes the mic into the recording; closed when the recording stops. @type {AudioContext | null} */
  let mixer = null;
  /** @type {MediaRecorder | null} */
  let mediaRecorder = null;
  /** One save after the other: two at once would take the same free name. @type {Promise<unknown>} */
  let saving = Promise.resolve();
  let includeMic = false;

  const root = h('div', { class: 'nx-screenrecorder' });

  // Preview container
  const previewWrap = h('div', { class: 'nx-screenrecorder-preview-wrap' });
  const previewVideo = /** @type {HTMLVideoElement} */ (
    h('video', {
      class: 'nx-screenrecorder-video',
      style: 'display: none;', // empty until a recording runs
      autoplay: true,
      playsInline: true,
      muted: true,
    })
  );

  const placeholder = h(
    'div',
    { style: 'display: flex; flex-direction: column; align-items: center; gap: 12px; color: var(--nx-text-muted);' },
    icon('monitor', { size: 48 }),
    h('span', { text: ctx.i18n.t('recorder.ready') }),
  );

  const badge = h(
    'div',
    { class: 'nx-screenrecorder-badge', style: 'display: none;' },
    h('span', { class: 'nx-screenrecorder-badge-dot' }),
    h('span', { class: 'nx-screenrecorder-timer-text', text: 'REC 00:00' }),
  );

  previewWrap.append(placeholder, previewVideo, badge);

  // Controls Toolbar
  const toolbar = h('div', { class: 'nx-screenrecorder-toolbar' });

  const micCheckbox = h('input', {
    type: 'checkbox',
    id: 'nx-sr-mic',
    onchange: (e) => {
      includeMic = /** @type {HTMLInputElement} */ (e.target).checked;
    },
  });

  const micLabel = h(
    'label',
    { for: 'nx-sr-mic', style: 'display: flex; gap: 6px; align-items: center; font-size: 13px; cursor: pointer;' },
    micCheckbox,
    icon('mic', { size: 16 }),
    h('span', { text: ctx.i18n.t('recorder.mic') }),
  );

  const btnRecord = h(
    'button',
    {
      class: 'nx-btn is-primary',
      type: 'button',
      onclick: () => toggleScreenRecording(),
    },
    icon('video', { size: 18 }),
    h('span', { text: ctx.i18n.t('recorder.start') }),
  );

  const btnPause = h(
    'button',
    {
      class: 'nx-btn is-ghost',
      type: 'button',
      style: 'display: none;',
      onclick: () => togglePause(),
    },
    icon('pause', { size: 18 }),
    h('span', { text: ctx.i18n.t('recorder.pause') }),
  );

  toolbar.append(micLabel, btnPause, btnRecord);
  root.append(previewWrap, toolbar);

  async function toggleScreenRecording() {
    if (isRecording) {
      stopRecording();
    } else {
      await startRecording();
    }
  }

  /** Counts from the current time on. The clock gives the time, because a hidden tab slows timers down. */
  function runTimer() {
    const startedAt = performance.now() - elapsedSec * 1000;
    const show = () => {
      elapsedSec = (performance.now() - startedAt) / 1000;
      const timerText = badge.querySelector('.nx-screenrecorder-timer-text');
      if (timerText) timerText.textContent = `REC ${formatDuration(elapsedSec)}`;
    };
    show();
    // eslint-disable-next-line no-restricted-syntax -- stopRecording() clears it; unmount calls stopRecording()
    timerInterval = setInterval(show, 250);
  }

  /** True while a permission prompt is open, so a second click does not ask again. */
  let starting = false;

  /** Stops the streams of a start that the closed window no longer wants. */
  function releaseLateStart() {
    displayStream?.getTracks().forEach((t) => t.stop());
    micStream?.getTracks().forEach((t) => t.stop());
    displayStream = null;
    micStream = null;
    mixer?.close().catch(() => {});
    mixer = null;
  }

  async function startRecording() {
    if (starting) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
      ctx.notifications.show({
        title: ctx.i18n.t('messages.unsupported'),
        body: ctx.i18n.t('messages.unsupportedText'),
      });
      return;
    }

    starting = true;
    try {
      displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 30 } },
        audio: true,
      });
      // The window can close while the browser prompt is open: release the late stream.
      if (ctx.signal.aborted) return releaseLateStart();

      // Handle user clicking native "Stop sharing" button
      displayStream.getVideoTracks()[0].onended = () => {
        stopRecording();
      };

      let combinedStream = displayStream;

      if (includeMic) {
        try {
          micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
          const AudioContextClass = window.AudioContext || /** @type {any} */ (window).webkitAudioContext;
          if (AudioContextClass) {
            const actx = new AudioContextClass();
            mixer = actx;
            const dest = actx.createMediaStreamDestination();
            const micSource = actx.createMediaStreamSource(micStream);
            micSource.connect(dest);

            if (displayStream.getAudioTracks().length > 0) {
              const sysSource = actx.createMediaStreamSource(displayStream);
              sysSource.connect(dest);
            }

            combinedStream = new MediaStream([...displayStream.getVideoTracks(), ...dest.stream.getAudioTracks()]);
          }
        } catch (err) {
          // The recording goes on without the microphone, but not in silence.
          ctx.log.warn('Could not use the microphone', err);
          ctx.notifications.show({ title: ctx.i18n.t('app.title'), body: ctx.i18n.t('errors.noMic') });
        }
        if (ctx.signal.aborted) return releaseLateStart();
      }

      previewVideo.srcObject = displayStream;
      placeholder.style.display = 'none';
      previewVideo.style.display = 'block';

      // The data can arrive after the next recording has started: each one keeps its own.
      /** @type {Blob[]} */
      const recordedChunks = [];
      const vp9 = 'video/webm;codecs=vp9';
      // Without it the browser chooses: not every Safari can write WebM.
      mediaRecorder = new MediaRecorder(combinedStream, MediaRecorder.isTypeSupported(vp9) ? { mimeType: vp9 } : {});

      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) recordedChunks.push(e.data);
      };

      mediaRecorder.onstop = () => {
        const save = () => saveRecording(new Blob(recordedChunks, { type: recordedChunks[0]?.type || 'video/webm' }));
        saving = saving.then(save, save);
      };

      mediaRecorder.start(1000);
      isRecording = true;
      isPaused = false;
      elapsedSec = 0;

      btnRecord.classList.remove('is-primary');
      btnRecord.classList.add('is-danger');
      btnRecord.replaceChildren(icon('stop', { size: 18 }), h('span', { text: ctx.i18n.t('recorder.stop') }));
      btnPause.replaceChildren(icon('pause', { size: 18 }), h('span', { text: ctx.i18n.t('recorder.pause') }));
      btnPause.style.display = 'inline-flex';
      badge.style.display = 'flex';

      runTimer();
    } catch (err) {
      // The recorder may fail after the streams arrived: release them, or capture stays on.
      releaseLateStart();
      ctx.log.warn('Screen recording cancelled or failed', err);
      // Chromium gives the same error name when the user cancels and when the system blocks the browser.
      const { name, message = '' } = /** @type {any} */ (err) ?? {};
      if (name !== 'NotAllowedError' || message.includes('system')) {
        ctx.notifications.show({ title: ctx.i18n.t('app.title'), body: ctx.i18n.t('errors.failed') });
      }
    } finally {
      starting = false;
    }
  }

  function togglePause() {
    if (!mediaRecorder) return;
    if (!isPaused) {
      mediaRecorder.pause();
      isPaused = true;
      btnPause.replaceChildren(icon('play', { size: 18 }), h('span', { text: ctx.i18n.t('recorder.resume') }));
      if (timerInterval) clearInterval(timerInterval);
    } else {
      mediaRecorder.resume();
      isPaused = false;
      btnPause.replaceChildren(icon('pause', { size: 18 }), h('span', { text: ctx.i18n.t('recorder.pause') }));
      runTimer();
    }
  }

  function stopRecording() {
    if (mediaRecorder && isRecording) {
      mediaRecorder.stop();
      if (displayStream) displayStream.getTracks().forEach((t) => t.stop());
      if (micStream) micStream.getTracks().forEach((t) => t.stop());
      mixer?.close().catch(() => {});
      mixer = null;
      if (timerInterval) clearInterval(timerInterval);

      isRecording = false;
      isPaused = false;
      btnRecord.classList.remove('is-danger');
      btnRecord.classList.add('is-primary');
      btnRecord.replaceChildren(icon('video', { size: 18 }), h('span', { text: ctx.i18n.t('recorder.start') }));
      btnPause.style.display = 'none';
      badge.style.display = 'none';
      placeholder.style.display = 'flex';
      previewVideo.style.display = 'none';
    }
  }

  async function saveRecording(blob) {
    const name = `ScreenRecording_${fileTimestamp()}${recordedEnding(blob.type)}`;
    const path = await ctx.fs.uniquePath(`${ctx.fs.home}/Videos/${name}`);
    const filename = baseName(path);
    try {
      await ctx.fs.writeFile(path, blob, { createParents: true });
      ctx.notifications.show({
        title: ctx.i18n.t('messages.saved'),
        body: ctx.i18n.t('messages.savedTo', { name: filename }),
      });
    } catch (err) {
      ctx.log.warn('Could not save the recording', err);
      ctx.notifications.show({ title: ctx.i18n.t('dialog.saveFailed', { name: filename }) });
    }
  }

  // Also for the reload of an update: the browser asks before the recording is lost.
  addEventListener('beforeunload', (event) => isRecording && event.preventDefault(), { signal: ctx.signal });

  container.append(root);
  toggleActive = toggleScreenRecording;

  return {
    unmount() {
      if (toggleActive === toggleScreenRecording) toggleActive = null;
      stopRecording();
    },
  };
}
