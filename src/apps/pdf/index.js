// @ts-check
import { emptyState } from '../../ui/components.js';
import { h, icon } from '../../ui/dom.js';
import { createDrafts } from '../../ui/drafts.js';
import { draggedPaths, PATHS_MIME } from '../../ui/file-icons.js';
import { baseName, resolvePath } from '../../ui/paths.js';
import { addPage, createPdfDoc, generatePdfBinary, movePage, removePage, rotatePage } from './model.js';
import './styles.css';

const KEEP_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Commands exported by nexus.pdf.
 * @type {import('../../kernel/types').AppModule['commands']}
 */
export const commands = {
  'pdf.open': (ctx) => ctx.commands.execute('shell.launchApp', { appId: 'nexus.pdf' }),
};

/** @type {import('../../kernel/types').AppModule['terminal']} */
export const terminal = {
  pdf: async (ctx, io) => {
    const paths = io.args.map((path) => resolvePath(path, io.cwd, ctx.fs.home));
    await ctx.commands.execute('shell.launchApp', { appId: 'nexus.pdf', args: { paths } });
    return 0;
  },
};

/**
 * Main application mount for PDF Tools.
 * @type {import('../../kernel/types').AppModule['mount']}
 */
export async function mount(container, ctx, args) {
  const t = (/** @type {string} */ key, /** @type {Record<string, unknown>=} */ vars) => ctx.i18n.t(key, vars);
  const fs = /** @type {any} */ (ctx.fs);

  const restored = args.restoredState;
  let currentPath = /** @type {string | null} */ (null);

  let doc = createPdfDoc(t('app.untitled', 'Untitled Document'));
  /** The pages have changed since they were last saved as a PDF. */
  let isDirty = false;
  /** `doc.pdfBytes` was made from the pages, not read from a file. */
  let isFromPages = false;

  const drafts = createDrafts(ctx);
  /** The pages whose image is stored. @type {Set<string>} */
  const stored = new Set();
  /**
   * The session is written with every change of a window, also of other apps: it has only the list of the
   * unsaved pages, and each image is stored once.
   * @param {import('./model.js').ScannedPage[]} pages
   */
  function storeImages(pages) {
    for (const { id, dataUrl } of pages) if (!stored.has(id)) drafts.set(id, () => ({ dataUrl, date: Date.now() }));
    const gone = [...stored].filter((id) => !pages.some((page) => page.id === id));
    stored.clear();
    for (const { id } of pages) stored.add(id);
    return Promise.all(gone.map((id) => drafts.drop(id)));
  }

  /** A PDF made from the old pages is out of date; the session keeps the unsaved pages. */
  function pagesChanged() {
    doc.pdfBytes = null;
    isDirty = doc.pages.length > 0;
    void storeImages(doc.pages);
    ctx.window?.stateChanged();
  }

  /** Asks before unsaved pages are lost. */
  const mayDiscard = async () => !isDirty || ctx.dialog.confirm(t('dialog.confirmUnsaved'));

  // ─── DOM Elements ────────────────────────────────────────────────────────
  const root = h('div', { class: 'nx-pdf' });

  // Main Workspace
  const workspace = h('div', { class: 'nx-pdf-workspace' });

  // Viewer elements
  const viewerContainer = h('div', { class: 'nx-pdf-viewer-container', style: 'display: none;' });
  const pdfFrame = /** @type {HTMLIFrameElement} */ (h('iframe', { class: 'nx-pdf-frame', title: t('viewer.frame') }));
  const noPdf = emptyState({ icon: 'file-text', title: t('viewer.noDocument'), text: t('viewer.openPrompt') });
  viewerContainer.append(noPdf, pdfFrame);

  // Combiner elements
  const combinerContainer = h('div', { class: 'nx-pdf-combiner-view' });

  workspace.append(viewerContainer, combinerContainer);

  // ─── Render Combiner Grid ────────────────────────────────────────────────
  function renderCombinerGrid() {
    combinerContainer.innerHTML = '';

    if (doc.pages.length === 0) {
      const dropzone = h('div', { class: 'nx-pdf-empty-dropzone' }, [
        icon('file-text', { size: 48 }),
        h(
          'span',
          { style: 'font-size: 14px; font-weight: 500;' },
          t('combiner.emptyPrompt', 'Drop images here or click Add Images'),
        ),
      ]);
      dropzone.addEventListener('click', promptAddImages);
      combinerContainer.appendChild(dropzone);
      return;
    }

    const grid = h('div', { class: 'nx-pdf-pages-grid' });

    doc.pages.forEach((page, idx) => {
      const card = h('div', { class: 'nx-pdf-page-card' });

      // Thumbnail
      const thumbWrapper = h('div', { class: 'nx-pdf-page-thumb-wrapper' });
      const badge = h('span', { class: 'nx-pdf-page-badge' }, `${idx + 1}`);
      const img = /** @type {HTMLImageElement} */ (
        h('img', {
          class: 'nx-pdf-page-thumb',
          src: page.dataUrl,
          style: `transform: rotate(${page.rotation}deg);`,
          alt: page.name,
        })
      );
      thumbWrapper.append(img, badge);

      // Actions bar
      const actions = h('div', { class: 'nx-pdf-page-actions' });

      const rotateBtn = h('button', { class: 'nx-btn is-xs is-icon', title: t('combiner.rotate', 'Rotate 90°') }, [
        icon('rotate-cw', { size: 14 }),
      ]);
      rotateBtn.addEventListener('click', () => {
        rotatePage(doc, idx);
        pagesChanged();
        img.style.transform = `rotate(${page.rotation}deg)`;
      });

      const moveUpBtn = h(
        'button',
        {
          class: 'nx-btn is-xs is-icon',
          title: t('combiner.moveUp', 'Move up'),
          disabled: idx === 0,
        },
        [icon('chevron-left', { size: 14 })],
      );
      moveUpBtn.addEventListener('click', () => {
        movePage(doc, idx, idx - 1);
        pagesChanged();
        renderCombinerGrid();
      });

      const moveDownBtn = h(
        'button',
        {
          class: 'nx-btn is-xs is-icon',
          title: t('combiner.moveDown', 'Move down'),
          disabled: idx === doc.pages.length - 1,
        },
        [icon('chevron-right', { size: 14 })],
      );
      moveDownBtn.addEventListener('click', () => {
        movePage(doc, idx, idx + 1);
        pagesChanged();
        renderCombinerGrid();
      });

      const deleteBtn = h('button', { class: 'nx-btn is-xs is-icon', title: t('combiner.delete', 'Remove') }, [
        icon('trash', { size: 14 }),
      ]);
      deleteBtn.addEventListener('click', () => {
        removePage(doc, idx);
        pagesChanged();
        renderCombinerGrid();
      });

      actions.append(rotateBtn, moveUpBtn, moveDownBtn, deleteBtn);
      card.append(thumbWrapper, actions);
      grid.appendChild(card);
    });

    combinerContainer.appendChild(grid);
  }

  function setViewMode(mode) {
    noPdf.hidden = !!doc.pdfBlobUrl;
    pdfFrame.hidden = !doc.pdfBlobUrl;
    if (mode === 'viewer') {
      viewerContainer.style.display = 'flex';
      combinerContainer.style.display = 'none';
      viewerModeBtn.setAttribute('aria-pressed', 'true');
      combinerModeBtn.setAttribute('aria-pressed', 'false');
    } else {
      viewerContainer.style.display = 'none';
      combinerContainer.style.display = 'flex';
      viewerModeBtn.setAttribute('aria-pressed', 'false');
      combinerModeBtn.setAttribute('aria-pressed', 'true');
      renderCombinerGrid();
    }
  }

  // ─── Actions ─────────────────────────────────────────────────────────────
  async function promptAddImages() {
    const paths = await ctx.dialog.openFile({ accept: ['.png', '.jpg', '.jpeg', '.webp'], multiple: true });
    for (const path of /** @type {string[]} */ (paths ?? [])) await importImageFile(path);
  }

  async function importImageFile(filePath) {
    const name = baseName(filePath);
    try {
      const data = await fs.readFile(filePath);
      const ext = name.split('.').pop()?.toLowerCase() || 'png';
      const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'webp' ? 'image/webp' : 'image/png';
      const blob = new Blob([data], { type: mime });
      await importImage(name, typeof data === 'string' && data.startsWith('data:') ? data : await blobToDataUrl(blob));
    } catch {
      await ctx.dialog.alert(t('dialog.openFailed', { name }));
    }
  }

  /** Adds an image as the last page; throws when the data is not an image. */
  async function importImage(name, dataUrl) {
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = reject;
      img.src = dataUrl;
    });
    addPage(doc, name, dataUrl, img.naturalWidth, img.naturalHeight);
    pagesChanged();
    setViewMode('combiner');
  }

  /** Opens PDFs in the viewer and adds images as pages, in the given order. @param {string[]} paths */
  async function openPaths(paths) {
    for (const path of paths) await (/\.pdf$/i.test(path) ? loadPdf(path) : importImageFile(path));
  }

  root.addEventListener('dragover', (e) => {
    const types = e.dataTransfer?.types ?? [];
    if (types.includes(PATHS_MIME) || types.includes('Files')) e.preventDefault();
  });
  root.addEventListener('drop', async (e) => {
    const dt = e.dataTransfer;
    if (!dt) return;
    e.preventDefault();
    if (dt.types.includes(PATHS_MIME)) return openPaths(draggedPaths(dt.getData(PATHS_MIME)));
    for (const file of [...dt.files]) {
      if (/\.pdf$/i.test(file.name)) {
        showPdf(new Uint8Array(await file.arrayBuffer()), file.name, null);
        continue;
      }
      try {
        await importImage(file.name, await blobToDataUrl(file));
      } catch {
        await ctx.dialog.alert(t('dialog.openFailed', { name: file.name }));
      }
    }
  });

  function blobToDataUrl(blob) {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(/** @type {string} */ (reader.result));
      reader.readAsDataURL(blob);
    });
  }

  async function openPdfFile() {
    const path = await ctx.dialog.openFile({ accept: ['.pdf'] });
    if (typeof path === 'string') await loadPdf(path);
  }

  /** @param {any} bytes @param {string} name @param {string | null} path null for a file of the computer */
  function showPdf(bytes, name, path) {
    const blob = new Blob([bytes], { type: 'application/pdf' });
    if (doc.pdfBlobUrl) {
      URL.revokeObjectURL(doc.pdfBlobUrl);
    }
    doc.pdfBlobUrl = URL.createObjectURL(blob);
    doc.pdfBytes = bytes;
    isFromPages = false;
    doc.title = name.replace(/\.pdf$/i, '') || t('viewer.document');
    pdfFrame.src = doc.pdfBlobUrl;
    currentPath = path;
    setViewMode('viewer');
    ctx.window?.stateChanged();
  }

  async function loadPdf(filePath) {
    try {
      showPdf(await fs.readFile(filePath), baseName(filePath), filePath);
    } catch {
      ctx.dialog.alert(t('dialog.errorLoading', 'Could not read PDF file'));
    }
  }

  async function compileAndPreviewPdf() {
    if (doc.pages.length === 0) {
      ctx.dialog.alert(t('dialog.noPages'));
      return;
    }
    try {
      const pdfBytes = await generatePdfBinary(doc);
      doc.pdfBytes = pdfBytes;
      isFromPages = true;
      const blob = new Blob([pdfBytes], { type: 'application/pdf' });
      if (doc.pdfBlobUrl) {
        URL.revokeObjectURL(doc.pdfBlobUrl);
      }
      doc.pdfBlobUrl = URL.createObjectURL(blob);
      pdfFrame.src = doc.pdfBlobUrl;
      setViewMode('viewer');
      ctx.notify({ title: t('dialog.generatedSuccess', 'PDF document generated successfully') });
    } catch (err) {
      ctx.dialog.alert(t('dialog.generateFailed', { error: err.message }));
    }
  }

  /** Makes the PDF of the pages when it is needed; false when there is nothing to save or print. */
  async function ensurePdf() {
    // Next to the pages, Save and Print mean the pages, also when another PDF is open in the viewer.
    const showsPages = combinerContainer.style.display !== 'none' && doc.pages.length > 0;
    if (!doc.pdfBytes || (showsPages && !isFromPages)) {
      if (doc.pages.length > 0) {
        await compileAndPreviewPdf();
        if (!isFromPages || !doc.pdfBytes) return false;
      } else {
        ctx.dialog.alert(t('dialog.noPdf'));
        return false;
      }
    }
    return true;
  }

  async function savePdfToVfs() {
    if (!(await ensurePdf())) return;
    const bytes = doc.pdfBytes;
    const path = await ctx.dialog.saveFile({ suggestedName: `${doc.title || 'document'}.pdf` });
    if (typeof path === 'string') {
      try {
        await fs.writeFile(path, bytes);
      } catch {
        await ctx.dialog.alert(t('dialog.saveFailed', { name: baseName(path) }));
        return;
      }
      if (isFromPages && doc.pdfBytes === bytes) {
        isDirty = false;
        void storeImages([]);
        ctx.window?.stateChanged();
      }
      ctx.notify({ title: t('dialog.saved') });
    }
  }

  // ─── Toolbar ─────────────────────────────────────────────────────────────
  const toolbar = h('div', { class: 'nx-pdf-toolbar' });

  // View switch buttons
  const combinerModeBtn = h('button', { class: 'nx-btn is-xs', 'aria-pressed': 'true' }, [
    icon('copy'),
    h('span', {}, t('viewer.combiner')),
  ]);
  combinerModeBtn.addEventListener('click', () => setViewMode('combiner'));

  const viewerModeBtn = h('button', { class: 'nx-btn is-xs' }, [icon('eye'), h('span', {}, t('viewer.viewer'))]);
  viewerModeBtn.addEventListener('click', () => setViewMode('viewer'));

  // Main actions
  const openBtn = h('button', { class: 'nx-btn is-xs' }, [
    icon('folder'),
    h('span', {}, t('toolbar.open', 'Open PDF')),
  ]);
  openBtn.addEventListener('click', openPdfFile);

  const addImgBtn = h('button', { class: 'nx-btn is-xs' }, [
    icon('plus'),
    h('span', {}, t('toolbar.addImages', 'Add Images')),
  ]);
  addImgBtn.addEventListener('click', promptAddImages);

  const generateBtn = h('button', { class: 'nx-btn is-xs is-primary' }, [
    icon('file-text'),
    h('span', {}, t('toolbar.generatePdf', 'Create PDF')),
  ]);
  generateBtn.addEventListener('click', compileAndPreviewPdf);

  const saveBtn = h('button', { class: 'nx-btn is-xs' }, [
    icon('download'),
    h('span', {}, t('toolbar.download', 'Save PDF')),
  ]);
  saveBtn.addEventListener('click', savePdfToVfs);

  const printBtn = h('button', { class: 'nx-btn is-xs' }, [
    icon('printer'),
    h('span', {}, t('toolbar.print', 'Print')),
  ]);
  printBtn.addEventListener('click', async () => {
    const before = pdfFrame.src;
    if (!(await ensurePdf())) return;
    setViewMode('viewer'); // a hidden frame prints nothing
    if (pdfFrame.src !== before) await new Promise((done) => pdfFrame.addEventListener('load', done, { once: true }));
    pdfFrame.contentWindow?.print();
  });

  const clearBtn = h('button', { class: 'nx-btn is-xs' }, [
    icon('trash'),
    h('span', {}, t('toolbar.clear', 'Clear All')),
  ]);
  clearBtn.addEventListener('click', async () => {
    if (doc.pages.length > 0) {
      const ok = await ctx.dialog.confirm(t('dialog.confirmClear', 'Clear all loaded pages?'));
      if (!ok) return;
    }
    doc.pages = [];
    pagesChanged();
    renderCombinerGrid();
  });

  // Page Size & Orientation selectors
  const sizeSelect = /** @type {HTMLSelectElement} */ (
    h('select', { 'aria-label': t('toolbar.pageSize'), class: 'nx-select is-xs' }, [
      h('option', { value: 'a4' }, 'A4'),
      h('option', { value: 'letter' }, 'US Letter'),
      h('option', { value: 'auto' }, t('toolbar.fitImage')),
    ])
  );
  sizeSelect.value = doc.pageSize;
  sizeSelect.addEventListener('change', () => {
    doc.pageSize = /** @type {any} */ (sizeSelect.value);
    if (doc.pages.length) pagesChanged();
  });

  const orientSelect = /** @type {HTMLSelectElement} */ (
    h('select', { 'aria-label': t('toolbar.orientation'), class: 'nx-select is-xs' }, [
      h('option', { value: 'portrait' }, t('toolbar.portrait', 'Portrait')),
      h('option', { value: 'landscape' }, t('toolbar.landscape', 'Landscape')),
    ])
  );
  orientSelect.value = doc.orientation;
  orientSelect.addEventListener('change', () => {
    doc.orientation = /** @type {any} */ (orientSelect.value);
    if (doc.pages.length) pagesChanged();
  });

  toolbar.append(
    h('div', { class: 'nx-pdf-group' }, [
      combinerModeBtn,
      viewerModeBtn,
      openBtn,
      addImgBtn,
      generateBtn,
      saveBtn,
      printBtn,
      clearBtn,
    ]),
    h('div', { class: 'nx-pdf-group' }, [
      h('span', { style: 'font-size: 11px;' }, t('toolbar.pageSize', 'Page size')),
      sizeSelect,
      h('span', { style: 'font-size: 11px;' }, t('toolbar.orientation', 'Orientation')),
      orientSelect,
    ]),
  );

  // ─── Assembly & Mount ────────────────────────────────────────────────────
  root.append(toolbar, workspace);
  container.appendChild(root);

  renderCombinerGrid();

  if (restored?.pages) {
    const { all, left } = await drafts.list();
    const own = async (/** @type {string} */ id) => left.some((d) => d.id === id) && (await drafts.take(id));
    const found = await Promise.all(
      restored.pages.map(async (/** @type {any} */ page) => ({
        dataUrl: all.find((d) => d.id === page.id)?.dataUrl, // up to 1.1.1 it was in the page
        ...page,
        // Another browser tab with the same session has the image too: this window needs its own.
        id: (await own(page.id)) ? page.id : crypto.randomUUID(),
      })),
    );
    const pages = found.filter((page) => page.dataUrl);
    Object.assign(doc, { pages, pageSize: restored.pageSize, orientation: restored.orientation });
    sizeSelect.value = doc.pageSize;
    orientSelect.value = doc.orientation;
    pagesChanged();
    renderCombinerGrid();
  }
  if (restored) {
    if (restored.path) void loadPdf(restored.path);
  } else {
    const path = args.intent?.path ?? args.path;
    void openPaths(args.paths ?? (path ? [path] : []));
  }

  // Images that no window has any more. Later, when every window of the last session has taken its own.
  // shortcut: a stored session may still need a younger one, the app cannot see that: read the session if a month is too short
  ctx.timers.setTimeout(async () => {
    const { left } = await drafts.list();
    for (const { id, date = 0 } of left) if (Date.now() - date > KEEP_MS) void drafts.drop(id);
  }, 60_000);

  return {
    canClose: async () => {
      const ok = await mayDiscard();
      if (ok) await storeImages([]);
      return ok;
    },
    // Paths of images are not kept: the drafts hold the images.
    saveState: () => ({
      path: currentPath,
      ...(isDirty && {
        pages: doc.pages.map(({ dataUrl: _stored, ...page }) => page),
        pageSize: doc.pageSize,
        orientation: doc.orientation,
      }),
    }),
    unmount() {
      drafts.close();
      if (doc.pdfBlobUrl) {
        URL.revokeObjectURL(doc.pdfBlobUrl);
      }
    },
  };
}
