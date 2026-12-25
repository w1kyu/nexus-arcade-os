// @ts-check
import { checkDocument, followFile, readUtf8 } from '../../ui/document.js';
import { escapeHtml, h, icon } from '../../ui/dom.js';
import { sanitizeHtml } from '../../ui/markdown.js';
import { openMenu } from '../../ui/menu.js';
import { openModal } from '../../ui/overlay.js';
import { resolvePath } from '../../ui/paths.js';
import {
  BLOCK_TAGS,
  computeStats,
  createDocument,
  extractOutline,
  formatOf,
  generateTocHtml,
  htmlToMarkdown,
  htmlToText,
  markdownToHtml,
  pageCss,
  pageRule,
  parseDocument,
  serializeDocument,
  hasUnusedDefinitions,
  splitFrontMatter,
  TEMPLATES,
} from './model.js';
import './styles.css';

/**
 * Commands exported by nexus.write.
 * @type {import('../../kernel/types').AppModule['commands']}
 */
export const commands = {
  'write.new': (ctx) => ctx.commands.execute('shell.launchApp', { appId: 'nexus.write', args: { newFile: true } }),
};

/** @type {import('../../kernel/types').AppModule['terminal']} */
export const terminal = {
  write: async (ctx, io) => {
    const args = io.args[0] ? { path: resolvePath(io.args[0], io.cwd, ctx.fs.home) } : {};
    await ctx.commands.execute('shell.launchApp', { appId: 'nexus.write', args });
    return 0;
  },
};

/**
 * Main application entry point for Nexus Write.
 * @type {import('../../kernel/types').AppModule['mount']}
 */
