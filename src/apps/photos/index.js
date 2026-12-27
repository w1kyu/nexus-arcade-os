// @ts-check
import { followFile } from '../../ui/document.js';
import { capturePointer, h, icon } from '../../ui/dom.js';
import { formatShortcut } from '../../ui/menu.js';
import { resolvePath } from '../../ui/paths.js';
import {
  applyAdjustments,
  cropCanvas,
  DEFAULT_ADJUSTMENTS,
  drawArrow,
  drawTextAnnotation,
  exportPhoto,
  flipCanvas,
  PHOTO_PRESETS,
  pixelateArea,
  rotateCanvas,
} from './editor.js';
import { parseExif } from './exif.js';
import './styles.css';

/**
 * @typedef {object} PhotoItem
 * @property {string} id
 * @property {string} name
 * @property {string} url
 * @property {string} [path]
 * @property {Blob} [blob]
 * @property {number} size
 * @property {number} width
 * @property {number} height
 * @property {number} date
 * @property {boolean} isFavorite
 * @property {import('./exif').ExifData | null} [exif]
 */

/** The formats a canvas can write. @type {Record<string, string>} */
const SAVE_TYPES = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
/** @param {string} name */
const extensionOf = (name) => name.slice(name.lastIndexOf('.') + 1).toLowerCase();

/** @type {import('../../kernel/types').AppModule['commands']} */
export const commands = {
  'photos.slideshow': (ctx) =>
    ctx.commands.execute('shell.launchApp', { appId: 'nexus.photos', args: { slideshow: true } }),
};

/** @type {import('../../kernel/types').AppModule['terminal']} */
export const terminal = {
  photos: async (ctx, io) => {
    const args = io.args[0] ? { path: resolvePath(io.args[0], io.cwd, ctx.fs.home) } : {};
    if (args.path && !(await ctx.fs.exists(args.path))) {
      io.err(`photos: ${ctx.i18n.t('notFound', { path: io.args[0] })}\n`);
      return 1;
    }
    await ctx.commands.execute('shell.launchApp', { appId: 'nexus.photos', args });
    return 0;
  },
};

/**
 * Nexus Photos main application.
 * @param {HTMLElement} container
 * @param {import('../../kernel/types').AppContext} ctx
 */
