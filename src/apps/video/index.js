// @ts-check
import { emptyState } from '../../ui/components.js';
import { button, h, icon } from '../../ui/dom.js';
import { readUtf8 } from '../../ui/document.js';
import { findDuration } from '../../ui/media.js';
import { resolvePath } from '../../ui/paths.js';
import './styles.css';
import { parseSubtitles } from './subtitles.js';

/** The files of the Videos folder that are videos. */
const VIDEO_FILE = /\.(mp4|m4v|webm|ogv|mkv|mov)$/i;

function formatVideoTime(sec) {
  if (isNaN(sec) || sec < 0) return '0:00';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  if (h > 0) {
    return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  }
  return `${m}:${s.toString().padStart(2, '0')}`;
}

/** The controls of the newest window. @type {{ toggle: () => void, screenshot: () => unknown } | null} */
let active = null;

const launch = (/** @type {any} */ ctx, args = {}) =>
  ctx.commands.execute('shell.launchApp', { appId: 'nexus.video', args });

/** @type {import('../../kernel/types').AppModule['commands']} */
export const commands = {
  'video.toggle': (ctx) => (active ? active.toggle() : launch(ctx)),
  'video.screenshot': (ctx) => (active ? active.screenshot() : launch(ctx)),
};

/** @type {import('../../kernel/types').AppModule['terminal']} */
export const terminal = {
  video: async (ctx, io) => {
    await launch(ctx, io.args[0] ? { path: resolvePath(io.args[0], io.cwd, ctx.fs.home) } : {});
    return 0;
  },
};

/**
 * Video Player Application.
 * @param {HTMLElement} hostElement
 * @param {import('../../kernel/types').AppContext} ctx
 */
