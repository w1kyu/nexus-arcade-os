// @ts-check
import { fileTimestamp } from '../../ui/dates.js';
import { h, icon } from '../../ui/dom.js';
import { recordedEnding } from '../../ui/media.js';
import { baseName } from '../../ui/paths.js';
import './styles.css';

/** Takes a photo in the newest window. @type {(() => unknown) | null} */
let captureActive = null;

/** @type {import('../../kernel/types').AppModule['commands']} */
export const commands = {
  // Without a window there is no picture yet: the command opens the camera.
  'camera.capture': (ctx) => captureActive?.() ?? ctx.commands.execute('shell.launchApp', { appId: 'nexus.camera' }),
};

/** @type {import('../../kernel/types').AppModule['terminal']} */
export const terminal = {
  camera: async (ctx) => {
    await ctx.commands.execute('shell.launchApp', { appId: 'nexus.camera' });
    return 0;
  },
};

/**
 * Camera / Photo Booth application with live filters, burst, video clips, and QR detector.
 * @param {HTMLElement} container
 * @param {import('../../kernel/types').AppContext} ctx
 */
export async function mount(container, ctx) {
  /** @type {'photo' | 'video' | 'qr'} */
  let mode = 'photo';
  /** @type {(() => void) | null} */
  let endRecording = null;
  /** @type {Promise<MediaStream | null> | null} */
  let micRequest = null;
  let countdownSec = 0;
  let isBurst = false;
  /** @type {'normal' | 'grayscale' | 'sepia' | 'neon' | 'pixelate' | 'mirror' | 'thermal' | 'cyberpunk'} */
  let activeFilter = 'normal';

  /** @type {MediaStream | null} */
  let currentStream = null;
  let animId = 0;

  const root = h('div', { class: 'nx-camera' });

  // Camera viewport
  const viewWrap = h('div', { class: 'nx-camera-view-wrap' });
  const video = /** @type {HTMLVideoElement} */ (
    h('video', {
      class: 'nx-camera-video',
      autoplay: true,
      playsInline: true,
      muted: true,
    })
  );
  const canvas = /** @type {HTMLCanvasElement} */ (h('canvas', { class: 'nx-camera-canvas' }));
  const countdownEl = h('div', { class: 'nx-camera-countdown', style: 'display: none;' });
  const flashEl = h('div', { class: 'nx-camera-flash' });

  viewWrap.append(video, canvas, countdownEl, flashEl);

  // Keep the controls and the preview in place when the language changes.
  /** @param {string} value @param {string} key */
  function option(value, key) {
    return h('option', { value, dataset: { key } });
  }

  // Topbar options
  const topbar = h('div', { class: 'nx-camera-topbar' });

  const deviceSelect = h('select', { class: 'nx-select' });
  deviceSelect.onchange = () => {
    const devId = /** @type {HTMLSelectElement} */ (deviceSelect).value;
    startCamera(devId);
  };

  const timerSelect = h(
    'select',
    { class: 'nx-select' },
    option('0', 'timer.off'),
    option('3', 'timer.s3'),
    option('5', 'timer.s5'),
    option('10', 'timer.s10'),
  );

  const burstLabel = h('span');
  const burstBtn = h(
    'button',
    {
      class: 'nx-btn is-ghost',
      type: 'button',
      onclick: () => {
        isBurst = !isBurst;
        burstBtn.style.color = isBurst ? 'var(--accent)' : '';
      },
    },
    icon('cards', { size: 18 }),
    burstLabel,
  );

  const filterSelect = h(
    'select',
    {
      class: 'nx-select',
      onchange: (e) => {
        activeFilter = /** @type {any} */ (/** @type {HTMLSelectElement} */ (e.target).value);
      },
    },
    option('normal', 'filters.normal'),
    option('grayscale', 'filters.grayscale'),
    option('sepia', 'filters.sepia'),
    option('neon', 'filters.neon'),
    option('pixelate', 'filters.pixelate'),
    option('mirror', 'filters.mirror'),
    option('thermal', 'filters.thermal'),
    option('cyberpunk', 'filters.cyberpunk'),
  );

  topbar.append(deviceSelect, h('div', { style: 'display: flex; gap: 8px;' }, timerSelect, burstBtn, filterSelect));

  // Bottom Toolbar
  const toolbar = h('div', { class: 'nx-camera-toolbar' });

  const modePhotoBtn = h('button', {
    class: 'nx-btn is-ghost',
    type: 'button',
    style: 'color: var(--accent);',
    text: ctx.i18n.t('modes.photo'),
    onclick: () => setMode('photo'),
  });

  const modeVideoBtn = h('button', {
    class: 'nx-btn is-ghost',
    type: 'button',
    text: ctx.i18n.t('modes.video'),
    onclick: () => setMode('video'),
  });

  const modeQrBtn = h('button', {
    class: 'nx-btn is-ghost',
    type: 'button',
    text: ctx.i18n.t('modes.qr'),
    onclick: () => setMode('qr'),
  });

  const shutterBtn = h('button', {
    class: 'nx-camera-shutter',
    type: 'button',
    onclick: () => handleShutterClick(),
  });

  function translateControls() {
    deviceSelect.setAttribute('aria-label', ctx.i18n.t('controls.device'));
    timerSelect.setAttribute('aria-label', ctx.i18n.t('controls.timer'));
    filterSelect.setAttribute('aria-label', ctx.i18n.t('controls.filter'));
    burstBtn.title = ctx.i18n.t('controls.burstTitle');
    burstLabel.textContent = ctx.i18n.t('controls.burst');
    shutterBtn.title = ctx.i18n.t('controls.capture');
    for (const item of topbar.querySelectorAll('option[data-key]')) {
      const key = item.getAttribute('data-key');
      if (key) item.textContent = ctx.i18n.t(key, { n: Number(item.getAttribute('data-number')) });
    }
  }
  translateControls();
  ctx.i18n.onChange(() => {
    translateControls();
    modePhotoBtn.textContent = ctx.i18n.t('modes.photo');
    modeVideoBtn.textContent = ctx.i18n.t('modes.video');
    modeQrBtn.textContent = ctx.i18n.t('modes.qr');
  });

  toolbar.append(modePhotoBtn, shutterBtn, modeVideoBtn, modeQrBtn);
  root.append(topbar, viewWrap, toolbar);

  function setMode(newMode) {
    if (mode === 'video' && newMode !== mode) stopVideoRecording();
    mode = newMode;
    modePhotoBtn.style.color = mode === 'photo' ? 'var(--accent)' : '';
    modeVideoBtn.style.color = mode === 'video' ? 'var(--accent)' : '';
    modeQrBtn.style.color = mode === 'qr' ? 'var(--accent)' : '';

    lastCode = '';
    if (mode === 'qr' && !('BarcodeDetector' in window)) say('errors.noScanner');

    if (mode === 'video') {
      shutterBtn.classList.add('is-recording-mode');
    } else {
      shutterBtn.classList.remove('is-recording-mode');
    }
  }

  /** Shows a message of the app. @param {string} key */
  const say = (key) => ctx.notifications.show({ title: ctx.i18n.t('app.title'), body: ctx.i18n.t(key) });

  // Camera stream initialization
  /** Counts startCamera calls: only the newest request may keep its stream. */
  let startToken = 0;

  /** @param {MediaStream | null} stream */
  function stopStream(stream) {
    stream?.getTracks().forEach((track) => track.stop());
  }

  async function startCamera(deviceId = '') {
    const token = ++startToken;
    stopVideoRecording();
    stopStream(currentStream);
    currentStream = null;

    try {
      const constraints = {
        video: deviceId ? { deviceId: { exact: deviceId } } : { facingMode: 'user' },
      };
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      // The permission prompt can outlive the window, and a newer request can overtake this
      // one: a stream nobody shows any more is stopped at once, so the camera light goes off.
      if (ctx.signal.aborted || token !== startToken) {
        stopStream(stream);
        return;
      }
      currentStream = stream;
      const track = stream.getVideoTracks()[0];
      // The camera was unplugged: what is recorded so far is saved, and the last picture goes away.
      track.onended = () => {
        if (stream !== currentStream) return;
        stopVideoRecording();
        stopStream(stream);
        currentStream = video.srcObject = null;
        canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
        say('errors.unavailable');
      };
      video.srcObject = currentStream;
      await video.play();
      if (ctx.signal.aborted || token !== startToken) return;

      // Populate device list if not yet done
      const devices = await navigator.mediaDevices.enumerateDevices();
      if (ctx.signal.aborted || token !== startToken) return;
      const videoDevices = devices.filter((d) => d.kind === 'videoinput');
      deviceSelect.replaceChildren(
        ...videoDevices.map((d, i) =>
          h('option', {
            value: d.deviceId,
            text: d.label || ctx.i18n.t('controls.deviceName', { n: i + 1 }),
            dataset: d.label ? {} : { key: 'controls.deviceName', number: i + 1 },
          }),
        ),
      );
      deviceSelect.value = track.getSettings().deviceId ?? '';
    } catch (err) {
      ctx.log.warn('Could not start the camera', err);
      say(/** @type {any} */ (err)?.name === 'NotAllowedError' ? 'errors.denied' : 'errors.unavailable');
    }
  }

  // Canvas render loop applying live shader / filters
  function renderFrame() {
    const cctx = canvas.getContext('2d');
    if (cctx && video.videoWidth > 0) {
      if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
      }

      const w = canvas.width;
      const h = canvas.height;

      cctx.drawImage(video, 0, 0, w, h);

      if (activeFilter === 'grayscale') {
        const imgData = cctx.getImageData(0, 0, w, h);
        const data = imgData.data;
        for (let i = 0; i < data.length; i += 4) {
          const avg = data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
          data[i] = avg;
          data[i + 1] = avg;
          data[i + 2] = avg;
        }
        cctx.putImageData(imgData, 0, 0);
      } else if (activeFilter === 'sepia') {
        const imgData = cctx.getImageData(0, 0, w, h);
        const data = imgData.data;
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          data[i] = Math.min(255, r * 0.393 + g * 0.769 + b * 0.189);
          data[i + 1] = Math.min(255, r * 0.349 + g * 0.686 + b * 0.168);
          data[i + 2] = Math.min(255, r * 0.272 + g * 0.534 + b * 0.131);
        }
        cctx.putImageData(imgData, 0, 0);
      } else if (activeFilter === 'neon') {
        // Bright lines where a pixel differs from its right and lower neighbours.
        const data = cctx.getImageData(0, 0, w, h).data;
        const edges = cctx.createImageData(w, h);
        for (let i = 0; i < data.length; i += 4) {
          const green = data[i + 1];
          const edge = Math.abs(green - (data[i + 5] ?? green)) + Math.abs(green - (data[i + 4 * w + 1] ?? green));
          edges.data[i] = edge;
          edges.data[i + 1] = edge * 5;
          edges.data[i + 2] = edge * 6;
          edges.data[i + 3] = 255;
        }
        cctx.putImageData(edges, 0, 0);
      } else if (activeFilter === 'pixelate') {
        const size = 16;
        const subW = Math.max(1, Math.round(w / size));
        const subH = Math.max(1, Math.round(h / size));
        cctx.imageSmoothingEnabled = false;
        cctx.drawImage(canvas, 0, 0, subW, subH);
        cctx.drawImage(canvas, 0, 0, subW, subH, 0, 0, w, h);
        cctx.imageSmoothingEnabled = true;
      } else if (activeFilter === 'mirror') {
        cctx.drawImage(canvas, 0, 0, w / 2, h, 0, 0, w / 2, h);
        cctx.save();
        cctx.translate(w, 0);
        cctx.scale(-1, 1);
        cctx.drawImage(canvas, 0, 0, w / 2, h, 0, 0, w / 2, h);
        cctx.restore();
      } else if (activeFilter === 'thermal') {
        const imgData = cctx.getImageData(0, 0, w, h);
        const data = imgData.data;
        for (let i = 0; i < data.length; i += 4) {
          const val = (data[i] + data[i + 1] + data[i + 2]) / 3;
          // Map to thermal palette: Blue -> Green -> Red -> Yellow
          if (val < 64) {
            data[i] = 0;
            data[i + 1] = val * 4;
            data[i + 2] = 255;
          } else if (val < 128) {
            data[i] = 0;
            data[i + 1] = 255;
            data[i + 2] = 255 - (val - 64) * 4;
          } else if (val < 192) {
            data[i] = (val - 128) * 4;
            data[i + 1] = 255;
            data[i + 2] = 0;
          } else {
            data[i] = 255;
            data[i + 1] = 255 - (val - 192) * 4;
            data[i + 2] = (val - 192) * 2;
          }
        }
        cctx.putImageData(imgData, 0, 0);
      } else if (activeFilter === 'cyberpunk') {
        const imgData = cctx.getImageData(0, 0, w, h);
        const data = imgData.data;
        for (let i = 0; i < data.length; i += 4) {
          data[i] = Math.min(255, data[i] * 1.3 + 30); // Neon pink/magenta
          data[i + 2] = Math.min(255, data[i + 2] * 1.4 + 40); // Cyan/blue
        }
        cctx.putImageData(imgData, 0, 0);
      }
    }

    animId = requestAnimationFrame(renderFrame);
  }

  // Trigger flash
  function triggerFlash() {
    flashEl.classList.add('is-flashing');
    setTimeout(() => {
      flashEl.classList.remove('is-flashing');
    }, 120);
  }

  // Shutter action
  async function handleShutterClick() {
    if (mode === 'video') {
      await toggleVideoRecording();
      return;
    }
    if (countdownSec > 0) return;

    const timerVal = parseInt(/** @type {HTMLSelectElement} */ (timerSelect).value, 10);
    if (timerVal > 0) {
      countdownSec = timerVal;
      countdownEl.style.display = 'block';
      countdownEl.textContent = ctx.i18n.number(countdownSec);

      // ctx.timers ends the countdown with the window, so a closed Camera takes no photo.
      const stopCountdown = ctx.timers.setInterval(async () => {
        countdownSec--;
        if (countdownSec > 0) {
          countdownEl.textContent = ctx.i18n.number(countdownSec);
        } else {
          stopCountdown();
          countdownEl.style.display = 'none';
          await capturePhoto();
        }
      }, 1000);
    } else {
      await capturePhoto();
    }
  }

  /** Saves a picture or a clip under a free name and says how it went. @param {Blob} blob @param {string} path @param {string} title */
  async function saveCapture(blob, path, title) {
    try {
      // `unique` finds the free name and writes in one step: two clips that end together both stay.
      const file = await ctx.fs.writeFile(`${ctx.fs.home}/${path}`, blob, { createParents: true, unique: true });
      ctx.notifications.show({ title, body: ctx.i18n.t('messages.savedTo', { path: file.path }) });
    } catch (err) {
      ctx.log.warn('Could not save the capture', err);
      ctx.notifications.show({ title: ctx.i18n.t('dialog.saveFailed', { name: baseName(path) }) });
    }
  }

  async function capturePhoto() {
    // Without a camera picture there is nothing to save: try to start the camera again.
    if (!currentStream || !video.videoWidth) {
      await startCamera();
      if (currentStream && !video.videoWidth) say('errors.unavailable');
      return;
    }
    const numShots = isBurst ? 3 : 1;
    for (let s = 0; s < numShots; s++) {
      triggerFlash();
      const snapCanvas = document.createElement('canvas');
      snapCanvas.width = canvas.width;
      snapCanvas.height = canvas.height;
      const sctx = snapCanvas.getContext('2d');
      if (sctx) sctx.drawImage(canvas, 0, 0);

      snapCanvas.toBlob(
        (blob) => {
          if (blob)
            void saveCapture(
              blob,
              `Pictures/${ctx.i18n.t('files.photo')}_${fileTimestamp()}_${s + 1}.jpg`,
              ctx.i18n.t('messages.photo'),
            );
        },
        'image/jpeg',
        0.95,
      );

      if (numShots > 1) {
        await new Promise((r) => setTimeout(r, 350));
      }
    }
  }

  // The camera is shared with the preview. Only the microphone and the filtered
  // canvas stream belong to the recording, and must stop even before onstop runs.
  function stopVideoRecording() {
    micRequest = null;
    endRecording?.();
  }

  async function toggleVideoRecording() {
    if (micRequest || mode !== 'video') return;
    if (endRecording) return stopVideoRecording();
    const camera = currentStream;
    if (!camera) return startCamera();

    const request = navigator.mediaDevices.getUserMedia({ audio: true }).catch(() => null);
    micRequest = request;
    const mic = await request;
    if (request !== micRequest || ctx.signal.aborted) return stopStream(mic);
    micRequest = null;
    if (!mic) say('errors.noSound');

    /** @type {MediaStream | null} */
    let filtered = null;
    function release() {
      stopStream(mic);
      stopStream(filtered);
      endRecording = null;
      filterSelect.disabled = false;
      shutterBtn.classList.remove('is-recording');
    }

    try {
      // The canvas stands still in a hidden tab, so only use it for filters.
      if (activeFilter !== 'normal') filtered = canvas.captureStream(30);
      const recorder = new MediaRecorder(
        new MediaStream([...(filtered ?? camera).getVideoTracks(), ...(mic?.getAudioTracks() ?? [])]),
      );
      const stop = () => {
        try {
          if (recorder.state !== 'inactive') recorder.stop();
        } finally {
          if (endRecording === stop) release();
        }
      };
      // A previous clip may deliver its final data after the next one has started.
      /** @type {Blob[]} */
      const chunks = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      recorder.onstop = async () => {
        if (endRecording === stop) release();
        const type = chunks[0]?.type || 'video/webm';
        const path = `Videos/${ctx.i18n.t('files.video')}_${fileTimestamp()}${recordedEnding(type)}`;
        await saveCapture(new Blob(chunks, { type }), path, ctx.i18n.t('messages.video'));
      };
      recorder.start();
      endRecording = stop;
      filterSelect.disabled = true;
      shutterBtn.classList.add('is-recording');
    } catch (error) {
      release();
      ctx.log.warn('Could not start the recording', error);
      say('errors.recording');
    }
  }

  /** The code shown last, so that a code in view is shown once. */
  let lastCode = '';

  // QR / Barcode detection loop
  async function checkQrCode() {
    if (mode === 'qr' && 'BarcodeDetector' in window && canvas.width > 0) {
      try {
        const detector = new /** @type {any} */ (window).BarcodeDetector({ formats: ['qr_code', 'ean_13'] });
        const barcodes = await detector.detect(canvas);
        if (barcodes.length > 0) {
          const raw = barcodes[0].rawValue;
          if (raw === lastCode) return;
          lastCode = raw;
          ctx.notifications.show({ title: ctx.i18n.t('messages.qr'), body: raw });
        }
      } catch {
        /* ignore */
      }
    }
  }

  ctx.timers.setInterval(checkQrCode, 1500);

  startCamera();
  renderFrame();

  // Also for the reload of an update: the browser asks before the video is lost.
  addEventListener('beforeunload', (event) => endRecording && event.preventDefault(), { signal: ctx.signal });

  container.append(root);
  captureActive = capturePhoto;

  return {
    unmount() {
      if (captureActive === capturePhoto) captureActive = null;
      startToken++;
      stopVideoRecording();
      stopStream(currentStream);
      currentStream = null;
      if (animId) cancelAnimationFrame(animId);
    },
  };
}