export async function mount(container, ctx, args = {}) {
  const picturesDir = `${ctx.fs.home}/Pictures`;
  const t = (key, fallback) => ctx.i18n.t(key, fallback);

  /** @type {PhotoItem[]} */
  let photos = [];
  /** Every object URL this window made; released on close. @type {Set<string>} */
  const objectUrls = new Set();
  /** @param {Blob} blob */
  const objectUrl = (blob) => {
    const url = URL.createObjectURL(blob);
    objectUrls.add(url);
    return url;
  };
  /** @type {'all' | 'favorites'} */
  let activeFilter = 'all';
  /** @type {'date' | 'name' | 'size'} */
  let sortBy = 'date';
  /** The photo in the viewer. @type {PhotoItem | null} */
  let viewed = null;
  let isSlideshow = false;
  /** @type {ReturnType<typeof setInterval> | null} */
  let slideshowInterval = null;

  // Viewer zoom & pan
  let zoomLevel = 1.0;
  let panX = 0;
  let panY = 0;
  let isPanning = false;
  let startPanX = 0;
  let startPanY = 0;
  let showMetaPanel = false;

  // Editor state
  /** @type {HTMLCanvasElement | null} */
  let editorCanvas = null;
  /** @type {HTMLCanvasElement | null} */
  let originalCanvas = null;
  let currentAdjustments = { ...DEFAULT_ADJUSTMENTS };
  let currentPreset = 'original';
  /** @type {'adjust' | 'crop' | 'annotate' | 'pixelate' | 'arrow' | 'text'} */
  let editorMode = 'adjust';
  let stripExifOnSave = false;
  let isEdited = false;
  /** The photo in the editor. A slideshow can already show another one behind it. @type {PhotoItem | null} */
  let edited = null;
  const file = followFile(ctx, {
    path: () => edited?.path ?? null,
    isDirty: () => true, // the editor keeps its picture, and Overwrite asks
    askReplace: (name) => ctx.i18n.t('confirmChanged', { name }),
    moved: (path) => void (edited && Object.assign(edited, { path, name: path.split('/').pop() })),
    removed: () => {},
    reload: () => {},
  });

  // Load favorites
  /** @type {string[]} */
  let favoriteIds = [];
  try {
    const favs = await ctx.storage.kv.get('favorites');
    if (Array.isArray(favs)) favoriteIds = favs;
  } catch {
    /* storage optional */
  }

  const root = h('div', { class: 'nx-photos' });

  // Gallery Header
  const header = h('header', { class: 'nx-photos-header' });
  const title = h('h2', { class: 'nx-photos-title', text: t('photos.title', 'Nexus Photos') });

  const filterSelect = h(
    'select',
    {
      'aria-label': ctx.i18n.t('photos.show'),
      class: 'nx-select',
      onchange: (e) => {
        activeFilter = /** @type {'all' | 'favorites'} */ (/** @type {HTMLSelectElement} */ (e.target).value);
        renderGallery();
      },
    },
    h('option', { value: 'all', text: t('photos.all', 'All Photos') }),
    h('option', { value: 'favorites', text: t('photos.favorites', 'Favorites') }),
  );

  const sortSelect = h(
    'select',
    {
      'aria-label': ctx.i18n.t('photos.sort'),
      class: 'nx-select',
      onchange: (e) => {
        sortBy = /** @type {'date' | 'name' | 'size'} */ (/** @type {HTMLSelectElement} */ (e.target).value);
        renderGallery();
      },
    },
    h('option', { value: 'date', text: t('photos.sortDate', 'Sort by Date') }),
    h('option', { value: 'name', text: t('photos.sortName', 'Sort by Name') }),
    h('option', { value: 'size', text: t('photos.sortSize', 'Sort by Size') }),
  );

  const importBtn = h(
    'button',
    {
      class: 'nx-btn is-primary',
      type: 'button',
      onclick: () => importPhotos(),
    },
    icon('plus', { size: 16 }),
    h('span', { text: t('photos.import', 'Import Photos') }),
  );

  const scanBtn = h(
    'button',
    {
      class: 'nx-btn is-ghost',
      type: 'button',
      title: ctx.i18n.t('photos.scan'),
      onclick: () => scanVfsPictures(),
    },
    icon('refresh', { size: 16 }),
  );

  header.append(
    h('div', { class: 'nx-photos-title-group' }, title, filterSelect, sortSelect),
    h('div', { class: 'nx-photos-toolbar' }, scanBtn, importBtn),
  );

  // Gallery Grid
  const gallery = h('main', { class: 'nx-photos-gallery' });
  root.append(header, gallery);

  // Lightbox Viewer Elements
  const viewer = h('div', { class: 'nx-photos-viewer', style: 'display: none;' });
  const viewerTopbar = h('div', { class: 'nx-photos-viewer-topbar' });
  const viewerBody = h('div', { class: 'nx-photos-viewer-body' });
  const viewport = h('div', { class: 'nx-photos-viewport' });
  const mainImg = /** @type {HTMLImageElement} */ (h('img', { class: 'nx-photos-main-img' }));
  const metaPanel = h('aside', { class: 'nx-photos-meta-panel', style: 'display: none;' });

  const btnPrev = h(
    'button',
    { class: 'nx-photos-nav nx-photos-nav-prev', type: 'button', title: ctx.i18n.t('photos.previous') },
    icon('chevron-left', { size: 24 }),
  );
  const btnNext = h(
    'button',
    { class: 'nx-photos-nav nx-photos-nav-next', type: 'button', title: ctx.i18n.t('photos.next') },
    icon('chevron-right', { size: 24 }),
  );

  viewport.append(mainImg, btnPrev, btnNext);
  viewerBody.append(viewport, metaPanel);
  viewer.append(viewerTopbar, viewerBody);
  root.append(viewer);

  // Viewer topbar controls
  const viewerTitle = h('span', { style: 'font-weight: 600; font-size: 14px;' });
  const btnCloseViewer = h(
    'button',
    { class: 'nx-btn is-ghost', type: 'button', title: ctx.i18n.t('photos.close') },
    icon('close', { size: 18 }),
  );
  const btnZoomIn = h(
    'button',
    { class: 'nx-btn is-ghost', type: 'button', title: ctx.i18n.t('photos.zoomIn') },
    icon('zoom-in', { size: 18 }),
  );
  const btnZoomOut = h(
    'button',
    { class: 'nx-btn is-ghost', type: 'button', title: ctx.i18n.t('photos.zoomOut') },
    icon('zoom-out', { size: 18 }),
  );
  const btnZoomFit = h(
    'button',
    { class: 'nx-btn is-ghost', type: 'button', title: ctx.i18n.t('photos.fit') },
    icon('maximize', { size: 18 }),
  );
  const btnSlideshow = h(
    'button',
    { class: 'nx-btn is-ghost', type: 'button', title: ctx.i18n.t('photos.slideshow') },
    icon('play', { size: 18 }),
  );
  const btnEdit = h(
    'button',
    { class: 'nx-btn is-ghost', type: 'button', title: ctx.i18n.t('photos.edit') },
    icon('edit', { size: 18 }),
  );
  const btnInfo = h(
    'button',
    { class: 'nx-btn is-ghost', type: 'button', title: ctx.i18n.t('photos.exif') },
    icon('info', { size: 18 }),
  );
  const btnWallpaper = h(
    'button',
    { class: 'nx-btn is-ghost', type: 'button', title: ctx.i18n.t('photos.wallpaper') },
    icon('wallpaper', { size: 18 }),
  );

  viewerTopbar.append(
    viewerTitle,
    h(
      'div',
      { style: 'display: flex; gap: 8px; align-items: center;' },
      btnZoomOut,
      btnZoomIn,
      btnZoomFit,
      btnSlideshow,
      btnEdit,
      btnWallpaper,
      btnInfo,
      btnCloseViewer,
    ),
  );

  // Editor View Elements
  const editor = h('div', { class: 'nx-photos-editor', style: 'display: none; outline: none;', tabindex: '-1' });
  const editorTopbar = h('div', { class: 'nx-photos-editor-topbar' });
  const editorWorkspace = h('div', { class: 'nx-photos-editor-workspace' });
  const canvasWrap = h('div', { class: 'nx-photos-editor-canvas-wrap' });
  const editorSidebar = h('aside', { class: 'nx-photos-editor-sidebar' });

  editorWorkspace.append(canvasWrap, editorSidebar);
  editor.append(editorTopbar, editorWorkspace);
  root.append(editor);

  // Editor controls topbar
  const btnCancelEdit = h('button', { class: 'nx-btn is-ghost', type: 'button', text: ctx.i18n.t('editor.cancel') });
  const btnUndo = h(
    'button',
    {
      class: 'nx-btn is-ghost',
      type: 'button',
      title: ctx.i18n.t('editor.undo', { keys: formatShortcut('Mod+Z') }),
      onclick: () => undoEdit(),
    },
    icon('undo'),
  );
  const btnSaveCopy = h('button', { class: 'nx-btn is-primary', type: 'button', text: ctx.i18n.t('editor.saveCopy') });
  const btnOverwrite = h('button', { class: 'nx-btn is-ghost', type: 'button', text: ctx.i18n.t('editor.overwrite') });
  editorTopbar.append(
    h('span', { style: 'font-weight: 700; font-size: 15px;', text: ctx.i18n.t('editor.title') }),
    h('div', { style: 'display: flex; gap: 8px;' }, btnUndo, btnCancelEdit, btnOverwrite, btnSaveCopy),
  );

  // Scan /Pictures in VFS
  async function scanVfsPictures() {
    try {
      const entries = await ctx.fs.list(picturesDir);
      let added = 0;
      for (const entry of entries) {
        if (entry.type === 'file' && /\.(jpg|jpeg|jfif|png|webp|gif|svg|bmp|avif|ico)$/i.test(entry.name)) {
          const path = entry.path;
          if (!photos.some((p) => p.path === path)) {
            const blob = /** @type {Blob} */ (await ctx.fs.readFile(path, { as: 'blob' }));
            const item = await createPhotoItem(blob, entry.name, path, entry.modified);
            photos.push(item);
            added++;
          }
        }
      }
      renderGallery();
      if (added > 0) {
        ctx.notifications.show({ title: 'Nexus Photos', body: ctx.i18n.t('messages.found', { count: added }) });
      }
    } catch {
      /* /Pictures empty */
    }
  }

  /**
   * Creates a photo item with dimensions, thumbnail and EXIF.
   * @param {Blob} blob
   * @param {string} name
   * @param {string} [path]
   * @param {number} [date]
   * @returns {Promise<PhotoItem>} width 0: the picture is damaged
   */
  async function createPhotoItem(blob, name, path, date = Date.now()) {
    const url = objectUrl(blob);
    let exif = null;
    if (/\.(jpg|jpeg|jfif)$/i.test(name)) {
      try {
        const buffer = await blob.arrayBuffer();
        exif = parseExif(buffer);
      } catch {
        /* ignore exif error */
      }
    }

    // Read dimensions via image element
    const dims = await new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
      img.onerror = () => resolve({ w: 0, h: 0 });
      img.src = url;
    });

    return {
      id: path || `photo-${Date.now()}-${Math.random()}`,
      name,
      url,
      path,
      blob,
      size: blob.size,
      width: dims.w,
      height: dims.h,
      date,
      isFavorite: favoriteIds.includes(path || name),
      exif,
    };
  }

  // Import files
  function importPhotos() {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = 'image/*,.jpg,.jpeg,.png,.webp,.gif';
    input.onchange = async () => {
      const files = input.files;
      if (!files || files.length === 0) return;
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        /** @type {string | undefined} */
        let path;
        try {
          const target = await ctx.fs.uniquePath(`${picturesDir}/${file.name}`); // cameras use a name again and again
          await ctx.fs.writeFile(target, file, { createParents: true });
          path = target;
        } catch (error) {
          ctx.log.warn('Could not save the picture', error);
          void ctx.dialog.alert(ctx.i18n.t('saveFailed', { name: file.name }));
        }
        photos.push(await createPhotoItem(file, path?.split('/').pop() ?? file.name, path));
      }
      renderGallery();
    };
    input.click();
  }

  /** The photos of the gallery in its order. */
  const shownPhotos = () =>
    photos
      .filter((p) => activeFilter !== 'favorites' || p.isFavorite)
      .sort((a, b) => {
        if (sortBy === 'name') return a.name.localeCompare(b.name, undefined, { numeric: true });
        return sortBy === 'size' ? b.size - a.size : b.date - a.date;
      });

  // Render gallery grid
  function renderGallery() {
    const list = shownPhotos();

    if (list.length === 0) {
      gallery.replaceChildren(
        h(
          'div',
          { style: 'grid-column: 1 / -1; padding: 60px; text-align: center; color: var(--text-3);' },
          icon('image', { size: 48 }),
          h('p', {
            style: 'margin-top: 12px; font-size: 15px;',
            text: ctx.i18n.t('photos.empty'),
          }),
        ),
      );
      return;
    }

    gallery.replaceChildren(
      ...list.map((photo) => {
        const card = h(
          'div',
          {
            class: 'nx-photos-thumb-card',
            onclick: () => openViewer(photo),
          },
          h('img', { class: 'nx-photos-thumb-img', src: photo.url, alt: photo.name, loading: 'lazy' }),
          h(
            'div',
            { class: 'nx-photos-thumb-meta' },
            h('span', { class: 'nx-photos-thumb-name', text: photo.name }),
            h(
              'button',
              {
                class: 'nx-photos-fav',
                type: 'button',
                title: ctx.i18n.t('photos.favorite'),
                'aria-pressed': String(Boolean(photo.isFavorite)),
                onclick: (e) => {
                  e.stopPropagation();
                  photo.isFavorite = !photo.isFavorite;
                  void saveFavorite(photo);
                  renderGallery();
                },
              },
              icon('star', {
                size: 16,
                style: photo.isFavorite ? 'color: var(--warning);' : 'color: var(--text-3);',
              }),
            ),
          ),
        );
        return card;
      }),
    );
  }

  /** @param {PhotoItem} photo */
  async function saveFavorite({ id, isFavorite }) {
    const change = (/** @type {unknown} */ stored) => {
      const others = (Array.isArray(stored) ? stored : []).filter((other) => other !== id);
      return isFavorite ? [...others, id] : others;
    };
    favoriteIds = change(favoriteIds);
    try {
      favoriteIds = await ctx.storage.kv.update('favorites', change); // another window may have changed it
    } catch {
      /* ignore */
    }
  }

  /** The person closed the viewer: a reload does not open the picture from Files again. */
  let closed = Boolean(/** @type {any} */ (args.restoredState)?.closed);

  // Open Lightbox Viewer
  /** @param {PhotoItem} photo */
  function openViewer(photo) {
    viewed = photo;
    mainImg.src = photo.url;
    // The browser shows this text in place of a damaged picture.
    mainImg.alt = photo.width ? photo.name : ctx.i18n.t('openFailed', { name: photo.name });
    viewerTitle.textContent = photo.name;
    zoomLevel = 1.0;
    panX = 0;
    panY = 0;
    applyViewerTransform();
    viewer.style.display = 'flex';
    renderMetadataPanel(photo);
  }

  function closeViewer() {
    viewer.style.display = 'none';
    if (slideshowInterval) {
      clearInterval(slideshowInterval);
      slideshowInterval = null;
      isSlideshow = false;
      btnSlideshow.replaceChildren(icon('play', { size: 18 }));
    }
  }

  function applyViewerTransform() {
    mainImg.style.transform = `translate(${panX}px, ${panY}px) scale(${zoomLevel})`;
  }

  function renderMetadataPanel(photo) {
    metaPanel.replaceChildren(
      h('div', { class: 'nx-photos-meta-heading', text: ctx.i18n.t('meta.details') }),
      h(
        'div',
        { class: 'nx-photos-meta-row' },
        h('span', { class: 'nx-photos-meta-label', text: ctx.i18n.t('meta.name') }),
        h('span', { class: 'nx-photos-meta-value', text: photo.name }),
      ),
      h(
        'div',
        { class: 'nx-photos-meta-row' },
        h('span', { class: 'nx-photos-meta-label', text: ctx.i18n.t('meta.dimensions') }),
        h('span', { class: 'nx-photos-meta-value', text: `${photo.width} × ${photo.height}` }),
      ),
      h(
        'div',
        { class: 'nx-photos-meta-row' },
        h('span', { class: 'nx-photos-meta-label', text: ctx.i18n.t('meta.size') }),
        h('span', { class: 'nx-photos-meta-value', text: `${(photo.size / 1024).toFixed(1)} KB` }),
      ),
    );

    if (photo.exif) {
      const ex = photo.exif;
      const rows = [
        [ctx.i18n.t('meta.make'), ex.make],
        [ctx.i18n.t('meta.model'), ex.model],
        [ctx.i18n.t('meta.lens'), ex.lensModel],
        [ctx.i18n.t('meta.exposure'), ex.exposureTime],
        [ctx.i18n.t('meta.aperture'), ex.fNumber && `f/${ex.fNumber}`],
        ['ISO:', ex.iso],
        [ctx.i18n.t('meta.focal'), ex.focalLength && `${ex.focalLength} mm`],
        [ctx.i18n.t('meta.taken'), ex.dateTime],
      ];
      metaPanel.append(
        h('div', { class: 'nx-photos-meta-heading', text: ctx.i18n.t('meta.camera') }),
        ...rows
          .filter(([, value]) => value)
          .map(([label, value]) =>
            h(
              'div',
              { class: 'nx-photos-meta-row' },
              h('span', { class: 'nx-photos-meta-label', text: label }),
              h('span', { class: 'nx-photos-meta-value', text: String(value) }),
            ),
          ),
      );

      if (ex.latitude !== undefined && ex.longitude !== undefined) {
        metaPanel.append(
          h('div', { class: 'nx-photos-meta-heading', text: ctx.i18n.t('meta.gps') }),
          h(
            'div',
            { class: 'nx-photos-meta-row' },
            h('span', { class: 'nx-photos-meta-label', text: ctx.i18n.t('meta.coordinates') }),
            h('span', { class: 'nx-photos-meta-value', text: `${ex.latitude.toFixed(5)}, ${ex.longitude.toFixed(5)}` }),
          ),
        );
      }
    }
  }

  // Pan & Zoom events
  viewport.addEventListener('wheel', (e) => {
    e.preventDefault();
    const zoomFactor = e.deltaY < 0 ? 1.15 : 0.85;
    zoomLevel = Math.max(0.2, Math.min(6.0, zoomLevel * zoomFactor));
    applyViewerTransform();
  });

  viewport.addEventListener('pointerdown', (e) => {
    if (e.button === 0) {
      isPanning = true;
      startPanX = e.clientX - panX;
      startPanY = e.clientY - panY;
      viewport.classList.add('is-dragging');
    }
  });

  window.addEventListener(
    'pointermove',
    (e) => {
      if (isPanning) {
        panX = e.clientX - startPanX;
        panY = e.clientY - startPanY;
        applyViewerTransform();
      }
    },
    { signal: ctx.signal },
  );

  window.addEventListener(
    'pointerup',
    () => {
      if (isPanning) {
        isPanning = false;
        viewport.classList.remove('is-dragging');
      }
    },
    { signal: ctx.signal },
  );

  btnZoomIn.onclick = () => {
    zoomLevel = Math.min(6.0, zoomLevel * 1.25);
    applyViewerTransform();
  };
  btnZoomOut.onclick = () => {
    zoomLevel = Math.max(0.2, zoomLevel / 1.25);
    applyViewerTransform();
  };
  btnZoomFit.onclick = () => {
    zoomLevel = zoomLevel === 1.0 ? 2.0 : 1.0;
    panX = 0;
    panY = 0;
    applyViewerTransform();
  };

  /** @param {number} by @param {boolean} [wrap]  after the last photo comes the first */
  function step(by, wrap = false) {
    const list = shownPhotos();
    const next = list[list.findIndex((p) => p === viewed) + by] ?? (wrap ? list[0] : null);
    if (next) openViewer(next);
  }
  btnPrev.onclick = () => step(-1);
  btnNext.onclick = () => step(1);
  btnCloseViewer.onclick = () => {
    closeViewer();
    closed = true;
    ctx.window?.stateChanged();
  };

  btnInfo.onclick = () => {
    showMetaPanel = !showMetaPanel;
    metaPanel.style.display = showMetaPanel ? 'flex' : 'none';
  };

  btnSlideshow.onclick = () => {
    isSlideshow = !isSlideshow;
    if (isSlideshow) {
      btnSlideshow.replaceChildren(icon('pause', { size: 18 }));
      // eslint-disable-next-line no-restricted-syntax -- closeViewer() clears it; unmount calls closeViewer()
      slideshowInterval = setInterval(() => step(1, true), 4000);
    } else {
      btnSlideshow.replaceChildren(icon('play', { size: 18 }));
      if (slideshowInterval) clearInterval(slideshowInterval);
      slideshowInterval = null;
    }
  };

  // Set as wallpaper intent
  btnWallpaper.onclick = async () => {
    const photo = viewed;
    // The wallpaper reads the file by its path ('image:<path>'); a blob URL dies with this window.
    if (photo?.path && ctx.system?.settings) {
      ctx.system.settings.set('system', 'wallpaper', `image:${photo.path}`);
      ctx.notifications.show({
        title: ctx.i18n.t('messages.wallpaper'),
        body: ctx.i18n.t('messages.wallpaperText', { name: photo.name }),
      });
    }
  };

  // Open Photo Editor
  btnEdit.onclick = () => {
    if (viewed) void openEditor(viewed);
  };

  /** @param {PhotoItem} photo */
  async function openEditor(photo) {
    currentAdjustments = { ...DEFAULT_ADJUSTMENTS };
    currentPreset = 'original';

    // Load original image into canvas
    const img = new Image();
    img.crossOrigin = 'anonymous';
    // Another app can have saved a newer picture than the gallery shows.
    const current = photo.path ? await file.readBytes(photo.path).catch(() => null) : null;
    const url = current ? URL.createObjectURL(current) : photo.url;
    img.src = url;
    try {
      await img.decode();
    } catch {
      void ctx.dialog.alert(ctx.i18n.t('openFailed', { name: photo.name }));
      return;
    } finally {
      if (current) URL.revokeObjectURL(url);
    }
    edited = photo;
    editor.style.display = 'flex';
    isEdited = false;
    clearUndo();
    btnOverwrite.disabled = !photo.path || !SAVE_TYPES[extensionOf(photo.name)];

    originalCanvas = document.createElement('canvas');
    originalCanvas.width = img.naturalWidth;
    originalCanvas.height = img.naturalHeight;
    const octx = originalCanvas.getContext('2d');
    if (octx) octx.drawImage(img, 0, 0);

    editorCanvas = document.createElement('canvas');
    editorCanvas.className = 'nx-photos-canvas';
    editorCanvas.width = originalCanvas.width;
    editorCanvas.height = originalCanvas.height;
    const ectx = editorCanvas.getContext('2d');
    if (ectx) ectx.drawImage(originalCanvas, 0, 0);

    canvasWrap.replaceChildren(editorCanvas);
    renderEditorSidebar();
    bindEditorDrawing();
  }

  function closeEditor() {
    isEdited = false;
    edited = null;
    clearUndo();
    editor.style.display = 'none';
  }

  btnCancelEdit.onclick = () => closeEditor();

  /** @param {string} path  its ending gives the format */
  async function saveEdited(path) {
    const type = SAVE_TYPES[extensionOf(path)];
    const blob = await exportPhoto(/** @type {HTMLCanvasElement} */ (editorCanvas), type, 0.92, stripExifOnSave);
    await file.write(path, blob, { createParents: true });
    return createPhotoItem(blob, path.slice(path.lastIndexOf('/') + 1), path);
  }

  btnSaveCopy.onclick = async () => {
    if (!editorCanvas || !edited) return;
    const { name } = edited;
    const newName = `Edited_${SAVE_TYPES[extensionOf(name)] ? name : `${name}.png`}`;
    try {
      const newItem = await saveEdited(await ctx.fs.uniquePath(`${picturesDir}/${newName}`));
      photos.push(newItem);
      renderGallery();
      closeEditor();
      ctx.notifications.show({
        title: ctx.i18n.t('messages.saved'),
        body: ctx.i18n.t('messages.savedTo', { path: newItem.path }),
      });
    } catch (error) {
      ctx.log.warn('Could not save the picture', error);
      void ctx.dialog.alert(ctx.i18n.t('saveFailed', { name: newName }));
    }
  };

  btnOverwrite.onclick = async () => {
    const photo = edited;
    if (!editorCanvas || !photo?.path) return;
    try {
      if (!(await file.mayWrite(photo.path))) return;
      const saved = await saveEdited(photo.path);
      URL.revokeObjectURL(photo.url);
      objectUrls.delete(photo.url);
      Object.assign(photo, saved, { id: photo.id, isFavorite: photo.isFavorite });
      openViewer(photo);
      renderGallery();
      closeEditor();
      ctx.notifications.show({
        title: ctx.i18n.t('messages.updated'),
        body: ctx.i18n.t('messages.overwrote', { path: photo.path }),
      });
    } catch (error) {
      ctx.log.warn('Could not save the picture', error);
      void ctx.dialog.alert(ctx.i18n.t('saveFailed', { name: photo.name }));
    }
  };

  // shortcut: 10 steps, because each may hold a whole picture (50 MB for 12 megapixels); store only the changed part for more
  const MAX_HISTORY = 10;
  /** @type {{ canvas: HTMLCanvasElement | null, adjustments: typeof currentAdjustments, preset: string, isEdited: boolean }[]} */
  let undoStack = [];
  /** The slider that moves now: its drag is one step. @type {string | null} */
  let movedSlider = null;

  function clearUndo() {
    undoStack = [];
    movedSlider = null;
    btnUndo.disabled = true;
  }

  /** Remembers the picture; call it before each change. Whoever draws on `originalCanvas` draws on a copy. */
  function pushUndo() {
    undoStack.push({ canvas: originalCanvas, adjustments: { ...currentAdjustments }, preset: currentPreset, isEdited });
    if (undoStack.length > MAX_HISTORY) undoStack.shift();
    movedSlider = null;
    btnUndo.disabled = false;
  }

  function undoEdit() {
    const step = undoStack.pop();
    if (!step) return;
    originalCanvas = step.canvas;
    currentAdjustments = step.adjustments;
    currentPreset = step.preset;
    movedSlider = null;
    updateEditorCanvas();
    renderEditorSidebar();
    isEdited = step.isEdited;
    btnUndo.disabled = !undoStack.length;
    editor.focus(); // the slider or button that had the focus is new or off
  }

  (container.closest('.nx-window') ?? container).addEventListener(
    'keydown',
    (/** @type {any} */ e) => {
      if (!edited || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.key.toLowerCase() !== 'z') return;
      e.preventDefault();
      undoEdit();
    },
    { signal: ctx.signal },
  );

  function updateEditorCanvas() {
    if (!originalCanvas || !editorCanvas) return;
    isEdited = true;
    const adjusted = applyAdjustments(originalCanvas, currentAdjustments);
    editorCanvas.width = adjusted.width;
    editorCanvas.height = adjusted.height;
    const ctx = editorCanvas.getContext('2d');
    if (ctx) ctx.drawImage(adjusted, 0, 0);
  }

  function renderEditorSidebar() {
    const rotateRow = h(
      'div',
      { style: 'display: flex; gap: 8px;' },
      h('button', {
        class: 'nx-btn',
        type: 'button',
        text: ctx.i18n.t('editor.rotate'),
        onclick: () => {
          if (originalCanvas) {
            pushUndo();
            originalCanvas = rotateCanvas(originalCanvas);
            updateEditorCanvas();
          }
        },
      }),
      h('button', {
        class: 'nx-btn',
        type: 'button',
        text: ctx.i18n.t('editor.flipH'),
        onclick: () => {
          if (originalCanvas) {
            pushUndo();
            originalCanvas = flipCanvas(originalCanvas, 'h');
            updateEditorCanvas();
          }
        },
      }),
      h('button', {
        class: 'nx-btn',
        type: 'button',
        text: ctx.i18n.t('editor.flipV'),
        onclick: () => {
          if (originalCanvas) {
            pushUndo();
            originalCanvas = flipCanvas(originalCanvas, 'v');
            updateEditorCanvas();
          }
        },
      }),
    );

    // Presets
    const presetSelect = h(
      'select',
      {
        'aria-label': ctx.i18n.t('photos.preset'),
        class: 'nx-select',
        onchange: (e) => {
          pushUndo();
          currentPreset = /** @type {HTMLSelectElement} */ (e.target).value;
          currentAdjustments = { ...PHOTO_PRESETS[currentPreset] };
          updateEditorCanvas();
          renderEditorSidebar();
        },
      },
      ...Object.keys(PHOTO_PRESETS).map((p) =>
        h('option', { value: p, text: ctx.i18n.t(`presets.${p}`), selected: p === currentPreset }),
      ),
    );

    // Sliders
    const makeSlider = (key, label, min, max) => {
      const valLabel = h('span', { text: String(currentAdjustments[key]) });
      const slider = h('input', {
        'aria-label': label,
        class: 'nx-slider',
        type: 'range',
        min: String(min),
        max: String(max),
        value: String(currentAdjustments[key]),
        onchange: () => (movedSlider = null),
        oninput: (e) => {
          if (movedSlider !== key) pushUndo();
          movedSlider = key;
          currentAdjustments[key] = parseFloat(/** @type {HTMLInputElement} */ (e.target).value);
          valLabel.textContent = String(currentAdjustments[key]);
          updateEditorCanvas();
        },
      });
      return h(
        'div',
        { class: 'nx-photos-slider-group' },
        h('div', { class: 'nx-photos-slider-header' }, h('span', { text: label }), valLabel),
        slider,
      );
    };

    // Annotate tools
    const toolSelect = h(
      'select',
      {
        'aria-label': ctx.i18n.t('photos.mode'),
        class: 'nx-select',
        onchange: (e) => {
          editorMode = /** @type {any} */ (/** @type {HTMLSelectElement} */ (e.target).value);
        },
      },
      h('option', { value: 'adjust', selected: editorMode === 'adjust', text: ctx.i18n.t('editor.toolAdjust') }),
      h('option', { value: 'arrow', selected: editorMode === 'arrow', text: ctx.i18n.t('editor.toolArrow') }),
      h('option', { value: 'text', selected: editorMode === 'text', text: ctx.i18n.t('editor.toolText') }),
      h('option', { value: 'pixelate', selected: editorMode === 'pixelate', text: ctx.i18n.t('editor.toolPixelate') }),
    );

    // Privacy EXIF Toggle
    const exifCheckbox = h('input', {
      type: 'checkbox',
      checked: stripExifOnSave,
      onchange: (e) => {
        stripExifOnSave = /** @type {HTMLInputElement} */ (e.target).checked;
      },
    });

    const exifToggle = h(
      'label',
      { style: 'display: flex; gap: 8px; align-items: center; font-size: 13px; cursor: pointer;' },
      exifCheckbox,
      h('span', { text: ctx.i18n.t('editor.stripExif') }),
    );

    editorSidebar.replaceChildren(
      h('div', {
        style: 'font-weight: 700; font-size: 13px; color: var(--accent);',
        text: ctx.i18n.t('editor.geometry'),
      }),
      rotateRow,
      h('div', {
        style: 'font-weight: 700; font-size: 13px; color: var(--accent);',
        text: ctx.i18n.t('editor.presets'),
      }),
      presetSelect,
      h('div', {
        style: 'font-weight: 700; font-size: 13px; color: var(--accent);',
        text: ctx.i18n.t('editor.adjustments'),
      }),
      makeSlider('brightness', ctx.i18n.t('editor.brightness'), -100, 100),
      makeSlider('contrast', ctx.i18n.t('editor.contrast'), -100, 100),
      makeSlider('saturation', ctx.i18n.t('editor.saturation'), -100, 100),
      makeSlider('warmth', ctx.i18n.t('editor.temperature'), -100, 100),
      makeSlider('vignette', ctx.i18n.t('editor.vignette'), 0, 100),
      makeSlider('blur', ctx.i18n.t('editor.blur'), 0, 20),
      h('div', {
        style: 'font-weight: 700; font-size: 13px; color: var(--accent);',
        text: ctx.i18n.t('editor.annotate'),
      }),
      toolSelect,
      exifToggle,
    );
  }

  // Bind drawing on editor canvas for annotations & pixelation
  let isDrawing = false;
  let startX = 0;
  let startY = 0;

  function bindEditorDrawing() {
    if (!editorCanvas) return;
    editorCanvas.onpointerdown = (e) => {
      if (editorMode === 'adjust') return;
      const rect = editorCanvas?.getBoundingClientRect();
      if (!rect || !editorCanvas) return;
      isDrawing = true;
      capturePointer(editorCanvas, e.pointerId); // a stroke may end beside the picture
      const scaleX = editorCanvas.width / rect.width;
      const scaleY = editorCanvas.height / rect.height;
      startX = (e.clientX - rect.left) * scaleX;
      startY = (e.clientY - rect.top) * scaleY;
    };

    editorCanvas.onpointerup = async (e) => {
      if (!isDrawing || !editorCanvas) return;
      isDrawing = false;
      const rect = editorCanvas.getBoundingClientRect();
      const scaleX = editorCanvas.width / rect.width;
      const scaleY = editorCanvas.height / rect.height;
      const endX = Math.min(editorCanvas.width, Math.max(0, (e.clientX - rect.left) * scaleX));
      const endY = Math.min(editorCanvas.height, Math.max(0, (e.clientY - rect.top) * scaleY));

      // On the unadjusted picture: the adjustments come on top of it, once.
      if (!originalCanvas) return;
      const scale = Math.max(1, Math.max(originalCanvas.width, originalCanvas.height) / 1000);
      const [width, height] = [Math.abs(endX - startX), Math.abs(endY - startY)];
      if (editorMode === 'pixelate' && !(width && height)) return;
      const text =
        editorMode === 'text' &&
        (await ctx.dialog.prompt(ctx.i18n.t('editor.annotationPrompt'), ctx.i18n.t('editor.annotationDefault')));
      if (editorMode === 'text' && !text) return;

      pushUndo();
      const canvas = (originalCanvas = cropCanvas(originalCanvas, 0, 0, originalCanvas.width, originalCanvas.height));
      if (editorMode === 'arrow') {
        drawArrow(canvas, startX, startY, endX, endY, undefined, 4 * scale);
      } else if (editorMode === 'pixelate') {
        pixelateArea(canvas, Math.min(startX, endX), Math.min(startY, endY), width, height, 12 * scale);
      } else if (text) {
        drawTextAnnotation(canvas, text, startX, startY, undefined, 24 * scale);
      }
      updateEditorCanvas();
    };
  }

  // Check params on boot (e.g. opened from Files or Wallpaper)
  const openPath = /** @type {string | undefined} */ (args.intent?.path ?? args.path);
  if (openPath) {
    ctx.fs
      .readFile(openPath, { as: 'blob' })
      .then(async (blob) => {
        const { modified } = await ctx.fs.stat(openPath);
        const name = openPath.split('/').pop() || 'Photo';
        const item = await createPhotoItem(/** @type {Blob} */ (blob), name, openPath, modified);
        photos.push(item);
        renderGallery();
        if (!closed) openViewer(item);
      })
      .catch((error) => {
        ctx.log.warn('Could not open the picture', error);
        void ctx.dialog.alert(ctx.i18n.t('openFailed', { name: openPath.split('/').pop() }));
      })
      .then(scanVfsPictures); // after it, or a picture from /Pictures appears twice
  } else {
    const scanned = scanVfsPictures();
    if (args.slideshow && args.restoredState === undefined) {
      void scanned.then(() => {
        if (!photos.length || !root.isConnected) return;
        openViewer(shownPhotos()[0]);
        btnSlideshow.click();
      });
    }
  }

  container.append(root);

  return {
    canClose: async () => !isEdited || ctx.dialog.confirm(ctx.i18n.t('confirmUnsaved')),
    saveState: () => ({ closed }),
    unmount() {
      closeViewer();
      for (const url of objectUrls) URL.revokeObjectURL(url);
      objectUrls.clear();
    },
  };
}
