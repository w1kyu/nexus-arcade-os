// @ts-check
import { h, icon } from '../../ui/dom.js';
import { resolvePath } from '../../ui/paths.js';
import {
  applyAdjustments,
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
  let sortAsc = false;
  let activeViewerIndex = -1;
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
    { class: 'nx-photos-nav nx-photos-nav-prev', type: 'button' },
    icon('chevron-left', { size: 24 }),
  );
  const btnNext = h(
    'button',
    { class: 'nx-photos-nav nx-photos-nav-next', type: 'button' },
    icon('chevron-right', { size: 24 }),
  );

  viewport.append(mainImg, btnPrev, btnNext);
  viewerBody.append(viewport, metaPanel);
  viewer.append(viewerTopbar, viewerBody);
  root.append(viewer);

  // Viewer topbar controls
  const viewerTitle = h('span', { style: 'font-weight: 600; font-size: 14px;' });
  const btnCloseViewer = h('button', { class: 'nx-btn is-ghost', type: 'button' }, icon('close', { size: 18 }));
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
  const editor = h('div', { class: 'nx-photos-editor', style: 'display: none;' });
  const editorTopbar = h('div', { class: 'nx-photos-editor-topbar' });
  const editorWorkspace = h('div', { class: 'nx-photos-editor-workspace' });
  const canvasWrap = h('div', { class: 'nx-photos-editor-canvas-wrap' });
  const editorSidebar = h('aside', { class: 'nx-photos-editor-sidebar' });

  editorWorkspace.append(canvasWrap, editorSidebar);
  editor.append(editorTopbar, editorWorkspace);
  root.append(editor);

  // Editor controls topbar
  const btnCancelEdit = h('button', { class: 'nx-btn is-ghost', type: 'button', text: ctx.i18n.t('editor.cancel') });
  const btnSaveCopy = h('button', { class: 'nx-btn is-primary', type: 'button', text: ctx.i18n.t('editor.saveCopy') });
  const btnOverwrite = h('button', { class: 'nx-btn is-ghost', type: 'button', text: ctx.i18n.t('editor.overwrite') });
  editorTopbar.append(
    h('span', { style: 'font-weight: 700; font-size: 15px;', text: ctx.i18n.t('editor.title') }),
    h('div', { style: 'display: flex; gap: 8px;' }, btnCancelEdit, btnOverwrite, btnSaveCopy),
  );

  // Scan /Pictures in VFS
  async function scanVfsPictures() {
    try {
      const entries = await ctx.fs.list(picturesDir);
      let added = 0;
      for (const entry of entries) {
        if (entry.type === 'file' && /\.(jpg|jpeg|png|webp|gif|svg|bmp)$/i.test(entry.name)) {
          const path = entry.path;
          if (!photos.some((p) => p.path === path)) {
            const blob = /** @type {Blob} */ (await ctx.fs.readFile(path, { as: 'blob' }));
            const item = await createPhotoItem(blob, entry.name, path);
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
   * @returns {Promise<PhotoItem>}
   */
  async function createPhotoItem(blob, name, path) {
    const url = objectUrl(blob);
    let exif = null;
    if (/\.(jpg|jpeg)$/i.test(name)) {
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
      img.onerror = () => resolve({ w: 800, h: 600 });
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
      date: Date.now(),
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
        const item = await createPhotoItem(file, file.name);
        photos.push(item);
        // Also copy to VFS /Pictures
        try {
          const path = await ctx.fs.uniquePath(`${picturesDir}/${file.name}`); // cameras use a name again and again
          await ctx.fs.writeFile(path, file, { createParents: true });
          item.path = path;
        } catch (error) {
          ctx.log.warn('Could not save the picture', error);
          void ctx.dialog.alert(ctx.i18n.t('saveFailed', { name: file.name }));
        }
      }
      renderGallery();
    };
    input.click();
  }

  // Render gallery grid
  function renderGallery() {
    let list = photos.filter((p) => {
      if (activeFilter === 'favorites') return p.isFavorite;
      return true;
    });

    list.sort((a, b) => {
      if (sortBy === 'name') return sortAsc ? a.name.localeCompare(b.name) : b.name.localeCompare(a.name);
      if (sortBy === 'size') return sortAsc ? a.size - b.size : b.size - a.size;
      return sortAsc ? a.date - b.date : b.date - a.date;
    });

    if (list.length === 0) {
      gallery.replaceChildren(
        h(
          'div',
          { style: 'grid-column: 1 / -1; padding: 60px; text-align: center; color: var(--nx-text-muted);' },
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
            onclick: () => openViewer(photos.indexOf(photo)),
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
                onclick: (e) => {
                  e.stopPropagation();
                  photo.isFavorite = !photo.isFavorite;
                  if (photo.isFavorite) {
                    if (!favoriteIds.includes(photo.id)) favoriteIds.push(photo.id);
                  } else {
                    favoriteIds = favoriteIds.filter((id) => id !== photo.id);
                  }
                  saveFavorites();
                  renderGallery();
                },
              },
              icon('star', {
                size: 16,
                style: photo.isFavorite ? 'color: #eab308;' : 'opacity: 0.35;',
              }),
            ),
          ),
        );
        return card;
      }),
    );
  }

  async function saveFavorites() {
    try {
      await ctx.storage.kv.set('favorites', favoriteIds);
    } catch {
      /* ignore */
    }
  }

  // Open Lightbox Viewer
  function openViewer(index) {
    if (index < 0 || index >= photos.length) return;
    activeViewerIndex = index;
    const photo = photos[index];
    mainImg.src = photo.url;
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
      // append() writes the word "null" for a missing value.
      const rows = [
        h('div', { class: 'nx-photos-meta-heading', text: ctx.i18n.t('meta.camera') }),
        ex.make
          ? h(
              'div',
              { class: 'nx-photos-meta-row' },
              h('span', { class: 'nx-photos-meta-label', text: ctx.i18n.t('meta.make') }),
              h('span', { class: 'nx-photos-meta-value', text: ex.make }),
            )
          : null,
        ex.model
          ? h(
              'div',
              { class: 'nx-photos-meta-row' },
              h('span', { class: 'nx-photos-meta-label', text: ctx.i18n.t('meta.model') }),
              h('span', { class: 'nx-photos-meta-value', text: ex.model }),
            )
          : null,
        ex.lensModel
          ? h(
              'div',
              { class: 'nx-photos-meta-row' },
              h('span', { class: 'nx-photos-meta-label', text: ctx.i18n.t('meta.lens') }),
              h('span', { class: 'nx-photos-meta-value', text: ex.lensModel }),
            )
          : null,
        ex.exposureTime
          ? h(
              'div',
              { class: 'nx-photos-meta-row' },
              h('span', { class: 'nx-photos-meta-label', text: ctx.i18n.t('meta.exposure') }),
              h('span', { class: 'nx-photos-meta-value', text: ex.exposureTime }),
            )
          : null,
        ex.fNumber
          ? h(
              'div',
              { class: 'nx-photos-meta-row' },
              h('span', { class: 'nx-photos-meta-label', text: ctx.i18n.t('meta.aperture') }),
              h('span', { class: 'nx-photos-meta-value', text: `f/${ex.fNumber}` }),
            )
          : null,
        ex.iso
          ? h(
              'div',
              { class: 'nx-photos-meta-row' },
              h('span', { class: 'nx-photos-meta-label', text: 'ISO:' }),
              h('span', { class: 'nx-photos-meta-value', text: String(ex.iso) }),
            )
          : null,
        ex.focalLength
          ? h(
              'div',
              { class: 'nx-photos-meta-row' },
              h('span', { class: 'nx-photos-meta-label', text: ctx.i18n.t('meta.focal') }),
              h('span', { class: 'nx-photos-meta-value', text: `${ex.focalLength} mm` }),
            )
          : null,
        ex.dateTime
          ? h(
              'div',
              { class: 'nx-photos-meta-row' },
              h('span', { class: 'nx-photos-meta-label', text: ctx.i18n.t('meta.taken') }),
              h('span', { class: 'nx-photos-meta-value', text: ex.dateTime }),
            )
          : null,
      ];
      metaPanel.append(...rows.filter((row) => row !== null));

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

  btnPrev.onclick = () => {
    if (activeViewerIndex > 0) openViewer(activeViewerIndex - 1);
  };
  btnNext.onclick = () => {
    if (activeViewerIndex + 1 < photos.length) openViewer(activeViewerIndex + 1);
  };
  btnCloseViewer.onclick = () => closeViewer();

  btnInfo.onclick = () => {
    showMetaPanel = !showMetaPanel;
    metaPanel.style.display = showMetaPanel ? 'flex' : 'none';
  };

  btnSlideshow.onclick = () => {
    isSlideshow = !isSlideshow;
    if (isSlideshow) {
      btnSlideshow.replaceChildren(icon('pause', { size: 18 }));
      // eslint-disable-next-line no-restricted-syntax -- closeViewer() clears it; unmount calls closeViewer()
      slideshowInterval = setInterval(() => {
        let nextIdx = activeViewerIndex + 1;
        if (nextIdx >= photos.length) nextIdx = 0;
        openViewer(nextIdx);
      }, 4000);
    } else {
      btnSlideshow.replaceChildren(icon('play', { size: 18 }));
      if (slideshowInterval) clearInterval(slideshowInterval);
      slideshowInterval = null;
    }
  };

  // Set as wallpaper intent
  btnWallpaper.onclick = async () => {
    const photo = photos[activeViewerIndex];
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
    if (activeViewerIndex < 0) return;
    openEditor(photos[activeViewerIndex]);
  };

  async function openEditor(photo) {
    editor.style.display = 'flex';
    currentAdjustments = { ...DEFAULT_ADJUSTMENTS };
    currentPreset = 'original';

    // Load original image into canvas
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = photo.url;
    await img.decode();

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
    editor.style.display = 'none';
  }

  btnCancelEdit.onclick = () => closeEditor();

  btnSaveCopy.onclick = async () => {
    if (!editorCanvas || activeViewerIndex < 0) return;
    const photo = photos[activeViewerIndex];
    const blob = await exportPhoto(editorCanvas, 'image/jpeg', 0.92, stripExifOnSave);
    const newName = `Edited_${photo.name}`;
    const newPath = `${picturesDir}/${newName}`;
    try {
      await ctx.fs.writeFile(newPath, blob, { createParents: true });
      const newItem = await createPhotoItem(blob, newName, newPath);
      photos.push(newItem);
      renderGallery();
      closeEditor();
      ctx.notifications.show({
        title: ctx.i18n.t('messages.saved'),
        body: ctx.i18n.t('messages.savedTo', { path: newPath }),
      });
    } catch (err) {
      console.warn('Save error:', err);
    }
  };

  btnOverwrite.onclick = async () => {
    if (!editorCanvas || activeViewerIndex < 0) return;
    const photo = photos[activeViewerIndex];
    const blob = await exportPhoto(editorCanvas, 'image/jpeg', 0.92, stripExifOnSave);
    if (photo.path) {
      try {
        await ctx.fs.writeFile(photo.path, blob);
        photo.blob = blob;
        URL.revokeObjectURL(photo.url);
        objectUrls.delete(photo.url);
        photo.url = objectUrl(blob);
        mainImg.src = photo.url;
        renderGallery();
        closeEditor();
        ctx.notifications.show({
          title: ctx.i18n.t('messages.updated'),
          body: ctx.i18n.t('messages.overwrote', { path: photo.path }),
        });
      } catch (err) {
        console.warn('Overwrite error:', err);
      }
    }
  };

  function updateEditorCanvas() {
    if (!originalCanvas || !editorCanvas) return;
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
        oninput: (e) => {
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
      h('option', { value: 'adjust', text: ctx.i18n.t('editor.toolAdjust') }),
      h('option', { value: 'arrow', text: ctx.i18n.t('editor.toolArrow') }),
      h('option', { value: 'text', text: ctx.i18n.t('editor.toolText') }),
      h('option', { value: 'pixelate', text: ctx.i18n.t('editor.toolPixelate') }),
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
      h('div', { style: 'font-weight: 700; font-size: 13px; color: #818cf8;', text: ctx.i18n.t('editor.geometry') }),
      rotateRow,
      h('div', { style: 'font-weight: 700; font-size: 13px; color: #818cf8;', text: ctx.i18n.t('editor.presets') }),
      presetSelect,
      h('div', { style: 'font-weight: 700; font-size: 13px; color: #818cf8;', text: ctx.i18n.t('editor.adjustments') }),
      makeSlider('brightness', ctx.i18n.t('editor.brightness'), -100, 100),
      makeSlider('contrast', ctx.i18n.t('editor.contrast'), -100, 100),
      makeSlider('saturation', ctx.i18n.t('editor.saturation'), -100, 100),
      makeSlider('warmth', ctx.i18n.t('editor.temperature'), -100, 100),
      makeSlider('vignette', ctx.i18n.t('editor.vignette'), 0, 100),
      makeSlider('blur', ctx.i18n.t('editor.blur'), 0, 20),
      h('div', { style: 'font-weight: 700; font-size: 13px; color: #818cf8;', text: ctx.i18n.t('editor.annotate') }),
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
      const endX = (e.clientX - rect.left) * scaleX;
      const endY = (e.clientY - rect.top) * scaleY;

      if (editorMode === 'arrow') {
        drawArrow(editorCanvas, startX, startY, endX, endY);
        if (originalCanvas) {
          const octx = originalCanvas.getContext('2d');
          if (octx) octx.drawImage(editorCanvas, 0, 0);
        }
      } else if (editorMode === 'pixelate') {
        const x = Math.min(startX, endX);
        const y = Math.min(startY, endY);
        const w = Math.abs(endX - startX);
        const h = Math.abs(endY - startY);
        pixelateArea(editorCanvas, x, y, w, h);
        if (originalCanvas) {
          pixelateArea(originalCanvas, x, y, w, h);
        }
      } else if (editorMode === 'text') {
        const text = await ctx.dialog.prompt(
          ctx.i18n.t('editor.annotationPrompt'),
          ctx.i18n.t('editor.annotationDefault'),
        );
        if (text) {
          drawTextAnnotation(editorCanvas, text, startX, startY);
          if (originalCanvas) drawTextAnnotation(originalCanvas, text, startX, startY);
        }
      }
    };
  }

  // Check params on boot (e.g. opened from Files or Wallpaper)
  const openPath = /** @type {string | undefined} */ (args.intent?.path ?? args.path);
  if (openPath) {
    ctx.fs
      .readFile(openPath, { as: 'blob' })
      .then(async (blob) => {
        const item = await createPhotoItem(/** @type {Blob} */ (blob), openPath.split('/').pop() || 'Photo', openPath);
        photos.push(item);
        renderGallery();
        openViewer(photos.indexOf(item));
      })
      .catch(() => {})
      .then(scanVfsPictures); // after it, or a picture from /Pictures appears twice
  } else {
    const scanned = scanVfsPictures();
    if (args.slideshow && !args.restoredState) {
      void scanned.then(() => {
        if (!photos.length || !root.isConnected) return;
        openViewer(0);
        btnSlideshow.click();
      });
    }
  }

  container.append(root);

  return {
    saveState: () => ({}), // tells a reload from a launch
    unmount() {
      closeViewer();
      for (const url of objectUrls) URL.revokeObjectURL(url);
      objectUrls.clear();
    },
  };
}
