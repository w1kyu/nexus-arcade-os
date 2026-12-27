// @ts-check
import { emptyState } from '../../ui/components.js';
import { h, icon, replace } from '../../ui/dom.js';
import { createAppFrame } from '../../ui/frame/app-frame.js';
import { openMenu } from '../../ui/menu.js';
import { parseAudioMetadata, parseLrcLyrics } from './metadata.js';
import { EQ_PRESETS, getSharedAudioEngine } from './player.js';
import './styles.css';
import { MusicVisualizer } from './visualizer.js';

/** The files of the Music folder that are songs. */
const AUDIO_FILE = /\.(mp3|ogg|oga|opus|flac|wav|m4a|aac)$/i;

/**
 * Formats seconds into mm:ss or hh:mm:ss
 * @param {number} sec
 * @returns {string}
 */
function formatTime(sec) {
  if (isNaN(sec) || sec < 0) return '0:00';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  if (h > 0) {
    return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  }
  return `${m}:${s.toString().padStart(2, '0')}`;
}

const launch = (/** @type {any} */ ctx, args = {}) =>
  ctx.commands.execute('shell.launchApp', { appId: 'nexus.music', args });

/** Runs a player action, or opens Music if there is nothing to play yet. @param {any} ctx @param {'togglePlay' | 'play' | 'pause' | 'next' | 'previous'} action */
const control = (ctx, action) => {
  const engine = getSharedAudioEngine();
  return engine.queue.length ? engine[action]() : launch(ctx);
};

/** The length of a song in seconds, 0 if it cannot be read. @param {Blob} blob @returns {Promise<number>} */
function readDuration(blob) {
  const url = URL.createObjectURL(blob);
  const audio = new Audio();
  audio.preload = 'metadata';
  return new Promise((resolve) => {
    audio.onloadedmetadata = () => resolve(Number.isFinite(audio.duration) ? audio.duration : 0);
    audio.onerror = () => resolve(0);
    audio.src = url;
  }).finally(() => URL.revokeObjectURL(url));
}

/** @type {import('../../kernel/types').AppModule['commands']} */
export const commands = {
  'music.toggle': (ctx) => control(ctx, 'togglePlay'),
  'music.next': (ctx) => control(ctx, 'next'),
  'music.prev': (ctx) => control(ctx, 'previous'),
};

/** @type {import('../../kernel/types').AppModule['terminal']} */
export const terminal = {
  music: async (ctx, io) => {
    const sub = io.args[0];
    if (!sub) await launch(ctx);
    else if (sub === 'scan') await launch(ctx, { scan: true });
    else if (sub === 'play' || sub === 'pause' || sub === 'next') await control(ctx, sub);
    else if (sub === 'prev') await control(ctx, 'previous');
    else {
      io.err('usage: music [play | pause | next | prev | scan]\n');
      return 1;
    }
    return 0;
  },
};

/**
 * Nexus Music main application.
 * @param {HTMLElement} hostElement
 * @param {import('../../kernel/types').AppContext} ctx
 * @param {import('../../kernel/types').LaunchArgs} [args]
 */