export async function mount(container, ctx, args) {
  const t = (/** @type {string} */ key, /** @type {Record<string, unknown>=} */ vars) => ctx.i18n.t(key, vars);
  const fs = /** @type {any} */ (ctx.fs);

  const restored = args.restoredState;
  let currentPath = /** @type {string | null} */ (
    restored ? (restored.path ?? null) : (args.intent?.path ?? args.path ?? null)
  );
  let isDirty = false;
  let isSpellcheck = true;
  let isOutlineOpen = !globalThis.matchMedia?.('(max-width: 600px)').matches; // no room for both on a phone
  let isFindOpen = false;
  let currentZoom = 1;
  let currentFindIndex = -1;
  /** @typedef {{ node: CharacterData, offset: number, endNode: CharacterData, endOffset: number }} Match */
  /** @type {Match[]} */
  let currentMatches = [];

  // Undo / Redo history
  /** @typedef {{ html: string, caret: number[] | null }} HistoryState */
  /** @type {HistoryState[]} */
  const undoStack = [];
  /** @type {HistoryState[]} */
  const redoStack = [];
  const MAX_HISTORY = 100;
  const MAX_HISTORY_CHARS = 5e7; // pictures are in the HTML
  let lastTyped = 0; // 0: the next character starts a new undo step

  // Initialize document
  let doc = createDocument(t('app.untitled', 'Untitled Document'));

  const file = followFile(ctx, {
    restored,
    path: () => currentPath,
    isDirty: () => isDirty,
    askReplace: (name) => t('dialog.confirmChanged', { name }),
    moved: (path) => {
      currentPath = path;
      ctx.window?.stateChanged();
    },
    removed: () => updateStatus(true),
    reload: (path) => openPath(path),
  });

  /**
   * Reads a file into a document. Its HTML is sanitized: a file must not run scripts here.
   * @param {string} path
   */
  const readDocument = (path) => file.read(path, (data) => toDocument(path, data));

  /** @param {string} path @param {string} data */
  async function toDocument(path, data) {
    const name = path.split('/').pop() ?? '';
    /** @type {import('./model.js').DocumentData} */
    let read;
    const format = formatOf(path);
    const title = name.replace(/\.(md|markdown|html?)$/i, '');
    if (format === 'ndoc') read = parseDocument(checkDocument(data, 'content'));
    else if (format === 'markdown') {
      const [frontMatter, body] = splitFrontMatter(data);
      read = createDocument(title, markdownToHtml(body));
      read.frontMatter = frontMatter;
    } else if (format === 'html') read = createDocument(title, data);
    else read = createDocument(name, `<p>${escapeHtml(data).replace(/\r?\n/g, '<br>')}</p>`);
    read.content = await sanitizeHtml(read.content);
    return read;
  }

  /** The document as an HTML file of its own. Without the charset a browser shows "GrÃ¼ÃŸe". */
  const newHtmlPage = () =>
    `<!doctype html>\n<html>\n<head>\n<meta charset="utf-8">\n<title>${escapeHtml(doc.title)}</title>\n<style>\n${pageCss(doc.settings)}\n</style>\n</head>\n<body>\n${pageEl.innerHTML}\n</body>\n</html>\n`;

  /**
   * The document as HTML. Write shows only the body of an HTML file, so the rest (doctype, head, styles)
   * comes from the file on disk. Null: the user does not want to lose the body parts that Write cannot show.
   */
  async function toHtml() {
    const isHtmlFile = currentPath && formatOf(currentPath) === 'html' && (await fs.exists(currentPath));
    if (!isHtmlFile) return newHtmlPage();
    const original = (await readUtf8(await fs.readFile(currentPath, { as: 'blob' }))) ?? '';
    const page = new DOMParser().parseFromString(original, 'text/html'); // inert: runs no scripts
    const body = page.body.innerHTML;
    if ((await sanitizeHtml(body)) !== body && !(await ctx.dialog.confirm(t('dialog.confirmHtmlLoss')))) return null;
    const isFragment =
      page.childNodes.length === 1 && !page.head.hasChildNodes() && !/<(html|head|body)\b/i.test(original);
    if (isFragment) return pageEl.innerHTML;
    page.body.innerHTML = pageEl.innerHTML;
    return [...page.childNodes]
      .map((node) => (node instanceof Element ? node.outerHTML : new XMLSerializer().serializeToString(node)))
      .join('\n');
  }

  const toMarkdown = () => (doc.frontMatter ?? '') + htmlToMarkdown(pageEl);

  /** @type {object | null} */
  let lossAccepted = null; // the document that was saved without its colors: they stay on the page

  const hasColorsOrAlignment = () =>
    [...pageEl.querySelectorAll('font[color], [align], [style]')].some((/** @type {any} */ el) => {
      const { color, backgroundColor, textAlign } = el.style;
      const isAligned = /center|right|justify|end/.test(textAlign || el.getAttribute('align'));
      return el.matches('font[color]') || color || backgroundColor || (isAligned && !el.matches('td, th'));
    });

  /** Asks before Markdown drops what it has no sign for. False: the user wants to keep it. */
  async function mayBeMarkdown() {
    let isLost = lossAccepted !== doc && hasColorsOrAlignment();
    if (!isLost && currentPath && formatOf(currentPath) === 'markdown' && (await fs.exists(currentPath))) {
      // The page does not show the comments of the file, so only the file knows them.
      const original = (await readUtf8(await fs.readFile(currentPath, { as: 'blob' }))) ?? '';
      const html = `<body>${markdownToHtml(splitFrontMatter(original)[1])}`;
      const body = new DOMParser().parseFromString(html, 'text/html').body.innerHTML;
      isLost = (await sanitizeHtml(body)) !== body || hasUnusedDefinitions(splitFrontMatter(original)[1]);
    }
    return !isLost || ctx.dialog.confirm(t('dialog.confirmMarkdownLoss'));
  }

  /** @param {string} path @param {unknown} error */
  function openFailed(path, error) {
    ctx.log.warn('Could not open the file', error);
    void ctx.dialog.alert(t('dialog.openFailed', { name: path.split('/').pop() }));
  }

  // Unsaved work comes from the restored state, everything else from the file.
  const unsaved = !!restored && (restored.dirty !== false || !currentPath);
  if (unsaved) {
    doc = parseDocument(restored.doc);
    doc.content = await sanitizeHtml(doc.content);
  } else if (currentPath) {
    try {
      doc = await readDocument(currentPath);
    } catch (e) {
      openFailed(currentPath, e);
      currentPath = null;
    }
  }

  // Root container
  const root = h('div', { class: 'nx-write' });
  container.appendChild(root);

  // ─── Header ─────────────────────────────────────────────────────────────
  const titleInput = h('input', {
    class: 'nx-input is-inline',
    type: 'text',
    value: doc.title,
    title: t('app.title', 'Nexus Write'),
  });

  const statusLabel = h('span', { class: 'nx-write-status' }, '');

  function updateStatus(dirty) {
    isDirty = dirty;
    statusLabel.textContent = dirty ? '●' : '';
    statusLabel.title = dirty ? t('common.unsaved') : t('common.saved');
    // The session keeps the unsaved work for the next start, and forgets it after a save.
    ctx.window?.stateChanged();
  }
  if (unsaved) updateStatus(restored.dirty !== false);

  /** Asks before unsaved changes are lost. */
  const mayDiscard = async () => !isDirty || ctx.dialog.confirm(t('dialog.confirmUnsaved'));

  titleInput.oninput = () => {
    doc.title = titleInput.value.trim() || t('app.untitled', 'Untitled Document');
    updateStatus(true);
  };

  const fileMenuBtn = h(
    'button',
    { class: 'nx-btn is-xs is-ghost', title: t('file.menu', 'File') },
    icon('menu'),
    ` ${t('file.menu')}`,
  );
  fileMenuBtn.onclick = () => showFileMenu(fileMenuBtn);

  const templatesBtn = h(
    'button',
    { class: 'nx-btn is-xs is-ghost', title: t('file.templates', 'Document Templates') },
    icon('cards'),
    ` ${t('templates.title')}`,
  );
  templatesBtn.onclick = () => showTemplatesDialog();

  const printBtn = h(
    'button',
    { class: 'nx-btn is-xs is-ghost', title: t('file.print', 'Print / PDF') },
    icon('download'),
    ` ${t('file.printShort')}`,
  );
  printBtn.onclick = () => window.print();

  const header = h(
    'div',
    { class: 'nx-write-header' },
    h(
      'div',
      { class: 'nx-write-title-area' },
      h('div', { class: 'nx-write-icon' }, icon('file-text')),
      titleInput,
      statusLabel,
    ),
    h('div', { class: 'nx-write-actions' }, fileMenuBtn, templatesBtn, printBtn),
  );

  // ─── Toolbar Elements ──────────────────────────────────────────────────
  const styleSelect = h(
    'select',
    { class: 'nx-select is-xs', title: t('toolbar.heading', 'Heading') },
    h('option', { value: 'p' }, t('toolbar.paragraph', 'Normal Text')),
    h('option', { value: 'h1' }, t('toolbar.h1', 'Heading 1')),
    h('option', { value: 'h2' }, t('toolbar.h2', 'Heading 2')),
    h('option', { value: 'h3' }, t('toolbar.h3', 'Heading 3')),
  );

  styleSelect.onchange = () => {
    const isInQuote = blockAt('h1,h2,h3,h4,h5,h6,blockquote,pre')?.matches('blockquote');
    if (isInQuote && styleSelect.value === 'p') setQuote(true);
    else exec('formatBlock', `<${styleSelect.value}>`, selectedBlocks());
  };

  const textColorInput = h('input', {
    'aria-label': t('toolbar.textColor'),
    type: 'color',
    style: 'opacity: 0; width: 0; height: 0; position: absolute;',
  });
  textColorInput.oninput = () => {
    saveHistoryState();
    document.execCommand('foreColor', false, textColorInput.value);
    pageEl.focus();
    onContentChange();
  };

  const highlightColorInput = h('input', {
    'aria-label': t('toolbar.highlight'),
    type: 'color',
    value: '#fef08a',
    style: 'opacity: 0; width: 0; height: 0; position: absolute;',
  });
  highlightColorInput.oninput = () => {
    saveHistoryState();
    document.execCommand('hiliteColor', false, highlightColorInput.value);
    pageEl.focus();
    onContentChange();
  };

  // Zoom control
  const zoomSelect = h(
    'select',
    { class: 'nx-select is-xs', title: t('toolbar.zoom', 'Zoom') },
    h('option', { value: '0.75' }, '75%'),
    h('option', { value: '1', selected: true }, '100%'),
    h('option', { value: '1.25' }, '125%'),
    h('option', { value: '1.5' }, '150%'),
  );
  zoomSelect.onchange = () => {
    currentZoom = parseFloat(zoomSelect.value);
    pageEl.style.zoom = String(currentZoom);
  };

  // Page setup controls
  const pageSizeSelect = h(
    'select',
    { class: 'nx-select is-xs', title: t('page.size', 'Page Size') },
    h('option', { value: 'A4' }, 'A4'),
    h('option', { value: 'Letter' }, 'Letter'),
  );
  pageSizeSelect.onchange = () => {
    doc.settings.pageSize = pageSizeSelect.value === 'Letter' ? 'Letter' : 'A4';
    applyPageSettings();
    updateStatus(true);
  };

  const orientationSelect = h(
    'select',
    { class: 'nx-select is-xs', title: t('page.orientation', 'Orientation') },
    h('option', { value: 'portrait' }, t('page.portrait', 'Portrait')),
    h('option', { value: 'landscape' }, t('page.landscape', 'Landscape')),
  );
  orientationSelect.onchange = () => {
    doc.settings.orientation = orientationSelect.value === 'landscape' ? 'landscape' : 'portrait';
    applyPageSettings();
    updateStatus(true);
  };

  const marginsSelect = h(
    'select',
    { class: 'nx-select is-xs', title: t('page.margins', 'Margins') },
    h('option', { value: 'normal' }, t('page.normal', 'Normal (25 mm)')),
    h('option', { value: 'narrow' }, t('page.narrow', 'Narrow (12.7 mm)')),
    h('option', { value: 'wide' }, t('page.wide', 'Wide (38 mm)')),
  );
  marginsSelect.onchange = () => {
    const val = marginsSelect.value;
    doc.settings.margins = val === 'narrow' || val === 'wide' ? val : 'normal';
    applyPageSettings();
    updateStatus(true);
  };

  // Font family selector
  const fontSelect = h(
    'select',
    { class: 'nx-select is-xs', title: t('page.font') },
    h('option', { value: 'sans' }, t('page.sans')),
    h('option', { value: 'serif' }, t('page.serif')),
    h('option', { value: 'mono' }, t('page.mono')),
  );
  fontSelect.onchange = () => {
    doc.settings.fontFamily = fontSelect.value;
    applyPageSettings();
    updateStatus(true);
  };

  const outlineBtn = h(
    'button',
    {
      class: 'nx-btn is-xs is-ghost',
      'aria-pressed': String(!!isOutlineOpen),
      title: t('toolbar.outline', 'Document Outline'),
    },
    icon('sidebar'),
  );
  outlineBtn.onclick = () => {
    isOutlineOpen = !isOutlineOpen;
    outlineBtn.setAttribute('aria-pressed', String(!!isOutlineOpen));
    sidebar.classList.toggle('collapsed', !isOutlineOpen);
  };

  const findBtn = h(
    'button',
    { class: 'nx-btn is-xs is-ghost', title: t('toolbar.findReplace', 'Find & Replace') },
    icon('search'),
  );
  findBtn.onclick = () => {
    isFindOpen = !isFindOpen;
    findBtn.setAttribute('aria-pressed', String(!!isFindOpen));
    findBar.style.display = isFindOpen ? 'flex' : 'none';
    if (isFindOpen) {
      findInput.focus();
    } else {
      clearFindHighlights();
      pageEl.focus({ preventScroll: true });
    }
  };

  const spellcheckBtn = h(
    'button',
    {
      class: 'nx-btn is-xs is-ghost',
      'aria-pressed': String(!!isSpellcheck),
      title: t('toolbar.spellcheck', 'Toggle Spell Check'),
    },
    icon('check'),
  );
  spellcheckBtn.onclick = () => {
    isSpellcheck = !isSpellcheck;
    spellcheckBtn.setAttribute('aria-pressed', String(!!isSpellcheck));
    pageEl.setAttribute('spellcheck', String(isSpellcheck));
  };

  const toolbar = h(
    'div',
    { class: 'nx-write-toolbar' },
    textColorInput,
    highlightColorInput,
    h(
      'div',
      { class: 'nx-write-toolbar-group' },
      h(
        'button',
        {
          class: 'nx-btn is-xs is-ghost',
          title: t('toolbar.undo', 'Undo'),
          onclick: () => undoAction(),
        },
        icon('undo'),
      ),
      h(
        'button',
        {
          class: 'nx-btn is-xs is-ghost',
          title: t('toolbar.redo', 'Redo'),
          onclick: () => redoAction(),
        },
        icon('redo'),
      ),
    ),
    h('div', { class: 'nx-write-separator' }),
    h('div', { class: 'nx-write-toolbar-group' }, styleSelect, fontSelect),
    h('div', { class: 'nx-write-separator' }),
    h(
      'div',
      { class: 'nx-write-toolbar-group' },
      h(
        'button',
        {
          class: 'nx-btn is-xs is-ghost',
          title: t('toolbar.bold', 'Bold'),
          'data-command': 'bold',
          onclick: () => exec('bold'),
        },
        h('strong', {}, 'B'),
      ),
      h(
        'button',
        {
          class: 'nx-btn is-xs is-ghost',
          title: t('toolbar.italic', 'Italic'),
          'data-command': 'italic',
          onclick: () => exec('italic'),
        },
        h('em', {}, 'I'),
      ),
      h(
        'button',
        {
          class: 'nx-btn is-xs is-ghost',
          title: t('toolbar.underline', 'Underline'),
          'data-command': 'underline',
          onclick: () => exec('underline'),
        },
        h('u', {}, 'U'),
      ),
      h(
        'button',
        {
          class: 'nx-btn is-xs is-ghost',
          title: t('toolbar.strike', 'Strikethrough'),
          'data-command': 'strikeThrough',
          onclick: () => exec('strikeThrough'),
        },
        h('s', {}, 'S'),
      ),
      h(
        'button',
        {
          class: 'nx-btn is-xs is-ghost',
          title: t('toolbar.textColor', 'Text Color'),
          onclick: () => textColorInput.click(),
        },
        h('span', { style: 'font-weight: bold; border-bottom: 3px solid var(--accent);' }, 'A'),
      ),
      h(
        'button',
        {
          class: 'nx-btn is-xs is-ghost',
          title: t('toolbar.highlight', 'Highlight Color'),
          onclick: () => highlightColorInput.click(),
        },
        h('span', { style: 'background: #fef08a; color: #000; padding: 0 3px; border-radius: 2px;' }, 'H'),
      ),
    ),
    h('div', { class: 'nx-write-separator' }),
    h(
      'div',
      { class: 'nx-write-toolbar-group' },
      h(
        'button',
        {
          class: 'nx-btn is-xs is-ghost',
          title: t('toolbar.alignLeft', 'Align Left'),
          'data-command': 'justifyLeft',
          onclick: () => exec('justifyLeft'),
        },
        icon('view-list'),
      ),
      h(
        'button',
        {
          class: 'nx-btn is-xs is-ghost',
          title: t('toolbar.alignCenter', 'Align Center'),
          'data-command': 'justifyCenter',
          onclick: () => exec('justifyCenter'),
        },
        icon('menu'),
      ),
      h(
        'button',
        {
          class: 'nx-btn is-xs is-ghost',
          title: t('toolbar.alignRight', 'Align Right'),
          'data-command': 'justifyRight',
          onclick: () => exec('justifyRight'),
        },
        icon('view-details'),
      ),
      h(
        'button',
        {
          class: 'nx-btn is-xs is-ghost',
          title: t('toolbar.alignJustify', 'Justify'),
          'data-command': 'justifyFull',
          onclick: () => exec('justifyFull'),
        },
        icon('layout-split'),
      ),
    ),
    h('div', { class: 'nx-write-separator' }),
    h(
      'div',
      { class: 'nx-write-toolbar-group' },
      h(
        'button',
        {
          class: 'nx-btn is-xs is-ghost',
          title: t('toolbar.bulletList', 'Bullet List'),
          'data-command': 'insertUnorderedList',
          onclick: () => exec('insertUnorderedList'),
        },
        icon('view-list'),
      ),
      h(
        'button',
        {
          class: 'nx-btn is-xs is-ghost',
          title: t('toolbar.numberList', 'Numbered List'),
          'data-command': 'insertOrderedList',
          onclick: () => exec('insertOrderedList'),
        },
        icon('view-columns'),
      ),
      h(
        'button',
        {
          class: 'nx-btn is-xs is-ghost',
          title: t('toolbar.checklist', 'Checklist'),
          onclick: () => insertChecklist(),
        },
        icon('checklist'),
      ),
      h(
        'button',
        {
          class: 'nx-btn is-xs is-ghost',
          title: t('toolbar.blockquote', 'Quote'),
          onclick: () => setQuote(),
        },
        icon('quote'),
      ),
      h(
        'button',
        {
          class: 'nx-btn is-xs is-ghost',
          title: t('toolbar.code', 'Code Block'),
          onclick: () => insertCodeBlock(),
        },
        icon('code'),
      ),
      h(
        'button',
        {
          class: 'nx-btn is-xs is-ghost',
          title: t('toolbar.table', 'Insert Table'),
          onclick: () => promptInsertTable(),
        },
        icon('table'),
      ),
    ),
    h('div', { class: 'nx-write-separator' }),
    h(
      'div',
      { class: 'nx-write-toolbar-group' },
      h(
        'button',
        {
          class: 'nx-btn is-xs is-ghost',
          title: t('toolbar.link', 'Link'),
          onclick: () => promptInsertLink(),
        },
        icon('link'),
      ),
      h(
        'button',
        {
          class: 'nx-btn is-xs is-ghost',
          title: t('toolbar.image', 'Insert Image'),
          onclick: () => promptInsertImage(),
        },
        icon('image'),
      ),
      h(
        'button',
        {
          class: 'nx-btn is-xs is-ghost',
          title: t('toolbar.hr', 'Horizontal Rule'),
          onclick: () => insertBlocks('<hr>'),
        },
        icon('minus'),
      ),
      h(
        'button',
        {
          class: 'nx-btn is-xs is-ghost',
          title: t('toolbar.toc', 'Table of Contents'),
          onclick: () => insertTableOfContents(),
        },
        icon('book'),
      ),
      h(
        'button',
        {
          class: 'nx-btn is-xs is-ghost',
          title: t('toolbar.clearFormat', 'Clear Formatting'),
          onclick: () => clearFormat(),
        },
        icon('trash'),
      ),
    ),
    h('div', { class: 'nx-write-separator' }),
    h(
      'div',
      { class: 'nx-write-toolbar-group' },
      pageSizeSelect,
      orientationSelect,
      marginsSelect,
      zoomSelect,
      spellcheckBtn,
      findBtn,
      outlineBtn,
    ),
  );

  // ─── Find & Replace Bar ─────────────────────────────────────────────────
  const findInput = h('input', {
    class: 'nx-input is-xs nx-write-find-field',
    type: 'text',
    placeholder: t('find.find', 'Find'),
  });

  const replaceInput = h('input', {
    class: 'nx-input is-xs nx-write-find-field',
    type: 'text',
    placeholder: t('find.replace', 'Replace'),
  });

  const matchLabel = h('span', { style: 'font-size: 11px; color: var(--text-3); min-width: 60px;' }, '');

  const findNextBtn = h(
    'button',
    { class: 'nx-btn is-xs is-ghost', title: t('find.next', 'Next') },
    icon('chevron-down'),
  );
  findNextBtn.onclick = () => navigateFind(1);

  const findPrevBtn = h(
    'button',
    { class: 'nx-btn is-xs is-ghost', title: t('find.prev', 'Previous') },
    icon('chevron-up'),
  );
  findPrevBtn.onclick = () => navigateFind(-1);

  const replaceBtn = h(
    'button',
    { class: 'nx-btn is-xs is-ghost', title: t('find.replaceOne', 'Replace') },
    t('find.replaceOne'),
  );
  replaceBtn.onclick = () => replaceCurrentMatch();

  const replaceAllBtn = h(
    'button',
    { class: 'nx-btn is-xs is-ghost', title: t('find.replaceAll', 'Replace All') },
    t('find.all'),
  );
  replaceAllBtn.onclick = () => replaceAllMatches();

  const closeFindBtn = h('button', { class: 'nx-btn is-xs is-ghost', title: t('common.close') }, icon('close'));
  closeFindBtn.onclick = () => findBtn.click();

  findInput.oninput = () => updateFindMatches();
  findInput.onkeydown = (e) => {
    if (e.key === 'Enter') {
      navigateFind(e.shiftKey ? -1 : 1);
    } else if (e.key === 'Escape') {
      closeFindBtn.click();
    }
  };

  const findBar = h(
    'div',
    { class: 'nx-write-find-bar', style: 'display: none;' },
    findInput,
    replaceInput,
    findPrevBtn,
    findNextBtn,
    matchLabel,
    replaceBtn,
    replaceAllBtn,
    closeFindBtn,
  );

  // ─── Sidebar / Outline ──────────────────────────────────────────────────
  const outlineList = h('ul', { class: 'nx-write-outline-list' });
  const sidebar = h(
    'div',
    { class: `nx-write-sidebar${isOutlineOpen ? '' : ' collapsed'}` },
    h(
      'div',
      { class: 'nx-write-sidebar-header' },
      h('span', {}, t('outline.title', 'Outline')),
      h(
        'button',
        {
          class: 'nx-btn is-xs is-ghost',
          style: 'min-width: 20px; height: 20px; padding: 0;',
          'aria-label': t('outline.close'),
          title: t('outline.close'),
          onclick: () => outlineBtn.click(),
        },
        icon('close'),
      ),
    ),
    outlineList,
  );

  // ─── Page Viewport & Sheet ──────────────────────────────────────────────
  const pageEl = h('div', {
    class: 'nx-write-page size-a4 portrait margins-normal font-sans',
    contenteditable: 'true',
    spellcheck: 'true',
  });
  pageEl.innerHTML = doc.content;

  const viewport = h('div', { class: 'nx-write-viewport' }, pageEl);

  function applyPageSettings() {
    pageSizeSelect.value = doc.settings.pageSize;
    orientationSelect.value = doc.settings.orientation;
    marginsSelect.value = doc.settings.margins;
    fontSelect.value = doc.settings.fontFamily || 'sans';
    pageEl.className = `nx-write-page size-${doc.settings.pageSize.toLowerCase()} ${doc.settings.orientation} margins-${doc.settings.margins} font-${doc.settings.fontFamily || 'sans'}`;
  }
  applyPageSettings();

  // The paper gets the document and nothing else of the desktop. The events also come for the browser's own print command.
  const paper = h('div', { class: 'nx-write-print' });
  const fillPaper = () => {
    if (ctx.window?.isFocused === false) return;
    const copy = /** @type {HTMLElement} */ (pageEl.cloneNode(true));
    copy.removeAttribute('contenteditable');
    copy.removeAttribute('style'); // the zoom of the screen
    paper.replaceChildren(h('style', {}, pageRule(doc.settings, 'nx-write')), copy);
    document.body.append(paper);
  };
  window.addEventListener('beforeprint', fillPaper, { signal: ctx.signal });
  window.addEventListener('afterprint', () => paper.remove(), { signal: ctx.signal });
  ctx.signal.addEventListener('abort', () => paper.remove());

  // ─── Footer / Status Bar ────────────────────────────────────────────────
  const wordsStat = h('span', { class: 'nx-write-stat-item' });
  const charsStat = h('span', { class: 'nx-write-stat-item' });
  const readingStat = h('span', { class: 'nx-write-stat-item' });

  function updateFooterStats() {
    const stats = computeStats(pageEl);
    wordsStat.textContent = `${stats.words} ${t('stats.words', 'Words')}`;
    charsStat.textContent = `${stats.characters} ${t('stats.characters', 'Characters')}`;
    readingStat.textContent = t('stats.readShort', { count: stats.readingTimeMinutes });
  }

  const footer = h(
    'div',
    { class: 'nx-write-footer' },
    h('div', { class: 'nx-write-stats-bar' }, wordsStat, charsStat, readingStat),
    h('div', { style: 'cursor: pointer;', onclick: () => showStatsModal() }, icon('info'), ` ${t('stats.details')}`),
  );

  // Assemble Main Workspace
  const workspace = h('div', { class: 'nx-write-workspace' }, sidebar, viewport);
  root.appendChild(header);
  root.appendChild(toolbar);
  root.appendChild(findBar);
  root.appendChild(workspace);
  root.appendChild(footer);

  // ─── History & Content Management ───────────────────────────────────────
  /** The page with the place of the caret: child indexes from the page down, then the offset. @returns {HistoryState} */
  function snapshot() {
    pageEl.normalize(); // as the page will be when it comes back from its HTML
    const selection = window.getSelection();
    let node = selection?.focusNode ?? null;
    /** @type {number[] | null} */
    let caret = null;
    if (selection && pageEl.contains(node)) {
      caret = [selection.focusOffset];
      for (; node && node !== pageEl; node = node.parentNode)
        caret.unshift(Array.prototype.indexOf.call(node.parentNode?.childNodes, node));
    }
    return { html: pageEl.innerHTML, caret };
  }

  /** @param {HistoryState} state */
  function showState({ html, caret }) {
    pageEl.innerHTML = html;
    pageEl.focus({ preventScroll: true });
    /** @type {Node | undefined} */
    let node = pageEl;
    for (const index of caret?.slice(0, -1) ?? []) node = node?.childNodes[index];
    if (caret && node) {
      const length = node.nodeType === 3 ? (node.textContent ?? '').length : node.childNodes.length;
      window.getSelection()?.collapse(node, Math.min(caret[caret.length - 1], length));
    }
    lastTyped = 0;
    onContentChange();
  }

  function saveHistoryState() {
    lastTyped = 0;
    redoStack.length = 0; // Clear redo on new action
    const state = snapshot();
    if (undoStack.at(-1)?.html === state.html) return;
    undoStack.push(state);
    let chars = undoStack.reduce((sum, { html }) => sum + html.length, 0);
    while (undoStack.length > MAX_HISTORY || (undoStack.length > 1 && chars > MAX_HISTORY_CHARS))
      chars -= undoStack.shift()?.html.length ?? 0;
  }

  /** @param {HistoryState[]} from @param {HistoryState[]} to */
  function step(from, to) {
    const now = snapshot();
    let state = from.pop();
    while (state?.html === now.html) state = from.pop(); // a command that changed nothing
    if (!state) return;
    to.push(now);
    showState(state);
  }
  const undoAction = () => step(undoStack, redoStack);
  const redoAction = () => step(redoStack, undoStack);

  let outlineDebounce = 0;
  function onContentChange(recordHistory = true) {
    if (recordHistory) {
      updateStatus(true);
    }
    doc.content = pageEl.innerHTML;
    updateFooterStats();
    updateToolbar();

    clearTimeout(outlineDebounce);
    outlineDebounce = window.setTimeout(updateOutline, 300);
  }

  /** Shows the format at the caret in the toolbar. */
  function updateToolbar() {
    const node = window.getSelection()?.focusNode ?? null;
    if (!pageEl.contains(node)) return;
    const block = blockAt('h1,h2,h3,h4,h5,h6,blockquote,pre');
    // Without a selected entry every choice is a change, so "Normal Text" also ends a quote.
    styleSelect.value = block ? block.localName : 'p';
    for (const button of toolbar.querySelectorAll('[data-command]')) {
      const command = button.getAttribute('data-command') ?? '';
      button.setAttribute('aria-pressed', String(!!document.queryCommandState?.(command)));
    }
  }
  document.addEventListener('selectionchange', updateToolbar, { signal: ctx.signal });

  /** The nearest element around the caret that matches, inside the page. @param {string} selector */
  function blockAt(selector) {
    const node = window.getSelection()?.focusNode;
    const block = (node instanceof Element ? node : node?.parentElement)?.closest(selector);
    return block && block !== pageEl && pageEl.contains(block) ? block : null;
  }

  // Enter after a heading or a list starts a paragraph, not a <div>.
  pageEl.addEventListener('focus', () => document.execCommand?.('defaultParagraphSeparator', false, 'p'));

  /** Enter in a code block and in a checklist. True: done here. */
  function enterAtCaret() {
    const range = window.getSelection()?.getRangeAt(0);
    const code = blockAt('pre');
    if (range && code?.contains(range.commonAncestorContainer)) {
      // Safari would start a new code block.
      saveHistoryState();
      range.deleteContents();
      const line = new Text('\n');
      range.insertNode(line);
      const rest = document.createRange();
      rest.setStartAfter(line);
      rest.setEnd(code, code.childNodes.length);
      if (!rest.toString()) line.after('\n'); // the last line end of a block is not visible
      // One piece of text: Safari loses the caret when a snapshot joins the pieces.
      const start = line.previousSibling instanceof Text ? line.previousSibling : line;
      const at = start === line ? 0 : start.length;
      pageEl.normalize();
      window.getSelection()?.collapse(at ? start : line, at + 1);
      onContentChange();
      return true;
    }
    const quoted = blockAt('blockquote > p');
    if (quoted && range?.collapsed && isEmpty(quoted)) {
      setQuote(true); // Enter in an empty paragraph ends the quote
      return true;
    }
    const item = blockAt('ul.checklist > li');
    if (!item || item.textContent?.trim() || item.querySelector('img') || !range?.collapsed) return false;
    saveHistoryState(); // Enter in an empty item ends the list
    const list = /** @type {Element} */ (item.parentElement);
    const rest = /** @type {Element} */ (list.cloneNode(false));
    while (item.nextSibling) rest.append(item.nextSibling);
    item.remove();
    const line = h('p', {}, h('br'));
    list.after(line);
    if (rest.childElementCount) line.after(rest);
    if (!list.childElementCount) list.remove();
    window.getSelection()?.collapse(line, 0);
    onContentChange();
    return true;
  }

  /** @type {Set<Element>} */
  let styledBefore = new Set(); // the elements with a style before a paste
  let isInCommand = false; // a command runs for each block: one Undo step, but Safari reports every block

  pageEl.addEventListener('beforeinput', (e) => {
    // The browser's own undo does not know the changes that Write makes.
    if (e.inputType === 'historyUndo' || e.inputType === 'historyRedo') {
      e.preventDefault();
      if (e.inputType === 'historyUndo') undoAction();
      else redoAction();
      return;
    }
    if (e.inputType === 'insertParagraph' && enterAtCaret()) return e.preventDefault();
    if (e.inputType === 'insertFromPaste') styledBefore = new Set(pageEl.querySelectorAll('[style]'));
    const isTyping = /^(insertText|insertCompositionText|deleteContent(Back|For)ward)$/.test(e.inputType);
    if (!isInCommand && (!isTyping || Date.now() - lastTyped > 1000)) saveHistoryState();
    if (isTyping) lastTyped = Date.now();
  });
  pageEl.addEventListener('input', (e) => {
    const { inputType } = /** @type {InputEvent} */ (e);
    if (inputType === 'insertFromPaste') dropPageColors();
    const item = inputType === 'insertParagraph' ? blockAt('ul.checklist > li') : null;
    if (item && !item.querySelector('input')) {
      item.prepend(h('input', { type: 'checkbox' }));
      if (!item.textContent) window.getSelection()?.collapse(item, 1);
    }
    onContentChange();
  });

  /** Chrome and Safari paste the black, white and gray of a web page as styles: black text on dark paper. */
  function dropPageColors() {
    const isGray = (/** @type {string} */ color) => {
      const [r, g, b] = (color.match(/[\d.]+/g) ?? []).map(Number);
      return /^rgb/.test(color) && Math.max(r, g, b) - Math.min(r, g, b) < 16;
    };
    for (const el of /** @type {NodeListOf<HTMLElement>} */ (pageEl.querySelectorAll('[style]'))) {
      if (styledBefore.has(el)) continue;
      if (isGray(el.style.color)) el.style.color = '';
      if (isGray(el.style.backgroundColor)) el.style.backgroundColor = '';
    }
  }

  // Tab goes through the cells of a table and leaves it after the last one.
  pageEl.addEventListener('keydown', (e) => {
    const cell = e.key === 'Tab' && !e.ctrlKey && !e.altKey && !e.metaKey && blockAt('td,th');
    if (!cell) return;
    const cells = [...(cell.closest('table')?.querySelectorAll('td,th') ?? [])];
    const next = cells[cells.indexOf(cell) + (e.shiftKey ? -1 : 1)];
    if (!next) return;
    e.preventDefault();
    window.getSelection()?.selectAllChildren(next);
  });

  // On the window: a click on a button or in the title takes the focus out of the page.
  const onKey = (/** @type {KeyboardEvent} */ e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    const key = e.key.toLowerCase();
    if (key === 's') saveFile();
    else if (key === 'f') findBtn.click();
    else if ((key !== 'z' && key !== 'y') || (e.target instanceof HTMLInputElement && e.target.type !== 'checkbox'))
      return; // a text field has its own undo
    else if (key === 'y' || e.shiftKey) redoAction();
    else undoAction();
    e.preventDefault();
  };
  /** @type {HTMLElement} */ (container.closest('.nx-window') ?? container).addEventListener('keydown', onKey, {
    signal: ctx.signal,
  });

  pageEl.addEventListener('click', (e) => {
    const link = /** @type {HTMLElement} */ (e.target).closest('.nx-write-toc a');
    if (!link) return;
    e.preventDefault(); // it would change the address of the desktop
    const id = link.getAttribute('data-target-id');
    const headings = [...pageEl.querySelectorAll('h1, h2, h3')];
    // In older documents the headings have no id.
    const heading =
      headings.find((el) => el.id === id) ?? headings.find((el) => el.textContent?.trim() === link.textContent);
    heading?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  });

  // Handle interactive checkboxes
  pageEl.addEventListener('change', (e) => {
    const target = /** @type {HTMLInputElement} */ (e.target);
    if (target && target.type === 'checkbox') {
      saveHistoryState(); // the HTML still has the state before the click
      if (target.checked) target.setAttribute('checked', 'checked');
      else target.removeAttribute('checked');
      onContentChange();
    }
  });

  /** The pieces of text on the page. A list command makes new ones, in the same order. */
  function texts() {
    const walker = document.createTreeWalker(pageEl, NodeFilter.SHOW_TEXT);
    const found = [];
    while (walker.nextNode()) if (walker.currentNode.textContent?.trim()) found.push(walker.currentNode);
    return found;
  }

  const TEXT_LINES = 'p,div,h1,h2,h3,h4,h5,h6,pre';

  /** The paragraphs, headings and code blocks with a part of the selection. */
  function selectedBlocks() {
    const selection = /** @type {Selection} */ (window.getSelection());
    if (!pageEl.contains(selection.focusNode)) return [];
    const range = selection.getRangeAt(0);
    return [...pageEl.querySelectorAll(TEXT_LINES)].filter(
      (block) => !block.querySelector(BLOCK_TAGS) && isSelected(range, block),
    );
  }

  /**
   * Runs a command of the browser.
   * @param {string} command
   * @param {string} [value]
   * @param {Element[]} [blocks] run it for each one: Chrome and Safari make one heading of all selected paragraphs
   */
  function exec(command, value = '', blocks = []) {
    const selection = /** @type {Selection} */ (window.getSelection());
    if (!pageEl.contains(selection.focusNode)) pageEl.focus(); // nobody has clicked into the page yet
    saveHistoryState();
    const { anchorNode, anchorOffset, focusNode, focusOffset } = selection;
    const oldTexts = texts();
    const [anchorText, focusText] = [anchorNode, focusNode].map((node) => oldTexts.indexOf(node));
    const before = new Set(pageEl.childNodes);
    const isEach = blocks.length > 1;
    if (isEach) {
      isInCommand = true;
      const changed = blocks.map((block) => {
        selection.selectAllChildren(block);
        document.execCommand(command, false, value);
        return blockAt(TEXT_LINES) ?? block;
      });
      isInCommand = false;
      const last = changed[changed.length - 1];
      selection.setBaseAndExtent(changed[0], 0, last, last.childNodes.length);
    } else document.execCommand(command, false, value);
    pageEl.focus();
    // Safari writes the size of normal text into what it moves: a heading made of it would stay small.
    const sized = /** @type {NodeListOf<HTMLElement>} */ (pageEl.querySelectorAll('[style*="--text-md"]'));
    for (const el of sized) {
      el.style.fontSize = '';
      if (!el.getAttribute('style')) el.removeAttribute('style');
      if (el.localName === 'span' && !el.attributes.length) el.replaceWith(...el.childNodes);
    }
    const isList = /List$/.test(command);
    if (isList) tidyLists(before);
    if (isList || isEach || sized.length) {
      pageEl.normalize();
      // Chrome puts the caret at the start of the item.
      const newTexts = texts();
      const [anchor, focus] = [newTexts[anchorText], newTexts[focusText]];
      // The lines of a code block become several pieces: then all changed blocks stay selected.
      if (anchor && focus && (!isEach || newTexts.length === oldTexts.length))
        selection.setBaseAndExtent(anchor, anchorOffset, focus, focusOffset);
    }
    onContentChange();
  }

  /**
   * Puts the loose text between blocks into paragraphs.
   * @param {Node[]} nodes
   * @param {Element} [paragraph] is copied for each one
   * @param {boolean} [isLines] a line break starts a new paragraph
   */
  function wrapText(nodes, paragraph = h('p'), isLines = false) {
    /** @type {Element | null} */
    let line = null;
    for (const node of nodes) {
      const isBreak = isLines && node.nodeName === 'BR';
      if (node instanceof Element && node.matches(BLOCK_TAGS)) line = null;
      else if (isBreak && line) {
        line = null;
        node.parentNode?.removeChild(node);
      } else if (line || node.nodeName === 'BR' || node.textContent?.trim()) {
        if (!line) {
          line = /** @type {Element} */ (paragraph.cloneNode(false));
          node.parentNode?.insertBefore(line, node);
        }
        line.append(node);
        if (isBreak) line = null;
      }
    }
  }

  /**
   * Chrome and Safari put a list into the paragraph it was made from, which no HTML file can hold: it would come
   * back with empty lines. All browsers leave loose text when they take a list away: it becomes paragraphs again.
   * @param {Set<Node>} before the children of the page before the command
   */
  function tidyLists(before) {
    const selection = /** @type {Selection} */ (window.getSelection());
    const caret = selection.focusNode?.childNodes[selection.focusOffset]; // an empty line: a <br> or an item
    for (const paragraph of pageEl.querySelectorAll('p:has(> ul, > ol)')) {
      const nodes = [...paragraph.childNodes];
      const style = paragraph.getAttribute('style');
      if (style)
        for (const list of paragraph.querySelectorAll(':scope > ul, :scope > ol')) list.setAttribute('style', style);
      paragraph.replaceWith(...nodes);
      wrapText(nodes, paragraph);
    }
    wrapText(
      [...pageEl.childNodes].filter((node) => !before.has(node)),
      h('p'),
      true,
    );
    // Moving the nodes took the caret out of an empty line.
    if (!caret?.isConnected || caret.textContent) return;
    if (caret.nodeName === 'BR')
      selection.collapse(caret.parentNode, Array.prototype.indexOf.call(caret.parentNode?.childNodes, caret));
    else selection.collapse(caret, 0);
  }

  /** Returns a function that selects the same text again after its blocks have moved. */
  function holdSelection() {
    const selection = /** @type {Selection} */ (window.getSelection());
    const range = selection.getRangeAt(0);
    /** The text or line break at one end of the selection. @returns {() => [Node, number]} */
    const hold = (/** @type {Node} */ node, /** @type {number} */ offset, isEnd = false) => {
      if (node instanceof Text) return () => [node, offset];
      const isAfter = offset > 0 && (isEnd || offset === node.childNodes.length);
      let leaf = node.childNodes[isAfter ? offset - 1 : offset];
      if (!leaf) return () => [node, 0];
      for (let next = leaf; next; next = /** @type {ChildNode} */ (isAfter ? leaf.lastChild : leaf.firstChild))
        leaf = next;
      if (leaf instanceof Text) return () => [leaf, isAfter ? /** @type {Text} */ (leaf).length : 0];
      return () => {
        const parent = leaf.parentNode ?? pageEl;
        return [parent, Array.prototype.indexOf.call(parent.childNodes, leaf) + (isAfter ? 1 : 0)];
      };
    };
    const start = hold(range.startContainer, range.startOffset);
    const end = range.collapsed ? start : hold(range.endContainer, range.endOffset, true);
    return () => {
      const [from, to] = [start(), end()];
      if (pageEl.contains(from[0]) && pageEl.contains(to[0])) selection.setBaseAndExtent(...from, ...to);
    };
  }

  /** @param {Range} range @param {Node} node */
  function isSelected(range, node) {
    if (!range.intersectsNode(node)) return false;
    if (range.collapsed || !node.contains(range.endContainer) || node.contains(range.startContainer)) return true;
    // A triple click also selects the start of the next block.
    const part = range.cloneRange();
    part.setStart(node, 0);
    return !!part.toString().trim() || !node.textContent?.trim();
  }

  /**
   * Puts the selected blocks into one quote, or takes them out of it. The browsers make one paragraph of all
   * the selected ones, and cannot end a quote that has paragraphs, as those from Markdown files.
   * @param {boolean} [isEnding] never makes a quote
   */
  function setQuote(isEnding = false) {
    const selection = /** @type {Selection} */ (window.getSelection());
    if (!pageEl.contains(selection.focusNode)) pageEl.focus();
    saveHistoryState();
    const around = selection.getRangeAt(0).commonAncestorContainer;
    const el = /** @type {Element} */ (around instanceof Element ? around : around.parentElement);
    const quote = el.closest('blockquote');
    const parent = quote ?? /** @type {Element} */ (el.closest('td,th,div')); // the page is a div too
    const restore = holdSelection();
    wrapText([...parent.childNodes]);
    if (!parent.childElementCount) parent.append(h('p', {}, h('br')));
    restore();
    const range = selection.getRangeAt(0);
    let blocks = [...parent.children].filter((block) => isSelected(range, block));
    if (!blocks.length) blocks = [parent.children[Math.min(range.startOffset, parent.childElementCount - 1)]];
    const quotes = blocks.filter((block) => block.matches('blockquote'));
    const isLeaving = isEnding || !!quote || quotes.length === blocks.length;
    for (const inner of quotes) wrapText([...inner.childNodes]);
    if (quote) {
      const rest = /** @type {Element} */ (quote.cloneNode(false));
      rest.removeAttribute('id');
      while (blocks[blocks.length - 1].nextSibling)
        rest.append(/** @type {Node} */ (blocks[blocks.length - 1].nextSibling));
      quote.after(...blocks);
      if (rest.childElementCount) blocks[blocks.length - 1].after(rest);
      if (!quote.childElementCount) quote.remove();
    } else {
      if (!isLeaving) {
        const box = h('blockquote');
        blocks[0].before(box);
        box.append(...blocks);
      }
      for (const inner of quotes) inner.replaceWith(...inner.childNodes);
    }
    pageEl.focus({ preventScroll: true });
    restore();
    if (selection.focusNode === parent) selection.collapse(blocks[0], 0); // an empty page
    onContentChange();
  }

  // ─── Outline Implementation ─────────────────────────────────────────────
  function updateOutline() {
    outlineList.innerHTML = '';
    const outline = extractOutline(pageEl);

    if (outline.length === 0) {
      outlineList.appendChild(h('li', { class: 'nx-write-outline-empty' }, t('outline.empty')));
      return;
    }

    outline.forEach((item, index) => {
      const li = h(
        'li',
        {
          class: `nx-write-outline-item level-${item.level}`,
          title: item.text,
          onclick: () =>
            pageEl.querySelectorAll('h1, h2, h3')[index]?.scrollIntoView({ behavior: 'smooth', block: 'center' }),
        },
        item.text || t('outline.untitled'),
      );
      outlineList.appendChild(li);
    });
  }

  /** @param {Element} el */
  const isEmpty = (el) => !el.textContent?.trim() && !el.querySelector('img,input,audio,video,table,hr');

  /**
   * The second half of a split list can start with an item that has nothing but the rest of a nested list:
   * this list takes the place of the item.
   * @param {Element} list
   * @param {Element} [until] this item stays
   */
  function dropShells(list, until) {
    const item = list.firstElementChild;
    if (!item || item === until) return;
    const own = /** @type {Element} */ (item.cloneNode(true));
    for (const inner of own.querySelectorAll('ul,ol')) inner.remove();
    const lists = [...item.children].filter((el) => el.matches('ul,ol'));
    if (!lists.length || !isEmpty(own)) return;
    list.before(...lists);
    item.remove();
    if (!list.childElementCount) list.remove();
    dropShells(lists[0], until);
  }

  // ─── Formatting Enhancements ────────────────────────────────────────────
  /**
   * Puts blocks at the caret, between the two halves of its paragraph. insertHTML would turn a code block
   * into text of the paragraph (Chrome, Safari) or leave an empty line at the caret (Firefox).
   * @param {string} html
   * @param {string} [placeholder] a text in the new blocks that the next typed letter replaces
   * @param {boolean} [isReplacing] the selected text is in the new blocks
   */
  function insertBlocks(html, placeholder = '', isReplacing = false) {
    const selection = /** @type {Selection} */ (window.getSelection());
    if (!pageEl.contains(selection.focusNode)) pageEl.focus();
    saveHistoryState();
    const range = selection.getRangeAt(0);
    if (isReplacing) range.deleteContents();
    range.collapse(false);
    const template = document.createElement('template');
    template.innerHTML = html;
    const blocks = [...template.content.children];
    const last = blocks[blocks.length - 1];
    let part = blockAt('p,h1,h2,h3,h4,h5,h6,pre');
    for (
      let list = blockAt('ul,ol');
      list;
      list = list.parentElement?.closest('.nx-write-page ul,.nx-write-page ol') ?? null
    )
      part = list; // the whole list, not the item
    if (part) {
      range.setEnd(part, part.childNodes.length);
      const rest = /** @type {Element} */ (part.cloneNode(false));
      rest.removeAttribute('id');
      rest.append(range.extractContents());
      part.after(...blocks, rest);
      for (const half of [part, rest]) {
        for (const item of half.querySelectorAll('li')) if (isEmpty(item)) item.remove();
        if (isEmpty(half)) half.remove();
      }
      if (part.id && !part.isConnected) rest.id = part.id; // links to this heading
      if (part instanceof HTMLOListElement && rest instanceof HTMLOListElement)
        rest.start = part.start + part.children.length; // goes on counting
      if (rest.matches('ul,ol')) dropShells(rest);
    } else {
      const at = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
      const table = at?.closest('td,th') ? null : at?.closest('table'); // cells were selected: nothing fits between them
      if (table) table.after(template.content);
      else range.insertNode(template.content);
      // What is left of the first and the last paragraph of a selection.
      for (const el of [blocks[0].previousElementSibling, last.nextElementSibling])
        if (el?.matches('p,h1,h2,h3,h4,h5,h6') && isEmpty(el) && !el.querySelector('br')) el.remove();
    }

    let next = last.nextElementSibling;
    if (!next?.matches('p,h1,h2,h3,h4,h5,h6')) last.after((next = h('p', {}, h('br'))));
    const walker = document.createTreeWalker(blocks[0], NodeFilter.SHOW_TEXT);
    while (placeholder && walker.nextNode()) {
      const text = /** @type {Text} */ (walker.currentNode);
      const start = text.data.indexOf(placeholder);
      if (start < 0) continue;
      selection.setBaseAndExtent(text, start, text, start + placeholder.length);
      break;
    }
    if (!placeholder) selection.collapse(next, 0);
    pageEl.focus({ preventScroll: true });
    blocks[0].scrollIntoView({ block: 'nearest' });
    onContentChange();
  }

  /** The browsers clear only the text: not the headings, the lists and (Firefox) the styles of a paragraph. */
  function clearFormat() {
    exec('removeFormat');
    const range = /** @type {Selection} */ (window.getSelection()).getRangeAt(0).cloneRange();
    const selected = (/** @type {string} */ selector) =>
      [...pageEl.querySelectorAll(selector)].filter((el) => !el.closest('.nx-write-toc') && isSelected(range, el));
    const headings = selected('h1,h2,h3,h4,h5,h6');
    const caretItem = range.collapsed ? blockAt('li') : null;
    /** The content of an item without the lists in it. */
    const ownNodes = (/** @type {Element} */ item) =>
      [...item.childNodes].filter((node) => !(node instanceof Element && node.matches('ul,ol')));
    const items = selected(':is(ul,ol) > li').filter((item) =>
      range.collapsed
        ? item === caretItem
        : ownNodes(item).some(
            (node) => (node instanceof Element || node.textContent?.trim()) && isSelected(range, node),
          ),
    );
    // Before the selection is held: a checkbox at its start would be gone afterwards.
    for (const node of items.flatMap(ownNodes))
      if (node instanceof Element) (node.matches('input') ? node : node.querySelector('input'))?.remove();
    for (const item of items)
      if (ownNodes(item).every((node) => node instanceof Text && !node.data.trim())) item.prepend(h('br', {})); // else no line is left
    const restore = holdSelection();
    for (const el of [...selected('p,h1,h2,h3,h4,h5,h6'), ...items]) el.removeAttribute('style');
    for (const heading of headings) heading.replaceWith(h('p', {}, ...heading.childNodes));
    for (const item of items) takeOutOfList(item);
    restore();
    onContentChange();
  }

  /** Makes a list item a paragraph, between the two halves of its list. @param {Element} item */
  function takeOutOfList(item) {
    const nodes = [...item.childNodes];
    let part = /** @type {Element} */ (item.parentElement);
    // Up to the outermost list, but not out of a table cell or a quote.
    const limits = 'ul,ol,td,th,blockquote,.nx-write-page';
    for (let el = part; el.matches('ul,ol'); el = /** @type {any} */ (el.parentElement?.closest(limits))) part = el;
    const range = document.createRange();
    range.setStartBefore(item);
    range.setEnd(part, part.childNodes.length);
    const rest = /** @type {Element} */ (part.cloneNode(false));
    rest.removeAttribute('id');
    rest.append(range.extractContents());
    part.after(rest);
    dropShells(rest, item);
    for (const list of [...part.querySelectorAll('ul,ol'), part]) if (!list.childElementCount) list.remove();
    if (part instanceof HTMLOListElement && rest instanceof HTMLOListElement)
      rest.start = part.start + part.children.length; // the item itself does not count any more
    const list = /** @type {Element} */ (item.parentElement);
    list.before(...nodes);
    item.remove();
    if (!list.childElementCount) list.remove();
    wrapText(nodes);
  }

  /** The selected text, for a block that takes it over. */
  const selectedText = () => {
    const selection = window.getSelection();
    return selection && pageEl.contains(selection.focusNode) ? selection.toString().trim() : '';
  };

  function insertChecklist() {
    const text = selectedText();
    const items = (text || t('insert.checkItem')).split(/\n+/);
    const html = items.map((item) => `<li><input type="checkbox"> ${escapeHtml(item)}</li>`).join('');
    insertBlocks(`<ul class="checklist">${html}</ul>`, text ? '' : items[0], !!text);
  }

  function insertCodeBlock() {
    const text = selectedText();
    const code = text.replace(/\n\n/g, '\n') || `// ${t('insert.code')}`; // two line ends between paragraphs
    insertBlocks(`<pre><code>${escapeHtml(code)}\n</code></pre>`, text ? '' : code, !!text);
  }

  /** The fields of a dialog take the caret from the page. Returns a function that puts it back. */
  function keepCaret() {
    const selection = window.getSelection();
    const range = pageEl.contains(selection?.anchorNode ?? null) ? selection?.getRangeAt(0).cloneRange() : null;
    return () => {
      pageEl.focus();
      if (!range) return;
      selection?.removeAllRanges();
      selection?.addRange(range);
    };
  }

  /** Enter in a field of a dialog does what its Insert button does. @param {HTMLInputElement[]} inputs */
  const enterInserts =
    (...inputs) =>
    (/** @type {(value: boolean) => void} */ close) => {
      for (const input of inputs) input.addEventListener('keydown', (e) => e.key === 'Enter' && close(true));
    };

  async function promptInsertTable() {
    const restoreCaret = keepCaret();
    const rowsInput = h('input', { type: 'number', value: '3', min: '1', max: '20', class: 'nx-input' });
    const colsInput = h('input', { type: 'number', value: '3', min: '1', max: '10', class: 'nx-input' });

    const ok = await openModal({
      title: t('table.insert', 'Insert Table'),
      body: h(
        'div',
        { style: 'display: flex; flex-direction: column; gap: 12px;' },
        h('label', {}, t('table.rows', 'Rows'), rowsInput),
        h('label', {}, t('table.cols', 'Columns'), colsInput),
      ),
      actions: [
        { label: t('common.cancel'), value: false, variant: 'ghost' },
        { label: t('common.insert'), value: true, variant: 'primary' },
      ],
      dismissValue: false,
      onOpen: enterInserts(rowsInput, colsInput),
    });

    if (!ok) return;
    const size = (/** @type {HTMLInputElement} */ { value, max }) =>
      Math.min(Math.max(parseInt(value, 10) || 3, 1), Number(max));
    const rows = size(rowsInput);
    const cols = size(colsInput);

    let tableHtml = '<table><thead><tr>';
    for (let c = 0; c < cols; c++) tableHtml += `<th>${t('insert.header', { n: c + 1 })}</th>`;
    tableHtml += '</tr></thead><tbody>';
    for (let r = 0; r < rows - 1; r++) {
      tableHtml += '<tr>';
      for (let c = 0; c < cols; c++) tableHtml += `<td>${t('insert.cell')}</td>`;
      tableHtml += '</tr>';
    }
    tableHtml += '</tbody></table>';

    restoreCaret();
    insertBlocks(tableHtml, t('insert.header', { n: 1 }));
  }

  async function promptInsertLink() {
    const restoreCaret = keepCaret();
    const urlInput = h('input', { type: 'text', placeholder: 'https://example.com', class: 'nx-input' });
    const ok = await openModal({
      title: t('dialog.insertLink', 'Insert Link'),
      body: h('div', {}, h('label', {}, t('dialog.linkUrl', 'Link URL'), urlInput)),
      actions: [
        { label: t('common.cancel'), value: false, variant: 'ghost' },
        { label: t('common.insert'), value: true, variant: 'primary' },
      ],
      dismissValue: false,
      onOpen: enterInserts(urlInput),
    });

    let url = urlInput.value.trim();
    if (!ok || !url) return;
    // Without a scheme the address would be a page of this desktop; "localhost:3000" has none.
    if (!/^((tel|sms):|[a-z][a-z\d+-]*:(?!\d+([/?#]|$))|[/#.])/i.test(url))
      url = `${/^[^/]+@/.test(url) ? 'mailto:' : 'https://'}${url}`;
    restoreCaret();
    const selection = window.getSelection();
    if (!selection?.isCollapsed) return exec('createLink', url);
    saveHistoryState();
    const link = blockAt('a') ?? h('a', {}, urlInput.value.trim());
    link.setAttribute('href', url);
    if (!link.isConnected) {
      selection.getRangeAt(0).insertNode(link);
      selection.collapse(link.parentNode, Array.prototype.indexOf.call(link.parentNode?.childNodes, link) + 1);
    }
    onContentChange();
  }

  async function promptInsertImage() {
    const restoreCaret = keepCaret();
    const urlInput = h('input', {
      type: 'text',
      placeholder: t('dialog.imagePlaceholder'),
      class: 'nx-input',
    });
    const ok = await openModal({
      title: t('dialog.insertImage', 'Insert Image'),
      body: h('div', {}, h('label', {}, t('dialog.imageUrl', 'Image URL or Data URI'), urlInput)),
      actions: [
        { label: t('common.cancel'), value: false, variant: 'ghost' },
        { label: t('common.insert'), value: true, variant: 'primary' },
      ],
      dismissValue: false,
      onOpen: enterInserts(urlInput),
    });

    if (ok && urlInput.value.trim()) {
      restoreCaret();
      saveHistoryState();
      document.execCommand('insertImage', false, urlInput.value.trim());
      pageEl.focus();
      onContentChange();
    }
  }

  function insertTableOfContents() {
    saveHistoryState(); // before the headings get their ids
    let number = 0;
    for (const heading of pageEl.querySelectorAll('h1, h2, h3')) {
      if (heading.id) continue;
      do number++;
      while (pageEl.querySelector(`#heading-${number}`));
      heading.id = `heading-${number}`;
    }
    const outline = extractOutline(pageEl);
    const tocHtml = generateTocHtml(outline, t('toolbar.toc', 'Table of Contents'), {
      empty: t('outline.none'),
      untitled: t('outline.untitled'),
    });
    insertBlocks(tocHtml);
    // The page with the ids and without the table: Undo would show no change. A very large page has no older state.
    if (number && undoStack.length > 1) undoStack.pop();
  }

  // ─── Find & Replace Logic ───────────────────────────────────────────────
  const TEXT_BLOCKS = `${BLOCK_TAGS},td,th,caption`;

  /** All places with the text of the find field, in the order of the page. */
  function findMatches() {
    /** @type {Match[]} */
    const matches = [];
    if (!findInput.value) return matches;
    // The page keeps some of the typed spaces as no-break spaces.
    const source = findInput.value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[ \u00a0]/g, '[ \\u00a0]');
    const pattern = new RegExp(source, 'giu');
    pageEl.normalize(); // typing splits the text into pieces
    /** @type {CharacterData[]} */
    let pieces = []; // formatting splits a text into pieces; a block, a line break or a picture ends it
    const place = (/** @type {number} */ index) => {
      let i = 0;
      while (index >= pieces[i].length) index -= pieces[i++].length;
      return { node: pieces[i], offset: index };
    };
    const searchPieces = () => {
      const text = pieces.map((piece) => piece.data).join('');
      for (const match of text.matchAll(pattern)) {
        const last = place(match.index + match[0].length - 1);
        matches.push({ ...place(match.index), endNode: last.node, endOffset: last.offset + 1 });
      }
      pieces = [];
    };
    const blockOf = (/** @type {Node | undefined} */ node) => node?.parentElement?.closest(TEXT_BLOCKS);
    const walker = document.createTreeWalker(pageEl, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (node instanceof Element) {
        if (node.matches(`${TEXT_BLOCKS},br,img,input,audio,video`)) searchPieces();
        continue;
      }
      if (blockOf(node) !== blockOf(pieces[0])) searchPieces();
      pieces.push(/** @type {CharacterData} */ (node));
    }
    searchPieces();
    return matches;
  }

  /** Searches again and shows the match with this number. */
  function showMatch(index) {
    currentMatches = findMatches();
    const count = currentMatches.length;
    currentFindIndex = count ? (index + count) % count : -1;
    if (count) highlightMatch(currentMatches[currentFindIndex]);
    else clearFindHighlights();
    if (count) matchLabel.textContent = t('find.count', { n: currentFindIndex + 1, total: count });
    else matchLabel.textContent = findInput.value ? t('find.noMatch', 'No matches') : '';
  }

  const updateFindMatches = () => showMatch(0);
  const navigateFind = (dir) => showMatch(currentFindIndex + dir);

  /** @param {Match} match */
  function rangeOf(match) {
    const range = document.createRange();
    range.setStart(match.node, match.offset);
    range.setEnd(match.endNode, match.endOffset);
    return range;
  }

  /** The match that this window shows; all windows of Write share one highlight. @type {Range | null} */
  let shownMatch = null;

  /** A selection in the page would take the focus: the next letters of the search would go into the text. */
  function highlightMatch(match) {
    clearFindHighlights();
    shownMatch = rangeOf(match);
    const all = globalThis.CSS?.highlights;
    if (all && !all.has('nx-write-find')) all.set('nx-write-find', new Highlight());
    all?.get('nx-write-find')?.add(shownMatch);
    match.node.parentElement?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  /** The new text gets the formatting of the first found character. @param {Match} match */
  function replaceMatch(match) {
    rangeOf(match).deleteContents();
    match.node.insertData(match.offset, replaceInput.value);
    // A link without text cannot be seen, but it would be in the file.
    for (const { parentElement } of [match.node, match.endNode])
      for (let el = parentElement; el && !el.textContent && !el.firstElementChild && !el.matches(TEXT_BLOCKS);) {
        const outer = el.parentElement;
        el.replaceWith(...el.childNodes);
        el = outer;
      }
  }

  function replaceCurrentMatch() {
    if (!currentMatches[currentFindIndex]) return;
    const { node, offset } = currentMatches[currentFindIndex];
    // The text can be another one since the search.
    const match = findMatches().find((m) => m.node === node && m.offset === offset);
    if (!match) return updateFindMatches();
    saveHistoryState();
    replaceMatch(match);
    onContentChange();
    const rest = document.createRange(); // stays in place when the search drops a text that became empty
    rest.setStart(node, offset + replaceInput.value.length);
    const next = findMatches().findIndex((m) => rest.comparePoint(m.node, m.offset) >= 0);
    showMatch(Math.max(0, next));
  }

  function replaceAllMatches() {
    const matches = findMatches();
    if (!findInput.value) return;
    if (matches.length) {
      saveHistoryState();
      for (const match of matches.reverse()) replaceMatch(match);
      onContentChange();
    }
    updateFindMatches();
    matchLabel.textContent = t('find.replaced', { count: matches.length });
  }

  function clearFindHighlights() {
    if (shownMatch) globalThis.CSS?.highlights?.get('nx-write-find')?.delete(shownMatch);
  }
  ctx.signal.addEventListener('abort', clearFindHighlights);

  // ─── File Operations ────────────────────────────────────────────────────
  async function saveFile(path = currentPath) {
    if (!path) {
      await saveAsFile();
      return;
    }

    if (fs) {
      try {
        let serialized = '';
        const format = formatOf(path);
        if (!(await file.mayWrite(path))) return;
        const html = format === 'html' ? await toHtml() : '';
        if (html === null) return;
        if (format === 'markdown') {
          if (!(await mayBeMarkdown())) return;
          if (hasColorsOrAlignment()) lossAccepted = doc;
        }
        isDirty = false; // a change during the save sets it again
        if (format === 'markdown') {
          serialized = toMarkdown();
        } else if (format === 'html') {
          serialized = html;
        } else if (format === 'text') {
          serialized = htmlToText(pageEl);
        } else {
          doc.content = pageEl.innerHTML;
          doc.metadata.modified = Date.now();
          serialized = serializeDocument(doc);
        }
        await file.write(path, serialized);
      } catch (error) {
        ctx.log.warn('Could not save the file', error);
        updateStatus(true);
        void ctx.dialog.alert(t('dialog.saveFailed', { name: path.split('/').pop() }));
        return;
      }
      currentPath = path;
      updateStatus(isDirty);
    }
  }

  async function saveAsFile() {
    const defaultName = `${doc.title.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '_') || 'document'}.ndoc`;
    const path = await ctx.dialog.saveFile({
      title: t('file.saveAs', 'Save As...'),
      suggestedName: currentPath?.split('/').pop() ?? defaultName,
      startIn: currentPath?.split('/').slice(0, -1).join('/'),
    });
    if (path) await saveFile(path);
  }

  /** A new document is ready to type into. */
  function caretToStart() {
    pageEl.focus();
    window.getSelection()?.collapse(pageEl.firstElementChild ?? pageEl, 0);
  }

  function fileMenuEntries() {
    return [
      {
        label: t('file.new', 'New Document'),
        icon: 'file-plus',
        run: async () => {
          if (!(await mayDiscard())) return;
          doc = createDocument(t('app.untitled', 'Untitled Document'));
          titleInput.value = doc.title;
          pageEl.innerHTML = doc.content;
          currentPath = null;
          applyPageSettings();
          undoStack.length = redoStack.length = 0; // they belong to the document before
          updateStatus(false);
          onContentChange(false);
          caretToStart();
        },
      },
      {
        label: t('file.open', 'Open...'),
        icon: 'folder-open',
        run: () => promptOpenFile(),
      },
      'separator',
      {
        label: t('file.save', 'Save'),
        icon: 'download',
        shortcut: 'Mod+S',
        run: () => saveFile(),
      },
      {
        label: t('file.saveAs', 'Save As...'),
        icon: 'download',
        run: () => saveAsFile(),
      },
      'separator',
      {
        label: t('file.export', 'Export'),
        icon: 'share',
        submenu: [
          {
            label: t('file.exportNdoc', 'Export as Nexus Document (.ndoc)'),
            run: () => downloadFile(`${doc.title}.ndoc`, serializeDocument(doc), 'application/json'),
          },
          {
            label: t('file.exportMd', 'Export as Markdown (.md)'),
            run: async () => {
              if (await mayBeMarkdown()) downloadFile(`${doc.title}.md`, toMarkdown(), 'text/markdown');
            },
          },
          {
            label: t('file.exportHtml', 'Export as HTML (.html)'),
            run: () => downloadFile(`${doc.title}.html`, newHtmlPage(), 'text/html'),
          },
          {
            label: t('file.exportTxt', 'Export as Plain Text (.txt)'),
            run: () => downloadFile(`${doc.title}.txt`, htmlToText(pageEl), 'text/plain'),
          },
        ],
      },
      {
        label: t('file.import', 'Import'),
        icon: 'upload',
        submenu: [
          {
            label: t('file.importMd', 'Import Markdown'),
            run: () => promptImport('markdown'),
          },
          {
            label: t('file.importHtml', 'Import HTML'),
            run: () => promptImport('html'),
          },
        ],
      },
      'separator',
      {
        label: t('file.templates', 'Document Templates'),
        icon: 'cards',
        run: () => showTemplatesDialog(),
      },
      {
        label: t('file.print', 'Print / PDF'),
        icon: 'download',
        shortcut: 'Mod+P',
        run: () => window.print(),
      },
      'separator',
      {
        label: t('file.stats', 'Document Statistics'),
        icon: 'info',
        run: () => showStatsModal(),
      },
    ];
  }

  function showFileMenu(anchor) {
    openMenu(fileMenuEntries(), { anchor });
  }

  // Top-bar app menu (phase 14.4): the same commands as the toolbar.
  ctx.window?.setMenu?.([
    { label: t('menu.file'), items: () => fileMenuEntries() },
    {
      label: t('menu.edit'),
      items: () => [
        { label: t('toolbar.undo', 'Undo'), icon: 'undo', shortcut: 'Mod+Z', run: () => undoAction() },
        { label: t('toolbar.redo', 'Redo'), icon: 'redo', shortcut: 'Mod+Shift+Z', run: () => redoAction() },
        'separator',
        { label: t('toolbar.findReplace', 'Find & Replace'), icon: 'search', run: () => findBtn.click() },
      ],
    },
    {
      label: t('menu.view'),
      items: () => [
        { label: t('toolbar.outline', 'Document Outline'), checked: isOutlineOpen, run: () => outlineBtn.click() },
        { label: t('toolbar.spellcheck', 'Spell check'), checked: isSpellcheck, run: () => spellcheckBtn.click() },
      ],
    },
  ]);

  async function promptOpenFile() {
    if (!(await mayDiscard())) return;
    const path = await ctx.dialog.openFile({
      title: t('file.open'),
      accept: ['.ndoc', '.md', '.markdown', '.html', '.htm', '.txt'],
    });
    if (typeof path === 'string') await openPath(path);
  }

  /** @param {string} path */
  async function openPath(path) {
    try {
      doc = await readDocument(path);
    } catch (e) {
      openFailed(path, e);
      return false;
    }
    currentPath = path;
    titleInput.value = doc.title;
    pageEl.innerHTML = doc.content;
    applyPageSettings();
    undoStack.length = redoStack.length = 0; // they belong to the document before
    updateStatus(false);
    onContentChange(false);
  }

  async function promptImport(type) {
    const textarea = h('textarea', {
      rows: 10,
      style: 'width: 100%; font-family: var(--font-mono); font-size: 13px;',
      placeholder: type === 'markdown' ? t('dialog.pasteMd') : t('dialog.pasteHtml'),
    });

    const ok = await openModal({
      title: type === 'markdown' ? t('file.importMd', 'Import Markdown') : t('file.importHtml', 'Import HTML'),
      body: textarea,
      actions: [
        { label: t('common.cancel'), value: false, variant: 'ghost' },
        { label: t('common.import'), value: true, variant: 'primary' },
      ],
      dismissValue: false,
    });

    if (ok && textarea.value.trim()) {
      saveHistoryState();
      const content = type === 'markdown' ? markdownToHtml(textarea.value) : textarea.value;
      pageEl.innerHTML = await sanitizeHtml(content);
      onContentChange();
    }
  }

  function downloadFile(filename, content, type) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function showTemplatesDialog() {
    const templateOptions = Object.values(TEMPLATES);
    const list = h('div', { style: 'display: flex; flex-direction: column; gap: 8px;' });

    let chosen = templateOptions[0];

    const modal = openModal({
      title: t('templates.choose', 'Choose a Template'),
      body: list,
      actions: [
        { label: t('common.cancel'), value: false, variant: 'ghost' },
        {
          label: t('templates.use', 'Use Template'),
          value: true,
          variant: 'primary',
          accept: async () => {
            if (!(await mayDiscard())) return false;
            doc = chosen.create();
            if (chosen === TEMPLATES.blank) doc.title = t('app.untitled');
            titleInput.value = doc.title;
            pageEl.innerHTML = doc.content;
            currentPath = null;
            applyPageSettings();
            undoStack.length = redoStack.length = 0; // they belong to the document before
            updateStatus(false);
            onContentChange(false);
            return true;
          },
        },
      ],
      dismissValue: false,
    });

    templateOptions.forEach((tmpl, i) => {
      const radio = h('input', { type: 'radio', name: 'template', checked: i === 0 });
      const row = h(
        'label',
        {
          style:
            'display: flex; align-items: flex-start; gap: 10px; padding: 10px; border: 1px solid var(--border); border-radius: var(--radius-sm); cursor: pointer;',
          onclick: () => {
            radio.checked = true;
            chosen = tmpl;
          },
        },
        radio,
        h(
          'div',
          {},
          h('strong', {}, tmpl.name[ctx.i18n.locale]),
          h('div', { style: 'font-size: 12px; color: var(--text-3);' }, tmpl.description[ctx.i18n.locale]),
        ),
      );
      list.appendChild(row);
    });

    if (await modal) caretToStart();
  }

  function showStatsModal() {
    const stats = computeStats(pageEl);
    openModal({
      title: t('stats.title', 'Document Statistics'),
      body: h(
        'table',
        { style: 'width: 100%; border-collapse: collapse; font-size: 14px;' },
        h(
          'tbody',
          {},
          h(
            'tr',
            {},
            h('td', { style: 'padding: 6px 0; font-weight: bold;' }, t('stats.words', 'Words')),
            h('td', {}, String(stats.words)),
          ),
          h(
            'tr',
            {},
            h('td', { style: 'padding: 6px 0; font-weight: bold;' }, t('stats.characters', 'Characters')),
            h('td', {}, String(stats.characters)),
          ),
          h(
            'tr',
            {},
            h(
              'td',
              { style: 'padding: 6px 0; font-weight: bold;' },
              t('stats.charsNoSpaces', 'Characters (no spaces)'),
            ),
            h('td', {}, String(stats.charactersWithoutSpaces)),
          ),
          h(
            'tr',
            {},
            h('td', { style: 'padding: 6px 0; font-weight: bold;' }, t('stats.paragraphs', 'Paragraphs')),
            h('td', {}, String(stats.paragraphs)),
          ),
          h(
            'tr',
            {},
            h('td', { style: 'padding: 6px 0; font-weight: bold;' }, t('stats.readingTime', 'Reading time')),
            h('td', {}, t('stats.minutes', { count: stats.readingTimeMinutes })),
          ),
        ),
      ),
      actions: [{ label: t('common.close'), value: true, variant: 'primary' }],
      dismissValue: true,
    });
  }

  // Initial stats and outline render
  updateFooterStats();
  updateOutline();

  // Return state snapshot for session restore
  return {
    canClose: mayDiscard,
    saveState: () => ({
      doc: serializeDocument(doc),
      path: currentPath,
      dirty: isDirty,
      fileMark: file.mark(),
    }),
  };
}