export async function mount(hostElement, ctx, args = {}) {
  const t = (key, fallback) => ctx.i18n.t(key, fallback);

  /** @type {Array<{ id: string, name: string, url: string, path?: string, blob?: Blob }>} */
  let playlist = [];
  let currentVideoIndex = -1;
  let isPlaying = false;
  /** @type {Array<import('./subtitles').SubtitleCue>} */
  let subtitleCues = [];
  let subtitleOffset = 0;
  let subtitleSize = 18;
  let subtitleColor = '#ffffff';

  // A-B loop state
  /** @type {number | null} */
  let loopA = null;
  /** @type {number | null} */
  let loopB = null;

  // Saved resume positions
  /** @type {Record<string, number>} */
  let resumePositions = {};
  try {
    const saved = await ctx.storage.kv.get('positions');
    if (saved) resumePositions = saved;
  } catch {
    /* storage optional */
  }

  const root = h('div', { class: 'nx-video' });

  // Main video container
  const container = h('div', { class: 'nx-video-container' });
  const video = /** @type {HTMLVideoElement} */ (
    h('video', {
      class: 'nx-video-element',
      playsInline: true,
      crossOrigin: 'anonymous',
    })
  );

  findDuration(video);

  // Hidden preview video for scrubber hover previews
  const previewVideo = /** @type {HTMLVideoElement} */ (
    h('video', {
      playsInline: true,
      muted: true,
      crossOrigin: 'anonymous',
      style: 'display: none;',
    })
  );

  const previewCanvas = /** @type {HTMLCanvasElement} */ (h('canvas', { class: 'nx-video-preview-canvas' }));
  const previewTime = h('span', { class: 'nx-video-preview-time', text: '0:00' });
  const scrubberPreview = h(
    'div',
    { class: 'nx-video-scrubber-preview', style: 'display: none;' },
    previewCanvas,
    previewTime,
  );

  // Subtitle overlay
  const subtitleText = h('div', { class: 'nx-video-subtitle-cue', style: 'display: none;' });
  const subtitleOverlay = h('div', { class: 'nx-video-subtitle-overlay' }, subtitleText);

  // Controls overlay
  const controls = h('div', { class: 'nx-video-controls' });
  /** @type {ReturnType<typeof setTimeout> | null} */
  let hideControlsTimer = null;

  function showControls() {
    controls.classList.remove('is-hidden');
    if (hideControlsTimer) clearTimeout(hideControlsTimer);
    if (isPlaying) {
      hideControlsTimer = setTimeout(() => {
        controls.classList.add('is-hidden');
      }, 3500);
    }
  }

  container.onmousemove = () => showControls();
  container.onclick = (e) => {
    // If clicking directly on video, toggle play
    if (e.target === video || e.target === container) {
      togglePlay();
    }
  };

  // Timeline
  const progressBar = h('input', {
    class: 'nx-slider',
    type: 'range',
    min: '0',
    max: '100',
    value: '0',
    style: 'flex: 1;',
    'aria-label': t('controls.seek'),
  });

  const timeLabel = h('span', { class: 'nx-video-time', text: '0:00 / 0:00' });
  const timelineRow = h('div', { class: 'nx-video-timeline-row' }, progressBar, timeLabel, scrubberPreview);

  // Control buttons
  const btnPlay = h(
    'button',
    { class: 'nx-btn is-ghost', type: 'button', 'aria-label': t('controls.playPause'), title: t('controls.playPause') },
    icon('play', { size: 20 }),
  );
  const btnStepBack = h(
    'button',
    { class: 'nx-btn is-ghost', type: 'button', title: t('video.stepBack', 'Step -1 frame') },
    icon('chevron-left', { size: 16 }),
  );
  const btnStepForward = h(
    'button',
    { class: 'nx-btn is-ghost', type: 'button', title: t('video.stepForward', 'Step +1 frame') },
    icon('chevron-right', { size: 16 }),
  );

  const btnVol = h(
    'button',
    { class: 'nx-btn is-ghost', type: 'button', 'aria-label': t('controls.mute'), title: t('controls.mute') },
    icon('volume', { size: 18 }),
  );
  const volSlider = h('input', {
    class: 'nx-slider',
    type: 'range',
    min: '0',
    max: '1',
    step: '0.05',
    value: '1',
    style: 'width: 72px;',
    'aria-label': t('controls.volume'),
  });

  const speedSelect = h(
    'select',
    {
      class: 'nx-select',
      'aria-label': t('controls.speed'),
      style: 'width: 84px; font-size: 11px;',
      onchange: (e) => {
        // The default counts for the next video.
        video.defaultPlaybackRate = video.playbackRate = parseFloat(/** @type {HTMLSelectElement} */ (e.target).value);
      },
    },
    h('option', { value: '0.25', text: '0.25x' }),
    h('option', { value: '0.5', text: '0.5x' }),
    h('option', { value: '0.75', text: '0.75x' }),
    h('option', { value: '1.0', text: '1.0x', selected: true }),
    h('option', { value: '1.25', text: '1.25x' }),
    h('option', { value: '1.5', text: '1.5x' }),
    h('option', { value: '2.0', text: '2.0x' }),
    h('option', { value: '3.0', text: '3.0x' }),
  );

  const filterSelect = h(
    'select',
    {
      class: 'nx-select',
      'aria-label': t('controls.filter'),
      style: 'width: 112px; font-size: 11px;',
      onchange: (e) => {
        const f = /** @type {HTMLSelectElement} */ (e.target).value;
        if (f === 'bright') video.style.filter = 'brightness(1.3) contrast(1.1)';
        else if (f === 'contrast') video.style.filter = 'contrast(1.4) saturate(1.2)';
        else if (f === 'vibrant') video.style.filter = 'saturate(1.6) contrast(1.1)';
        else if (f === 'bw') video.style.filter = 'grayscale(1)';
        else if (f === 'invert') video.style.filter = 'invert(1)';
        else if (f === 'night') video.style.filter = 'sepia(0.8) hue-rotate(80deg)';
        else video.style.filter = 'none';
      },
    },
    h('option', { value: 'normal', text: ctx.i18n.t('filters.none') }),
    h('option', { value: 'bright', text: ctx.i18n.t('filters.bright') }),
    h('option', { value: 'contrast', text: ctx.i18n.t('filters.contrast') }),
    h('option', { value: 'vibrant', text: ctx.i18n.t('filters.vibrant') }),
    h('option', { value: 'bw', text: ctx.i18n.t('filters.bw') }),
    h('option', { value: 'night', text: ctx.i18n.t('filters.night') }),
    h('option', { value: 'invert', text: ctx.i18n.t('filters.invert') }),
  );

  const btnLoopAB = h(
    'button',
    {
      class: 'nx-btn is-ghost',
      type: 'button',
      title: t('video.loopAB', 'A-B Loop (Set A / Set B / Clear)'),
    },
    h('span', { text: 'A-B' }),
  );

  const btnSubtitles = h(
    'button',
    {
      class: 'nx-btn is-ghost',
      type: 'button',
      title: t('video.subtitles', 'Load Subtitles (.srt, .vtt)'),
      onclick: () => openSubtitlesPicker(),
    },
    icon('file-text', { size: 18 }),
  );

  const btnScreenshot = h(
    'button',
    {
      class: 'nx-btn is-ghost',
      type: 'button',
      title: t('video.screenshot', 'Screenshot Frame to Pictures'),
      disabled: true, // until a video shows a picture
      onclick: () => captureFrameScreenshot(),
    },
    icon('camera', { size: 18 }),
  );

  const btnPip = h(
    'button',
    {
      class: 'nx-btn is-ghost',
      type: 'button',
      title: t('video.pip', 'Picture-in-Picture'),
      onclick: async () => {
        try {
          if (document.pictureInPictureElement) {
            await document.exitPictureInPicture();
          } else if (document.pictureInPictureEnabled) {
            await video.requestPictureInPicture();
          }
        } catch (err) {
          console.warn('PiP not supported or failed:', err);
        }
      },
    },
    icon('window', { size: 18 }),
  );

  const btnFullscreen = h(
    'button',
    {
      class: 'nx-btn is-ghost',
      type: 'button',
      title: t('video.fullscreen', 'Fullscreen'),
      onclick: () => {
        if (document.fullscreenElement) {
          document.exitFullscreen();
        } else if (container.requestFullscreen) {
          container.requestFullscreen();
        }
      },
    },
    icon('maximize', { size: 18 }),
  );

  const btnPlaylistToggle = h(
    'button',
    {
      class: 'nx-btn is-ghost',
      type: 'button',
      title: t('video.playlist', 'Toggle Playlist'),
      onclick: () => {
        sidebar.classList.toggle('is-collapsed');
      },
    },
    icon('menu', { size: 18 }),
  );

  const leftControls = h(
    'div',
    { class: 'nx-video-btn-group' },
    btnPlay,
    btnStepBack,
    btnStepForward,
    btnVol,
    volSlider,
    btnLoopAB,
  );
  const rightControls = h(
    'div',
    { class: 'nx-video-btn-group' },
    speedSelect,
    filterSelect,
    btnSubtitles,
    btnScreenshot,
    document.pictureInPictureEnabled ? btnPip : null, // Firefox has no such function for pages
    btnFullscreen,
    btnPlaylistToggle,
  );

  const buttonsRow = h('div', { class: 'nx-video-buttons-row' }, leftControls, rightControls);
  controls.append(timelineRow, buttonsRow);

  const noVideos = emptyState({
    icon: 'file-video',
    title: ctx.i18n.t('video.empty'),
    action: button({ label: ctx.i18n.t('video.openLocal'), onClick: () => importVideoFile() }),
  });
  container.append(noVideos, video, previewVideo, subtitleOverlay, controls);

  // Sidebar Playlist
  const sidebar = h('aside', { class: 'nx-video-sidebar is-collapsed' });
  const playlistHead = h(
    'div',
    { class: 'nx-video-sidebar-head' },
    h('span', { text: t('video.playlist', 'Playlist') }),
    h(
      'button',
      {
        class: 'nx-btn is-ghost',
        type: 'button',
        title: ctx.i18n.t('video.openLocal'),
        onclick: () => importVideoFile(),
      },
      icon('plus', { size: 16 }),
    ),
  );
  const playlistItems = h('div', { class: 'nx-video-playlist-items' });
  sidebar.append(playlistHead, playlistItems);

  root.append(container, sidebar);

  // Video playback functions
  function togglePlay() {
    if (playlist.length === 0) {
      importVideoFile();
    } else if (video.error) {
      playVideoIndex(currentVideoIndex); // tries again, or says again why there is no picture
    } else if (video.paused) {
      video.play().catch(() => {});
    } else {
      video.pause();
    }
  }

  function playVideoIndex(index) {
    if (index < 0 || index >= playlist.length) return;
    if (index !== currentVideoIndex) {
      // Subtitles and the loop belong to one video.
      subtitleCues = [];
      if (loopA !== null) clearLoop();
    }
    void savePosition();
    currentVideoIndex = index;
    const item = playlist[index];
    video.src = item.url;
    previewVideo.src = item.url;

    // Check resume position
    const resumeAt = resumePositions[item.id] || resumePositions[item.path || ''];
    if (resumeAt && resumeAt > 10) {
      video.currentTime = resumeAt;
    }

    video.play().catch(() => {});
    renderPlaylist();
    ctx.window?.stateChanged();
  }

  for (const type of ['loadeddata', 'error'])
    video.addEventListener(type, () => (btnScreenshot.disabled = !video.videoWidth));

  video.addEventListener('error', () => {
    const { name } = playlist[currentVideoIndex];
    ctx.log.warn('Could not play the video', video.error);
    void ctx.dialog.alert(ctx.i18n.t('dialog.openFailed', { name }));
  });

  function renderPlaylist() {
    noVideos.hidden = playlist.length > 0;
    video.hidden = !noVideos.hidden;
    playlistItems.replaceChildren(
      ...playlist.map((item, idx) =>
        h(
          'button',
          {
            class: `nx-video-playlist-item${idx === currentVideoIndex ? ' is-active' : ''}`,
            type: 'button',
            onclick: () => playVideoIndex(idx),
          },
          icon('file-video', { size: 16 }),
          h('span', { style: 'overflow: hidden; text-overflow: ellipsis; white-space: nowrap;', text: item.name }),
        ),
      ),
    );
  }

  let savedAt = 0;
  /** Stores the position of the current video only: another window may have stored others. */
  async function savePosition() {
    const id = playlist[currentVideoIndex]?.id;
    const position = resumePositions[id];
    if (position === undefined) return;
    try {
      await ctx.storage.kv.update('positions', (stored) => ({ ...stored, [id]: position }));
    } catch {
      /* storage optional */
    }
  }

  // Scrubber preview on hover
  progressBar.addEventListener('mousemove', (e) => {
    const rect = progressBar.getBoundingClientRect();
    const pos = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const targetTime = pos * (video.duration || 0);

    scrubberPreview.style.display = 'flex';
    scrubberPreview.style.left = `${e.clientX - rect.left}px`;
    previewTime.textContent = formatVideoTime(targetTime);

    if (previewVideo.duration) previewVideo.currentTime = targetTime;
  });

  previewVideo.addEventListener('seeked', () => {
    previewCanvas.width = 120;
    previewCanvas.height = 68;
    previewCanvas.getContext('2d')?.drawImage(previewVideo, 0, 0, 120, 68);
  });

  progressBar.addEventListener('mouseleave', () => {
    scrubberPreview.style.display = 'none';
  });

  progressBar.oninput = (e) => {
    const pct = parseFloat(/** @type {HTMLInputElement} */ (e.target).value) / 100;
    if (video.duration) {
      video.currentTime = pct * video.duration;
    }
  };

  btnPlay.onclick = () => togglePlay();
  btnStepBack.onclick = () => {
    video.currentTime = Math.max(0, video.currentTime - 1 / 30);
  };
  btnStepForward.onclick = () => {
    video.currentTime = Math.min(video.duration || 0, video.currentTime + 1 / 30);
  };

  btnVol.onclick = () => {
    video.muted = !video.muted;
    btnVol.replaceChildren(icon(video.muted ? 'volume-off' : 'volume', { size: 18 }));
  };

  volSlider.oninput = (e) => {
    video.volume = parseFloat(/** @type {HTMLInputElement} */ (e.target).value);
    video.muted = false;
    btnVol.replaceChildren(icon(video.volume === 0 ? 'volume-off' : 'volume', { size: 18 }));
  };

  function clearLoop() {
    loopA = null;
    loopB = null;
    btnLoopAB.style.color = '';
    btnLoopAB.title = t('video.loopAB', 'A-B Loop');
  }

  // A-B loop button
  btnLoopAB.onclick = () => {
    if (loopA === null) {
      loopA = video.currentTime;
      btnLoopAB.style.color = 'var(--info)';
      btnLoopAB.title = ctx.i18n.t('video.loopA', { time: formatVideoTime(loopA) });
    } else if (loopB === null) {
      loopB = Math.max(loopA + 0.5, video.currentTime);
      btnLoopAB.style.color = 'var(--success)';
      btnLoopAB.title = ctx.i18n.t('video.loopOn', { from: formatVideoTime(loopA), to: formatVideoTime(loopB) });
    } else {
      clearLoop();
    }
  };

  // Video Events
  video.addEventListener('play', () => {
    isPlaying = true;
    btnPlay.replaceChildren(icon('pause', { size: 20 }));
    showControls();
  });

  video.addEventListener('pause', () => {
    isPlaying = false;
    btnPlay.replaceChildren(icon('play', { size: 20 }));
    showControls();
  });

  video.addEventListener('timeupdate', () => {
    const cur = video.currentTime;
    const dur = video.duration || 0;
    if (dur > 0) {
      progressBar.value = String((cur / dur) * 100);
      timeLabel.textContent = `${formatVideoTime(cur)} / ${formatVideoTime(dur)}`;
    }

    // A-B Loop check
    if (loopA !== null && loopB !== null && cur >= loopB) {
      video.currentTime = loopA;
    }

    // Save position
    if (currentVideoIndex >= 0 && playlist[currentVideoIndex]) {
      const item = playlist[currentVideoIndex];
      resumePositions[item.id] = cur;
      // A reload does not unmount the app, so the position is stored while the video plays.
      if (Math.abs(cur - savedAt) >= 5) {
        savedAt = cur;
        void savePosition();
      }
    }

    // Subtitle cue matching
    const activeCues = subtitleCues.filter((c) => cur >= c.start && cur < c.end);
    if (activeCues.length > 0) {
      subtitleText.style.display = 'inline-block';
      subtitleText.textContent = activeCues.map((c) => c.text).join('\n');
      subtitleText.style.fontSize = `${subtitleSize}px`;
      subtitleText.style.color = subtitleColor;
    } else {
      subtitleText.style.display = 'none';
    }
  });

  video.addEventListener('ended', () => {
    // A finished video starts from the beginning the next time.
    if (playlist[currentVideoIndex]) resumePositions[playlist[currentVideoIndex].id] = 0;
    void savePosition();
    if (currentVideoIndex + 1 < playlist.length) {
      playVideoIndex(currentVideoIndex + 1);
    }
  });

  // Capture frame screenshot to /Pictures
  async function captureFrameScreenshot() {
    if (!video.videoWidth || !video.videoHeight) return;
    const snapCanvas = document.createElement('canvas');
    snapCanvas.width = video.videoWidth;
    snapCanvas.height = video.videoHeight;
    const sctx = snapCanvas.getContext('2d');
    if (!sctx) return;
    sctx.drawImage(video, 0, 0, snapCanvas.width, snapCanvas.height);

    snapCanvas.toBlob(async (blob) => {
      if (!blob) return;
      const filename = `Screenshot_${Date.now()}.png`;
      const targetPath = `${ctx.fs.home}/Pictures/${filename}`;
      try {
        await ctx.fs.writeFile(targetPath, blob, { createParents: true });
        ctx.notifications.show({
          title: ctx.i18n.t('messages.screenshot'),
          body: ctx.i18n.t('messages.screenshotTo', { path: targetPath }),
        });
      } catch (err) {
        ctx.log.warn('Could not save the screenshot', err);
        ctx.notifications.show({ title: ctx.i18n.t('dialog.saveFailed', { name: filename }) });
      }
    }, 'image/png');
  }

  // Load subtitles dialog
  async function openSubtitlesPicker() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.srt,.vtt,text/vtt';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      const text = (await readUtf8(file)) ?? new TextDecoder('windows-1252').decode(await file.arrayBuffer());
      const cues = parseSubtitles(text, subtitleOffset);
      if (cues.length === 0) {
        void ctx.dialog.alert(ctx.i18n.t('dialog.openFailed', { name: file.name }));
        return;
      }
      subtitleCues = cues;
      ctx.notifications.show({
        title: ctx.i18n.t('messages.subtitles'),
        body: ctx.i18n.t('messages.subtitlesText', { count: subtitleCues.length, name: file.name }),
      });
    };
    input.click();
  }

  // Import local videos: they go into the Videos folder, the source of the playlist at the next start.
  function importVideoFile() {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = 'video/*,.mp4,.m4v,.webm,.ogv,.mkv,.mov';
    input.onchange = async () => {
      const files = input.files;
      if (!files || files.length === 0) return;
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        if (!VIDEO_FILE.test(file.name)) {
          void ctx.dialog.alert(ctx.i18n.t('dialog.openFailed', { name: file.name }));
          continue;
        }
        /** @type {string | undefined} */
        let path;
        try {
          // Another video may have the same name.
          path = await ctx.fs.uniquePath(`${ctx.fs.home}/Videos/${file.name}`);
          await ctx.fs.writeFile(path, file, { createParents: true });
        } catch (error) {
          path = undefined; // it still plays until the window closes
          ctx.log.warn('Could not save the video', error);
          void ctx.dialog.alert(ctx.i18n.t('dialog.saveFailed', { name: file.name }));
        }
        playlist.push({
          id: path ?? `vid-${Date.now()}-${i}`,
          name: path?.split('/').pop() ?? file.name,
          url: URL.createObjectURL(file),
          path,
          blob: file,
        });
      }
      renderPlaylist();
      ctx.window?.stateChanged();
      if (currentVideoIndex === -1 && playlist.length > 0) {
        playVideoIndex(0);
      }
    };
    input.click();
  }

  /** @param {string} path */
  async function addVideo(path) {
    const blob = /** @type {Blob} */ (await ctx.fs.readFile(path, { as: 'blob' }));
    playlist.push({ id: path, name: path.split('/').pop() || 'Video', url: URL.createObjectURL(blob), path, blob });
  }

  // The file opened via handle action (e.g. double click in Files), after a reload with those added to it
  const openPath = /** @type {string | undefined} */ (args.intent?.path ?? args.path);
  const restored = args.restoredState;
  for (const path of restored?.paths ?? (openPath ? [openPath] : [])) {
    try {
      await addVideo(path);
    } catch (error) {
      ctx.log.warn('Could not open the file', error);
      void ctx.dialog.alert(ctx.i18n.t('dialog.openFailed', { name: path.split('/').pop() }));
    }
  }

  // Scan VFS /Videos folder for videos if playlist empty
  if (playlist.length === 0) {
    try {
      const entries = await ctx.fs.list(`${ctx.fs.home}/Videos`);
      for (const entry of entries) {
        // A damaged file does not hide the others.
        if (entry.type === 'file' && VIDEO_FILE.test(entry.name)) await addVideo(entry.path).catch(() => {});
      }
    } catch {
      /* /Videos empty or not created yet */
    }
  }

  const last = playlist.findIndex((item) => item.path === restored?.path);
  playVideoIndex(Math.max(0, last));
  renderPlaylist();

  hostElement.append(root);
  const own = (active = { toggle: togglePlay, screenshot: captureFrameScreenshot });

  return {
    saveState: () => ({
      path: playlist[currentVideoIndex]?.path,
      // Without an opened file, the playlist is the Videos folder of the next start.
      paths: openPath && playlist.flatMap((item) => item.path ?? []),
    }),
    unmount() {
      if (active === own) active = null;
      video.pause();
      savePosition();
      if (hideControlsTimer) clearTimeout(hideControlsTimer);
      for (const entry of playlist) if (entry.blob) URL.revokeObjectURL(entry.url);
    },
  };
}