export async function mount(hostElement, ctx, args = {}) {
  const musicDir = `${ctx.fs.home}/Music`;
  const engine = getSharedAudioEngine();
  const t = (key, fallback) => ctx.i18n.t(key, fallback);
  /** Files without tags are stored with English names; the user sees them in their language. */
  const shown = (/** @type {string} */ name) =>
    name === 'Unknown Artist' ? t('music.unknownArtist') : name === 'Unknown Album' ? t('music.unknownAlbum') : name;
  const playlistName = (/** @type {string} */ id) =>
    id === 'favorites' ? t('music.favorites') : id.charAt(0).toUpperCase() + id.slice(1);

  /** @type {import('./player').Track[]} */
  let library = [];
  /** @type {Record<string, string[]>} */
  let playlists = {
    favorites: [],
  };
  /** @type {'songs' | 'albums' | 'artists' | 'playlists' | 'visualizer' | 'equalizer' | 'lyrics'} */
  let activeView = 'songs';
  /** @type {string | null} */
  let activePlaylistId = null;
  let searchQuery = '';
  /** @type {MusicVisualizer | null} */
  let visualizer = null;

  // Load playlists and library data from storage if available
  try {
    // The library itself is not stored: /Music in the VFS is the source, read at every start.
    const savedPlaylists = await ctx.storage.kv.get('playlists');
    if (savedPlaylists) playlists = { ...playlists, ...savedPlaylists };
    const sound = await ctx.storage.kv.get('sound');
    if (sound) {
      engine.setVolume(sound.volume);
      engine.setEqualizer(sound.eqGains);
    }
  } catch {
    /* storage not available or empty */
  }

  const saveSound = () => void ctx.storage.kv.set('sound', { volume: engine.volume, eqGains: engine.eqGains });

  const container = h('div', { class: 'nx-music' });

  // Sidebar
  const sidebar = h('aside', { class: 'nx-music-sidebar' });
  const playlistsContainer = h('div', { class: 'nx-music-playlists-list' });

  // Main area
  const main = h('main', { class: 'nx-music-main' });
  const header = h('div', { class: 'nx-music-header' });
  const titleEl = h('h2', { class: 'nx-music-title', text: ctx.i18n.t('music.songs') });
  const searchInput = h('input', {
    class: 'nx-input nx-music-search',
    type: 'search',
    placeholder: t('music.search', 'Search songs, albums, artists…'),
    oninput: (e) => {
      searchQuery = /** @type {HTMLInputElement} */ (e.target).value.toLowerCase();
      renderContent();
    },
  });

  const scanBtn = h(
    'button',
    {
      class: 'nx-btn is-ghost',
      type: 'button',
      onclick: () => scanVfsMusicFolder(),
    },
    icon('refresh', { size: 16 }),
    h('span', { text: t('music.scan', 'Scan /Music') }),
  );

  const importBtn = h(
    'button',
    {
      class: 'nx-btn is-primary',
      type: 'button',
      onclick: () => importLocalFiles(),
    },
    icon('plus', { size: 16 }),
    h('span', { text: t('music.import', 'Import Files') }),
  );

  header.append(
    titleEl,
    h(
      'div',
      { style: 'display: flex; flex-wrap: wrap; gap: 8px; align-items: center;' },
      searchInput,
      scanBtn,
      importBtn,
    ),
  );

  const contentArea = h('div', { style: 'flex: 1; overflow-y: auto; display: flex; flex-direction: column;' });

  // Bottom player bar
  const playerBar = h('div', { class: 'nx-music-player-bar' });
  const barArt = h('div', { class: 'nx-music-bar-art' }, icon('music', { size: 24 }));
  const barTitle = h('span', { class: 'nx-music-bar-title', text: 'Nexus Music' });
  const barArtist = h('span', { class: 'nx-music-bar-artist', text: ctx.i18n.t('player.none') });
  const barLeft = h(
    'div',
    { class: 'nx-music-bar-left' },
    barArt,
    h('div', { class: 'nx-music-bar-meta' }, barTitle, barArtist),
  );

  const btnShuffle = h('button', { class: 'nx-btn is-ghost', type: 'button' }, icon('refresh', { size: 16 }));
  const btnPrev = h(
    'button',
    { class: 'nx-btn is-ghost', type: 'button', 'aria-label': t('controls.previous'), title: t('controls.previous') },
    icon('skip-back', { size: 18 }),
  );
  const btnPlay = h(
    'button',
    {
      class: 'nx-music-btn-play',
      type: 'button',
      'aria-label': t('controls.playPause'),
      title: t('controls.playPause'),
    },
    icon('play', { size: 20 }),
  );
  const btnNext = h(
    'button',
    { class: 'nx-btn is-ghost', type: 'button', 'aria-label': t('controls.next'), title: t('controls.next') },
    icon('skip-forward', { size: 18 }),
  );
  const btnRepeat = h(
    'button',
    { class: 'nx-btn is-ghost nx-music-repeat', type: 'button' }, // updatePlayerBar() names and fills it
  );

  const btnSkipBack = h(
    'button',
    { class: 'nx-btn is-ghost', type: 'button', title: '-15s' },
    h('span', { text: '-15' }),
  );
  const btnSkipForward = h(
    'button',
    { class: 'nx-btn is-ghost', type: 'button', title: '+30s' },
    h('span', { text: '+30' }),
  );

  const controls = h(
    'div',
    { class: 'nx-music-controls' },
    btnShuffle,
    btnSkipBack,
    btnPrev,
    btnPlay,
    btnNext,
    btnSkipForward,
    btnRepeat,
  );

  const timeCurrent = h('span', { class: 'nx-music-time', text: '0:00' });
  const timeTotal = h('span', { class: 'nx-music-time', text: '0:00' });
  const progressBar = h('input', {
    class: 'nx-slider',
    type: 'range',
    min: '0',
    max: '100',
    value: '0',
    style: 'flex: 1;',
    'aria-label': t('controls.seek'),
  });

  const timeline = h('div', { class: 'nx-music-timeline' }, timeCurrent, progressBar, timeTotal);
  const barCenter = h('div', { class: 'nx-music-bar-center' }, controls, timeline);

  const speedSelect = h(
    'select',
    {
      class: 'nx-select',
      'aria-label': t('controls.speed'),
      style: 'width: 68px; padding: 2px 4px; font-size: 11px;',
      onchange: (e) => engine.setSpeed(parseFloat(/** @type {HTMLSelectElement} */ (e.target).value)),
    },
    h('option', { value: '0.75', text: '0.75x' }),
    h('option', { value: '1.0', text: '1.0x', selected: true }),
    h('option', { value: '1.25', text: '1.25x' }),
    h('option', { value: '1.5', text: '1.5x' }),
    h('option', { value: '2.0', text: '2.0x' }),
  );
  // The player keeps its speed when the window is closed.
  for (const option of speedSelect.options) option.selected = Number(option.value) === engine.playbackRate;

  const btnEq = h(
    'button',
    { class: 'nx-btn is-ghost', type: 'button', title: t('music.equalizer') },
    icon('sliders', { size: 18 }),
  );
  const btnLyrics = h(
    'button',
    { class: 'nx-btn is-ghost', type: 'button', title: t('music.lyrics') },
    icon('file-text', { size: 18 }),
  );
  const btnTimer = h(
    'button',
    { class: 'nx-btn is-ghost', type: 'button', title: t('controls.sleepTimer') },
    icon('timer', { size: 18 }),
  );

  const volumeSlider = h('input', {
    class: 'nx-slider',
    type: 'range',
    min: '0',
    max: '1',
    step: '0.02',
    value: String(engine.volume),
    style: 'width: 80px;',
    'aria-label': t('controls.volume'),
  });

  const barRight = h(
    'div',
    { class: 'nx-music-bar-right' },
    speedSelect,
    btnEq,
    btnLyrics,
    btnTimer,
    icon('volume', { size: 18 }),
    volumeSlider,
  );

  playerBar.append(barLeft, barCenter, barRight);

  // Layout assembly
  // App frame (phase 14.5): the sidebar becomes a sheet in narrow windows and on phones.
  const frame = createAppFrame({
    label: t('app.title'),
    locale: () => ctx.i18n.locale,
    sidebar: sidebar,
    content: main,
    bare: true,
  });
  const layout = h('div', { class: 'nx-music-layout' }, frame.root);
  main.append(header, contentArea);
  container.append(layout, playerBar);

  // Navigation rendering
  function renderSidebar() {
    const navItem = (id, iconName, label) =>
      h(
        'button',
        {
          class: `nx-music-nav-item${activeView === id ? ' is-active' : ''}`,
          type: 'button',
          onclick: () => {
            activeView = id;
            activePlaylistId = null;
            renderSidebar();
            renderContent();
          },
        },
        icon(iconName, { size: 18 }),
        h('span', { text: label }),
      );

    replace(
      sidebar,
      navItem('songs', 'music', t('music.songs', 'Songs')),
      navItem('albums', 'cards', t('music.albums', 'Albums')),
      navItem('artists', 'user', t('music.artists', 'Artists')),
      navItem('visualizer', 'activity', t('music.visualizer', 'Visualizer')),
      navItem('equalizer', 'sliders', t('music.equalizer', 'Equalizer')),
      navItem('lyrics', 'file-text', t('music.lyrics', 'Lyrics')),
      h('div', { class: 'nx-music-sidebar-heading', text: t('music.playlists', 'Playlists') }),
      playlistsContainer,
    );

    renderPlaylistsList();
  }

  function renderPlaylistsList() {
    playlistsContainer.replaceChildren(
      ...Object.keys(playlists).map((plId) =>
        h(
          'button',
          {
            class: `nx-music-nav-item${activeView === 'playlists' && activePlaylistId === plId ? ' is-active' : ''}`,
            type: 'button',
            onclick: () => {
              activeView = 'playlists';
              activePlaylistId = plId;
              renderSidebar();
              renderContent();
            },
          },
          icon('bookmark', { size: 16 }),
          h('span', { text: playlistName(plId) }),
        ),
      ),
      h(
        'button',
        {
          class: 'nx-music-nav-item',
          type: 'button',
          onclick: async () => {
            const name = await ctx.dialog.prompt(
              t('music.newPlaylist', 'Playlist name:'),
              ctx.i18n.t('music.playlistName'),
            );
            if (name && !playlists[name]) {
              await changePlaylists((all) => (all[name] ??= []));
              renderPlaylistsList();
            }
          },
        },
        icon('plus', { size: 16 }),
        h('span', { text: t('music.addPlaylist', 'New Playlist') }),
      ),
    );
  }

  /** @param {(all: Record<string, string[]>) => void} change  the one change: another window may have made others */
  async function changePlaylists(change) {
    const apply = (/** @type {Record<string, string[]> | undefined} */ stored) => {
      const all = { favorites: [], ...stored };
      change(all);
      return all;
    };
    try {
      playlists = await ctx.storage.kv.update('playlists', apply);
    } catch {
      playlists = apply(playlists); // no storage: the change is kept while the window is open
    }
  }

  /** Puts a song into a playlist, or takes it out. @param {string} playlistId @param {string} trackId */
  async function toggleInPlaylist(playlistId, trackId) {
    const add = !playlists[playlistId]?.includes(trackId);
    await changePlaylists((all) => {
      if (!all[playlistId]) return; // deleted in another window
      all[playlistId] = all[playlistId].filter((id) => id !== trackId);
      if (add) all[playlistId].push(trackId);
    });
    renderContent();
  }

  /** @param {import('./player').Track} track */
  const playlistButton = (track) =>
    h(
      'button',
      {
        class: 'nx-btn is-ghost',
        type: 'button',
        title: t('music.addToPlaylist'),
        onclick: (/** @type {MouseEvent} */ e) => {
          e.stopPropagation();
          openMenu(
            Object.keys(playlists).map((id) => ({
              label: playlistName(id),
              checked: playlists[id].includes(track.id),
              run: () => void toggleInPlaylist(id, track.id),
            })),
            { anchor: /** @type {Element} */ (e.currentTarget), label: t('music.playlists') },
          );
        },
      },
      icon('plus', { size: 16 }),
    );

  /** Adds a file of the VFS to the library, if it is not there. @param {string} path */
  async function addTrack(path) {
    const known = () => library.find((t) => t.path === path);
    const existing = known();
    if (existing) return existing;
    const name = path.split('/').pop() ?? '';
    const blob = /** @type {Blob} */ (await ctx.fs.readFile(path, { as: 'blob' }));
    const meta = await parseAudioMetadata(blob, name);
    /** @type {import('./player').Track} */
    const track = {
      id: `vfs-${path === `${musicDir}/${name}` ? name : path}`,
      title: meta.title,
      artist: meta.artist,
      album: meta.album,
      duration: meta.duration,
      year: meta.year,
      track: meta.track,
      lyrics:
        meta.lyrics ?? (await ctx.fs.readText(path.replace(/\.[^./]+$/, '.lrc')).catch(() => undefined)) ?? undefined,
      coverUrl: meta.coverUrl,
      path,
      blob,
    };
    const added = known(); // by a scan at the same time
    if (added) return added;
    library.push(track);
    void measureTracks();
    return track;
  }

  /** The table cells that show the length of a song. @type {WeakMap<object, HTMLElement>} */
  const durationCells = new WeakMap();
  /** @param {import('./player').Track} track */
  function durationCell(track) {
    const cell = h('td', { text: formatTime(track.duration || 0) });
    durationCells.set(track, cell);
    return cell;
  }

  let measuring = false;
  /** Reads the missing lengths, one song after the other. */
  async function measureTracks() {
    if (measuring) return;
    measuring = true;
    for (const track of library) {
      if (ctx.signal.aborted) return;
      if (track.duration !== undefined || !track.blob) continue;
      track.duration = await readDuration(track.blob).catch(() => 0);
      const cell = durationCells.get(track);
      if (cell) cell.textContent = formatTime(track.duration);
    }
    measuring = false;
  }

  /** Plays a file opened from another app. @param {string} path */
  async function openTrack(path) {
    try {
      const track = await addTrack(path);
      renderContent();
      engine.setQueue(library, library.indexOf(track));
      await scanned;
      if (engine.currentTrack === track) engine.addToQueue(library.filter((t) => !engine.queue.includes(t)));
    } catch (error) {
      ctx.log.warn('Could not open the file', error);
      void ctx.dialog.alert(ctx.i18n.t('openFailed', { name: path.split('/').pop() }));
    }
  }

  /** Shows new songs, without a restart of the visualizer. */
  function renderLibrary() {
    if (['songs', 'albums', 'artists', 'playlists'].includes(activeView)) renderContent();
  }

  // Scanning VFS
  // shortcut: reads every file at every start, keep the tags in kv when large libraries start too slowly
  async function scanVfsMusicFolder({ silent = false } = {}) {
    try {
      const musicEntries = (await ctx.fs.exists(musicDir)) ? await ctx.fs.list(musicDir) : [];
      let added = 0;
      for (const entry of musicEntries) {
        if (ctx.signal.aborted) return;
        if (entry.type !== 'file' || !AUDIO_FILE.test(entry.name)) continue;
        if (library.some((t) => t.path === entry.path)) continue;
        try {
          await addTrack(entry.path);
          if (added++ % 20 === 0) renderLibrary();
        } catch (error) {
          ctx.log.warn('Could not read the song', error);
        }
      }
      if (added > 0) renderLibrary();
      if (silent) return;
      if (added > 0) {
        ctx.notifications.show({ title: 'Nexus Music', body: ctx.i18n.t('messages.added', { count: added }) });
      } else {
        ctx.notifications.show({ title: 'Nexus Music', body: ctx.i18n.t('messages.noNew') });
      }
    } catch (err) {
      console.warn('Scan error:', err);
    }
  }

  async function importLocalFiles() {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = 'audio/*,.mp3,.ogg,.oga,.opus,.flac,.wav,.m4a,.aac';
    input.onchange = async () => {
      const files = input.files;
      if (!files || files.length === 0) return;
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        if (!AUDIO_FILE.test(file.name)) {
          void ctx.dialog.alert(ctx.i18n.t('openFailed', { name: file.name }));
          continue;
        }
        try {
          // Another song may have the same name.
          const path = await ctx.fs.uniquePath(`${musicDir}/${file.name}`);
          await ctx.fs.writeFile(path, file, { createParents: true });
          await addTrack(path);
        } catch (error) {
          ctx.log.warn('Could not save the song', error);
          void ctx.dialog.alert(ctx.i18n.t('saveFailed', { name: file.name }));
        }
      }
      renderContent();
    };
    input.click();
  }

  // Render main content area
  function renderContent() {
    if (visualizer) {
      visualizer.stop();
      visualizer = null;
    }

    if (activeView === 'songs') {
      renderSongsView();
    } else if (activeView === 'albums') {
      renderAlbumsView();
    } else if (activeView === 'artists') {
      renderArtistsView();
    } else if (activeView === 'playlists') {
      renderPlaylistView();
    } else if (activeView === 'visualizer') {
      renderVisualizerView();
    } else if (activeView === 'equalizer') {
      renderEqualizerView();
    } else if (activeView === 'lyrics') {
      renderLyricsView();
    }
  }

  function getFilteredTracks() {
    return library.filter((t) => {
      if (!searchQuery) return true;
      return (
        t.title.toLowerCase().includes(searchQuery) ||
        t.artist.toLowerCase().includes(searchQuery) ||
        t.album.toLowerCase().includes(searchQuery)
      );
    });
  }

  function showNoSongs() {
    if (library.length) return false;
    contentArea.replaceChildren(emptyState({ icon: 'music', title: t('music.empty') }));
    return true;
  }

  function renderSongsView() {
    titleEl.textContent = t('music.songs', 'Songs');
    if (showNoSongs()) return;
    const tracks = getFilteredTracks();

    const table = h(
      'table',
      { class: 'nx-music-table' },
      h(
        'thead',
        {},
        h(
          'tr',
          {},
          h('th', { style: 'width: 40px;', text: '#' }),
          h('th', { text: t('music.title', 'Title') }),
          h('th', { text: t('music.artist', 'Artist') }),
          h('th', { text: t('music.album', 'Album') }),
          h('th', { style: 'width: 80px;', text: t('music.duration', 'Duration') }),
          h('th', { style: 'width: 40px;' }),
        ),
      ),
      h(
        'tbody',
        {},
        ...tracks.map((track, idx) => {
          const isPlaying = engine.currentTrack?.id === track.id;
          const tr = h(
            'tr',
            {
              class: `nx-music-row${isPlaying ? ' is-playing' : ''}`,
              onclick: () => {
                engine.setQueue(tracks, idx);
              },
            },
            h('td', { text: String(idx + 1) }),
            h('td', { style: 'font-weight: 600;' }, h('span', { text: track.title })),
            h('td', { text: shown(track.artist) }),
            h('td', { text: shown(track.album) }),
            durationCell(track),
            h(
              'td',
              { style: 'white-space: nowrap;' },
              h(
                'button',
                {
                  class: 'nx-btn is-ghost',
                  type: 'button',
                  title: ctx.i18n.t('music.favorite'),
                  onclick: (e) => {
                    e.stopPropagation();
                    void toggleInPlaylist('favorites', track.id);
                  },
                },
                icon(playlists.favorites?.includes(track.id) ? 'star' : 'star', {
                  size: 16,
                  style: playlists.favorites?.includes(track.id) ? 'color: var(--warning);' : 'color: var(--text-3);',
                }),
              ),
              playlistButton(track),
            ),
          );
          return tr;
        }),
      ),
    );

    contentArea.replaceChildren(table);
  }

  function renderAlbumsView() {
    titleEl.textContent = t('music.albums', 'Albums');
    if (showNoSongs()) return;
    const tracks = getFilteredTracks();
    const albumsMap = new Map();

    for (const t of tracks) {
      const key = `${t.album}---${t.artist}`;
      if (!albumsMap.has(key)) {
        albumsMap.set(key, { album: t.album, artist: t.artist, coverUrl: t.coverUrl, tracks: [] });
      }
      albumsMap.get(key).tracks.push(t);
    }

    const grid = h(
      'div',
      { class: 'nx-music-grid' },
      ...Array.from(albumsMap.values()).map((album) =>
        h(
          'div',
          {
            class: 'nx-music-card',
            onclick: () => {
              engine.setQueue(album.tracks, 0);
            },
          },
          h(
            'div',
            { class: 'nx-music-card-art' },
            album.coverUrl
              ? h('img', { src: album.coverUrl, style: 'width: 100%; height: 100%; object-fit: cover;' })
              : icon('disc', { size: 48 }),
          ),
          h('div', { class: 'nx-music-card-title', text: shown(album.album) }),
          h('div', {
            class: 'nx-music-card-sub',
            text: `${shown(album.artist)} • ${ctx.i18n.t('music.tracks', { count: album.tracks.length })}`,
          }),
        ),
      ),
    );

    contentArea.replaceChildren(grid);
  }

  function renderArtistsView() {
    titleEl.textContent = t('music.artists', 'Artists');
    if (showNoSongs()) return;
    const tracks = getFilteredTracks();
    const artistsMap = new Map();

    for (const t of tracks) {
      if (!artistsMap.has(t.artist)) {
        artistsMap.set(t.artist, []);
      }
      artistsMap.get(t.artist).push(t);
    }

    const grid = h(
      'div',
      { class: 'nx-music-grid' },
      ...Array.from(artistsMap.entries()).map(([artist, artistTracks]) =>
        h(
          'div',
          {
            class: 'nx-music-card',
            onclick: () => {
              engine.setQueue(artistTracks, 0);
            },
          },
          h('div', { class: 'nx-music-card-art', style: 'border-radius: 50%;' }, icon('user', { size: 48 })),
          h('div', { class: 'nx-music-card-title', text: shown(artist) }),
          h('div', { class: 'nx-music-card-sub', text: ctx.i18n.t('music.songCount', { count: artistTracks.length }) }),
        ),
      ),
    );

    contentArea.replaceChildren(grid);
  }

  function renderPlaylistView() {
    if (!activePlaylistId) return;
    titleEl.textContent = playlistName(activePlaylistId);
    const trackIds = playlists[activePlaylistId] || [];
    const tracks = library.filter((t) => trackIds.includes(t.id));

    const playAllBtn = h(
      'button',
      {
        class: 'nx-btn is-primary',
        style: 'margin: 16px 20px; align-self: flex-start;',
        onclick: () => {
          if (tracks.length > 0) engine.setQueue(tracks, 0);
        },
      },
      icon('play', { size: 16 }),
      h('span', { text: t('music.playAll', 'Play All') }),
    );

    const deletePlBtn = h(
      'button',
      {
        class: 'nx-btn is-ghost',
        style: 'margin-left: 8px;',
        onclick: async () => {
          if (await ctx.dialog.confirm(ctx.i18n.t('music.deletePlaylistConfirm', { name: activePlaylistId }))) {
            const id = activePlaylistId;
            await changePlaylists((all) => delete all[id]);
            activeView = 'songs';
            renderSidebar();
            renderContent();
          }
        },
      },
      icon('trash', { size: 16 }),
      h('span', { text: t('music.deletePlaylist', 'Delete') }),
    );

    const controlsRow = h('div', { style: 'display: flex; align-items: center;' }, playAllBtn);
    if (activePlaylistId !== 'favorites') controlsRow.append(deletePlBtn); // the star needs it

    const table = h(
      'table',
      { class: 'nx-music-table' },
      h(
        'thead',
        {},
        h(
          'tr',
          {},
          h('th', { style: 'width: 40px;', text: '#' }),
          h('th', { text: t('music.title', 'Title') }),
          h('th', { text: t('music.artist', 'Artist') }),
          h('th', { style: 'width: 80px;', text: t('music.duration', 'Duration') }),
          h('th', { style: 'width: 40px;' }),
        ),
      ),
      h(
        'tbody',
        {},
        ...tracks.map((track, idx) =>
          h(
            'tr',
            {
              class: 'nx-music-row',
              onclick: () => engine.setQueue(tracks, idx),
            },
            h('td', { text: String(idx + 1) }),
            h('td', { style: 'font-weight: 600;', text: track.title }),
            h('td', { text: shown(track.artist) }),
            durationCell(track),
            h('td', {}, playlistButton(track)),
          ),
        ),
      ),
    );

    contentArea.replaceChildren(controlsRow, table);
  }

  function renderVisualizerView() {
    titleEl.textContent = t('music.visualizer', 'Visualizer');
    const container = h('div', { class: 'nx-music-visualizer-container' });
    const canvas = h('canvas', { class: 'nx-music-visualizer-canvas' });
    container.append(canvas);

    visualizer = new MusicVisualizer(canvas, engine);

    const styleSelect = h(
      'select',
      {
        class: 'nx-select',
        onchange: (e) => visualizer?.setStyle(/** @type {any} */ (/** @type {HTMLSelectElement} */ (e.target).value)),
      },
      h('option', { value: 'bars', text: ctx.i18n.t('visual.bars') }),
      h('option', { value: 'circle', text: ctx.i18n.t('visual.circle') }),
      h('option', { value: 'waveform', text: ctx.i18n.t('visual.waveform') }),
      h('option', { value: 'bass', text: ctx.i18n.t('visual.bass') }),
      h('option', { value: 'starfield', text: ctx.i18n.t('visual.starfield') }),
    );

    const fsBtn = h(
      'button',
      {
        class: 'nx-btn is-ghost',
        type: 'button',
        title: ctx.i18n.t('player.fullscreen'),
        onclick: () => {
          if (container.requestFullscreen) container.requestFullscreen();
        },
      },
      icon('maximize', { size: 16 }),
    );

    const toolbar = h('div', { class: 'nx-music-visualizer-toolbar' }, styleSelect, fsBtn);
    container.append(toolbar);

    contentArea.replaceChildren(container);

    // Canvas size sync
    setTimeout(() => {
      canvas.width = container.clientWidth || 800;
      canvas.height = container.clientHeight || 500;
      visualizer?.start();
    }, 50);
  }

  function renderEqualizerView() {
    titleEl.textContent = t('music.equalizer', 'Equalizer');
    const eqPanel = h('div', { class: 'nx-music-eq-panel' });

    const presetSelect = h(
      'select',
      {
        class: 'nx-select',
        style: 'max-width: 200px;',
        onchange: (e) => {
          const p = /** @type {HTMLSelectElement} */ (e.target).value;
          engine.applyEqualizerPreset(p);
          saveSound();
          renderContent();
        },
      },
      ...Object.keys(EQ_PRESETS).map((preset) =>
        h('option', { value: preset, text: ctx.i18n.t(`eqPresets.${preset}`) }),
      ),
      h('option', { value: '', text: '–', hidden: true }), // own settings
    );
    const showPreset = () =>
      (presetSelect.value =
        Object.keys(EQ_PRESETS).find((p) => EQ_PRESETS[p].every((gain, i) => gain === engine.eqGains[i])) ?? '');
    showPreset();

    const bandsContainer = h('div', { class: 'nx-music-eq-sliders' });
    const bands = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];

    bands.forEach((freq, i) => {
      const currentGain = engine.eqGains[i];
      const gainLabel = h('span', { text: `${currentGain > 0 ? '+' : ''}${Math.round(currentGain)}dB` });
      const slider = h('input', {
        class: 'nx-music-eq-gain',
        'aria-label': `${freq} Hz`,
        type: 'range',
        min: '-12',
        max: '12',
        step: '1',
        value: String(currentGain),
        oninput: (e) => {
          const val = parseFloat(/** @type {HTMLInputElement} */ (e.target).value);
          engine.setEqualizer(engine.eqGains.map((gain, band) => (band === i ? val : gain)));
          showPreset();
          gainLabel.textContent = `${val > 0 ? '+' : ''}${val}dB`;
        },
        onchange: saveSound,
      });

      const freqText = freq >= 1000 ? `${freq / 1000}k` : `${freq}`;
      bandsContainer.append(h('div', { class: 'nx-music-eq-band' }, gainLabel, slider, h('span', { text: freqText })));
    });

    eqPanel.append(
      h(
        'div',
        { style: 'display: flex; gap: 12px; align-items: center;' },
        h('span', { text: ctx.i18n.t('music.eqPreset') }),
        presetSelect,
      ),
      bandsContainer,
    );
    contentArea.replaceChildren(eqPanel);
  }

  function renderLyricsView() {
    titleEl.textContent = t('music.lyrics', 'Lyrics');
    const track = engine.currentTrack;
    if (!track || !track.lyrics) {
      contentArea.replaceChildren(
        h(
          'div',
          { style: 'padding: 40px; text-align: center; color: var(--text-3);' },
          icon('file-text', { size: 48 }),
          h('p', { text: ctx.i18n.t('music.noLyrics') }),
        ),
      );
      return;
    }

    const parsedLyrics = parseLrcLyrics(track.lyrics);
    const lyricsContainer = h('div', { class: 'nx-music-lyrics-container' });
    // Without times there is nothing to follow, only to read.
    if (parsedLyrics.length === 0)
      lyricsContainer.append(h('div', { style: 'white-space: pre-wrap;', text: track.lyrics }));

    parsedLyrics.forEach((line) => {
      const lineEl = h('div', {
        class: 'nx-music-lyric-line',
        dataset: { time: String(line.time) },
        text: line.text,
        onclick: () => engine.seek(line.time),
      });
      lyricsContainer.append(lineEl);
    });

    contentArea.replaceChildren(lyricsContainer);
  }

  // Sleep timer modal
  async function openSleepTimerDialog() {
    const min = await ctx.dialog.prompt(t('music.sleepTimerPrompt', 'Sleep timer minutes (0 to cancel):'), '30');
    if (min !== null) {
      engine.setSleepTimer(parseInt(min, 10) || 0);
    }
  }

  // Update Player Bar State
  function updatePlayerBar() {
    const track = engine.currentTrack;
    if (track) {
      barTitle.textContent = track.title;
      barArtist.textContent = `${shown(track.artist)} — ${shown(track.album)}`;
      if (track.coverUrl) {
        barArt.replaceChildren(
          h('img', { src: track.coverUrl, style: 'width: 100%; height: 100%; border-radius: 6px; object-fit: cover;' }),
        );
      } else {
        barArt.replaceChildren(icon('music', { size: 24 }));
      }
    } else {
      barTitle.textContent = 'Nexus Music';
      barArtist.textContent = ctx.i18n.t('player.none');
      barArt.replaceChildren(icon('music', { size: 24 }));
    }

    btnPlay.replaceChildren(icon(engine.isPlaying ? 'pause' : 'play', { size: 20 }));
    const shuffle = t(`controls.shuffle.${engine.isShuffled ? 'on' : 'off'}`);
    btnShuffle.title = shuffle;
    btnShuffle.setAttribute('aria-label', shuffle);
    btnShuffle.setAttribute('aria-pressed', String(engine.isShuffled));
    btnShuffle.style.color = engine.isShuffled ? 'var(--accent)' : 'var(--text-3)';
    const repeat = t(`controls.repeat.${engine.repeatMode}`);
    btnRepeat.title = repeat;
    btnRepeat.setAttribute('aria-label', repeat);
    btnRepeat.setAttribute('aria-pressed', String(engine.repeatMode !== 'off'));
    btnRepeat.replaceChildren(
      icon('refresh', { size: 16 }),
      engine.repeatMode === 'one' ? h('span', { class: 'nx-music-repeat-one', text: '1' }) : '',
    );
    btnRepeat.style.color = engine.repeatMode !== 'off' ? 'var(--accent)' : 'var(--text-3)';
  }

  // Audio Engine Event Listeners
  btnPlay.onclick = () => engine.togglePlay();
  btnNext.onclick = () => engine.next();
  btnPrev.onclick = () => engine.previous();
  btnSkipBack.onclick = () => engine.skip(-15);
  btnSkipForward.onclick = () => engine.skip(30);
  btnShuffle.onclick = () => engine.setShuffle(!engine.isShuffled);
  btnRepeat.onclick = () => {
    const modes = ['all', 'one', 'off'];
    const nextMode = modes[(modes.indexOf(engine.repeatMode) + 1) % modes.length];
    engine.setRepeat(/** @type {any} */ (nextMode));
  };

  btnEq.onclick = () => {
    activeView = 'equalizer';
    renderSidebar();
    renderContent();
  };

  btnLyrics.onclick = () => {
    activeView = 'lyrics';
    renderSidebar();
    renderContent();
  };

  btnTimer.onclick = () => openSleepTimerDialog();

  volumeSlider.oninput = (e) => engine.setVolume(parseFloat(/** @type {HTMLInputElement} */ (e.target).value));
  volumeSlider.onchange = saveSound;

  progressBar.oninput = (e) => {
    const pct = parseFloat(/** @type {HTMLInputElement} */ (e.target).value) / 100;
    if (engine.duration > 0) {
      engine.seek(pct * engine.duration);
    }
  };

  engine.options.onError = (track) =>
    ctx.notifications.show({ title: 'Nexus Music', body: ctx.i18n.t('playFailed', { name: track.title }) });

  let lyricsTrack = engine.currentTrack;
  const unsubEngine = engine.subscribe(() => {
    updatePlayerBar();
    if (activeView === 'lyrics' && lyricsTrack !== engine.currentTrack) renderContent();
    lyricsTrack = engine.currentTrack;
    if (activeView === 'songs') {
      // update active playing track row
      const rows = contentArea.querySelectorAll('.nx-music-row');
      const tracks = getFilteredTracks();
      rows.forEach((r, idx) => {
        const tr = tracks[idx];
        if (tr && tr.id === engine.currentTrack?.id) r.classList.add('is-playing');
        else r.classList.remove('is-playing');
      });
    }
  });

  // eslint-disable-next-line no-restricted-syntax -- cleared in unmount
  const timeUpdateInterval = setInterval(() => {
    if (engine.duration > 0) {
      progressBar.value = String((engine.currentTime / engine.duration) * 100);
      timeCurrent.textContent = formatTime(engine.currentTime);
      timeTotal.textContent = formatTime(engine.duration);

      // Synced lyrics highlight
      if (activeView === 'lyrics') {
        const lines = contentArea.querySelectorAll('.nx-music-lyric-line');
        let currentLine = null;
        lines.forEach((l) => {
          const t = parseFloat(/** @type {HTMLElement} */ (l).dataset.time || '0');
          if (engine.currentTime >= t) {
            currentLine = l;
          }
        });
        if (currentLine) {
          lines.forEach((l) => l.classList.remove('is-active'));
          currentLine.classList.add('is-active');
          currentLine.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }
    } else {
      timeCurrent.textContent = '0:00';
      timeTotal.textContent = '0:00';
    }
  }, 400);

  // Initial renders
  renderSidebar();
  renderContent();
  updatePlayerBar();

  hostElement.append(container);
  /** @param {import('../../kernel/types').LaunchArgs} launched */
  const onLaunch = ({ scan }) => {
    if (scan) void scanVfsMusicFolder();
  };
  const scanned = scanVfsMusicFolder({ silent: args.restoredState !== undefined || !args.scan });
  if (args.restoredState === undefined) {
    if (args.intent?.path) void openTrack(args.intent.path);
  }

  // Return component mount contract
  return {
    onIntent: (intent) => {
      if (intent.path) void openTrack(intent.path);
    },
    onLaunch,
    saveState: () => ({}), // marks a reload, which must not start the opened file again
    unmount() {
      unsubEngine();
      engine.options.onError = undefined;
      // The player goes on after the window is closed and shows the covers of its queue.
      for (const t of library) if (t.coverUrl && !engine.queue.includes(t)) URL.revokeObjectURL(t.coverUrl);
      clearInterval(timeUpdateInterval);
      if (visualizer) visualizer.stop();
    },
  };
}
