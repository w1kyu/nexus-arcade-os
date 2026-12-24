// @ts-check
// Nexus Notes (4.1): Markdown knowledge base with CodeMirror 6 editor, live/split preview,
// KaTeX math, GFM tables/tasklists/footnotes, wiki links + backlinks, image paste/drop,
// per-note AES-GCM encryption + auto-lock, nested folders, search/filter/sort, and import/export.
import { formatLocalDate } from '../../ui/dates.js';
import { readAnyText } from '../../ui/document.js';
import { button, escapeHtml, h, icon, iconButton, released, replace, replaceLong } from '../../ui/dom.js';
import { createDrafts } from '../../ui/drafts.js';
import { createAppFrame } from '../../ui/frame/app-frame.js';
import { embedImages, findPicture, picturePaths, renderMarkdown, renderMarkdownInto } from '../../ui/markdown.js';
import { attachContextMenu, openMenu } from '../../ui/menu.js';
import { baseName, joinPath, parentOf, resolvePath } from '../../ui/paths.js';
import { createNoteEditor } from './editor.js';
import {
  analyzeNote,
  computeBacklinks,
  extractWikiLinks,
  filterNotes,
  NOTE_TEMPLATES,
  parseFrontMatter,
  serializeFrontMatter,
  toggleMarkdownTask,
} from './model.js';
import './styles.css';

/** @typedef {import('./model.js').NoteEntry} NoteEntry */

const NOTES_REL_DIR = 'Documents/Notes';

/**
 * Ensures the Notes root folder exists and returns its absolute VFS path.
 * @param {import('../../kernel/types').VFS} fs
 */
async function ensureNotesRoot(fs) {
  const root = joinPath(String(fs.home), NOTES_REL_DIR);
  if (!(await fs.exists(root))) {
    await fs.mkdir(root, { recursive: true });
  }
  return root;
}

/**
 * Sanitizes a user-typed note title into a valid VFS file name (without `.md`).
 * @param {string} title
 */
function sanitizeTitle(title) {
  return (
    String(title ?? '')
      .replace(/[\\/:*?"<>|]/g, '-')
      .trim() || 'Untitled'
  );
}

/**
 * Writes a new note and returns its path; a name that is taken gets a number.
 * @param {import('../../kernel/types').VFS} fs
 * @param {string} title
 * @param {{ body?: string, tags?: string[] }} [note]
 */
async function createNote(fs, title, { body, tags = [] } = {}) {
  const name = sanitizeTitle(title);
  const path = await fs.uniquePath(joinPath(await ensureNotesRoot(fs), `${name}.md`));
  const now = new Date().toISOString();
  const meta = { tags, favorite: false, created: now, updated: now };
  await fs.writeFile(path, serializeFrontMatter(meta, body ?? `# ${name}\n\n`));
  return path;
}

/**
 * Terminal command handler: `notes [list | new <title> | search <query>]`.
 * @type {Record<string, (ctx: import('../../kernel/types').HeadlessContext, io: import('../../kernel/types').TerminalIo) => Promise<number>>}
 */
export const terminal = {
  async notes(ctx, io) {
    const root = await ensureNotesRoot(ctx.fs);
    const sub = io.args[0] ?? 'list';
    if (sub === 'new') {
      io.out(`${await createNote(ctx.fs, io.args.slice(1).join(' '))}\n`);
      return 0;
    }
    const nodes = /** @type {any[]} */ (await ctx.fs.walk(root));
    const files = nodes.filter((n) => n.type === 'file' && n.name.endsWith('.md'));
    if (sub === 'search') {
      const q = io.args.slice(1).join(' ').toLowerCase();
      if (!q) {
        io.err('Usage: notes search <query>\n');
        return 1;
      }
      for (const f of files) {
        const raw = /** @type {string} */ (await ctx.fs.readFile(f.path, { as: 'text' }));
        if (f.name.toLowerCase().includes(q) || raw.toLowerCase().includes(q)) {
          io.out(`${f.path.slice(root.length + 1)}\n`);
        }
      }
      return 0;
    }
    if (sub !== 'list') {
      io.err('Usage: notes [list | new <title> | search <query>]\n');
      return 1;
    }
    for (const f of files) {
      io.out(`${f.path.slice(root.length + 1)}\n`);
    }
    return 0;
  },
};

/**
 * Command palette handlers when Notes is not yet open.
 * @type {Record<string, (ctx: import('../../kernel/types').HeadlessContext, args?: any) => Promise<unknown>>}
 */
export const commands = {
  async 'notes.new'(ctx) {
    await ctx.intents.open(await createNote(ctx.fs, ctx.i18n.t('untitled')), { with: 'nexus.notes' });
  },
  'notes.create': (ctx, { title, content, tags }) => createNote(ctx.fs, title, { body: content, tags }),
  /** `path` may be relative to the Notes folder and may leave out `.md`. Returns the full path. */
  async 'notes.append'(ctx, { path: typed, content }) {
    const root = await ensureNotesRoot(ctx.fs);
    const path = resolvePath(typed, root, String(ctx.fs.home)).replace(/(\.md)?$/i, '.md');
    if (!path.startsWith(`${root}/`) || !(await ctx.fs.exists(path))) throw new Error(`There is no note "${typed}"`);
    const text = await ctx.fs.readText(path);
    if (parseFrontMatter(text).meta.encrypted) throw new Error(`The note "${typed}" is encrypted`);
    // Only this line of the header changes: it can hold fields that Notes does not know.
    const dated = text.replace(
      /^(---\r?\n(?:(?!---).*\r?\n)*?updated:).*/,
      (_, before) => `${before} ${new Date().toISOString()}`,
    );
    await ctx.fs.writeFile(path, `${dated.trimEnd()}\n\n${content}\n`);
    return path;
  },
  async 'notes.daily'(ctx) {
    const root = await ensureNotesRoot(ctx.fs);
    const today = formatLocalDate();
    const path = joinPath(root, `${today}.md`);
    if (!(await ctx.fs.exists(path))) {
      const tpl = NOTE_TEMPLATES[0];
      const now = new Date().toISOString();
      await ctx.fs.writeFile(
        path,
        serializeFrontMatter(
          { tags: [...tpl.tags], favorite: false, created: now, updated: now },
          tpl.body(today, ctx.i18n.locale),
        ),
      );
    }
    await ctx.intents.open(path, { with: 'nexus.notes' });
  },
};

/**
 * Mounts a Nexus Notes window.
 * @param {HTMLElement} container
 * @param {import('../../kernel/types').AppContext} ctx
 * @param {import('../../kernel/types').LaunchArgs} args
 */
export async function mount(container, ctx, args = {}) {
  const fs = /** @type {any} */ (ctx.fs);
  const t = (/** @type {string} */ k, /** @type {Record<string, unknown>} */ vars) => ctx.i18n.t(k, vars);
  const notesRoot = await ensureNotesRoot(fs);

  /** @type {Map<string, NoteEntry>} path -> NoteEntry */
  const notesMap = new Map();
  /** @type {Set<string>} relative folder paths ('', 'Uni', 'Uni/CS') */
  const foldersSet = new Set(['']);
  /** @type {Map<string, { password: string, body: string, timer: any }>} path -> unlocked session */
  const unlockedSessions = new Map();
  /** @type {Map<string, string>} VFS image path -> blob URL */
  const imageBlobUrls = new Map();
  /** @type {any[]} */
  let trashItems = [];

  const restored = /** @type {any} */ (args.restoredState ?? {});
  const state = {
    view: /** @type {'all' | 'favorites' | 'recent' | 'trash' | 'folder' | 'tag'} */ (restored.view ?? 'all'),
    selectedFolder: /** @type {string} */ (restored.selectedFolder ?? ''),
    selectedTag: /** @type {string | null} */ (restored.selectedTag ?? null),
    activePath: /** @type {string | null} */ (restored.activePath ?? null),
    query: /** @type {string} */ (restored.query ?? ''),
    dateFrom: /** @type {string} */ (restored.dateFrom ?? ''),
    dateTo: /** @type {string} */ (restored.dateTo ?? ''),
    sortBy: /** @type {'updated' | 'created' | 'title'} */ (restored.sortBy ?? 'updated'),
    mode: /** @type {'edit' | 'split' | 'preview'} */ (restored.mode ?? ctx.settings.get('defaultMode') ?? 'split'),
    showInspector: Boolean(restored.showInspector ?? true),
    showGraph: false,
    saveStatus: /** @type {'saved' | 'saving' | 'unsaved' | 'failed' | 'conflict'} */ ('saved'),
  };

  // ctx.timers.setTimeout returns the function that cancels the timer.
  let cancelSave = /** @type {(() => void) | null} */ (null);
  let cancelPreview = /** @type {(() => void) | null} */ (null);
  /** The notes with changes that are not on disk yet, by path. @type {Map<string, NoteEntry>} */
  const unsaved = new Map();
  /** All running saves. */
  let saving = /** @type {Promise<unknown>} */ (Promise.resolve());
  const drafts = createDrafts(ctx);
  const windowId = crypto.randomUUID();
  const draftId = (/** @type {NoteEntry} */ note) => `${windowId}:${note.path}`;
  let selfWritingPaths = new Set();
  let syncScrolling = false;

  async function loadTrash() {
    trashItems = /** @type {any[]} */ (await fs.listTrash()).filter((n) =>
      n.trash?.originalPath.startsWith(`${notesRoot}/`),
    );
  }

  // ─── Seed a welcome note on first launch if Notes folder is empty ─────
  async function loadAllNotes() {
    await saveUnsaved();
    const nodes = /** @type {any[]} */ (await fs.walk(notesRoot));
    if (nodes.length <= 1) {
      const welcomeTitle = ctx.i18n.locale === 'de' ? 'Willkommen bei Nexus Notizen' : 'Welcome to Nexus Notes';
      const welcomePath = joinPath(notesRoot, `${welcomeTitle}.md`);
      const now = new Date().toISOString();
      const sampleBody =
        ctx.i18n.locale === 'de'
          ? `# ${welcomeTitle}\n\nWillkommen in deiner persönlichen Wissensdatenbank!\n\n## Funktionen\n- [x] **Markdown & Live-Vorschau** (Bearbeiten, Geteilt, Vorschau)\n- [ ] **Wiki-Links** wie [[Projektideen]] mit automatischen Rückverweisen\n- [ ] **Mathematik mit KaTeX**: Inline $E = mc^2$ oder als Block:\n\n$$\\sum_{k=1}^{n} k = \\frac{n(n+1)}{2}$$\n\n\`\`\`js\nconst nexus = { notes: true, offline: true };\n\`\`\`\n`
          : `# ${welcomeTitle}\n\nWelcome to your personal knowledge base!\n\n## Features\n- [x] **Markdown & Live Preview** (Edit, Split, Preview)\n- [ ] **Wiki links** like [[Project Ideas]] with automatic backlinks\n- [ ] **Math via KaTeX**: inline $E = mc^2$ or display block:\n\n$$\\sum_{k=1}^{n} k = \\frac{n(n+1)}{2}$$\n\n\`\`\`js\nconst nexus = { notes: true, offline: true };\n\`\`\`\n`;
      await fs.writeFile(
        welcomePath,
        serializeFrontMatter(
          { tags: ['welcome', 'guide'], favorite: true, pinned: true, created: now, updated: now },
          sampleBody,
        ),
      );
      return loadAllNotes();
    }

    notesMap.clear();
    foldersSet.clear();
    foldersSet.add('');

    const reads = []; // side by side: one after the other took a second for 2,000 notes
    for (const node of nodes.slice(1)) {
      const rel = node.path.slice(notesRoot.length + 1);
      if (node.type === 'folder') {
        foldersSet.add(rel);
        continue;
      }
      if (node.type === 'file' && node.name.endsWith('.md')) {
        const dirRel = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '';
        if (dirRel) foldersSet.add(dirRel);
        reads.push(readNoteEntry(node.path, node.modified));
      } else if (node.type === 'file' && node.mime?.startsWith('image/') && !imageBlobUrls.has(node.path)) {
        try {
          const blob = /** @type {Blob} */ (await fs.readFile(node.path, { as: 'blob' }));
          imageBlobUrls.set(node.path, URL.createObjectURL(blob));
        } catch {
          // Ignore unreadable image.
        }
      }
    }

    await Promise.all(reads);

    for (const [path, note] of unsaved) notesMap.set(path, note); // could not be saved: keep the text

    await loadTrash();
  }

  /**
   * Reads or refreshes a single `.md` file from VFS into `notesMap`.
   * @param {string} path
   * @param {number} [modified]
   */
  async function readNoteEntry(path, modified) {
    let raw = /** @type {string} */ (await fs.readFile(path, { as: 'text' }));
    if (raw.includes('\uFFFD')) raw = await readAnyText(await fs.readFile(path, { as: 'blob' }));
    const stat = modified ? { modified } : await fs.stat(path);
    const { meta, body: diskBody } = parseFrontMatter(raw, stat?.modified ?? Date.now());
    const rel = path.slice(notesRoot.length + 1);
    const folder = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '';
    const title = baseName(path).replace(/\.md$/i, '');
    const unlocked = unlockedSessions.get(path);
    const isEncrypted = Boolean(meta.encrypted);
    /** @type {NoteEntry} */
    const entry = {
      path,
      folder,
      title,
      meta,
      // The editor gives "\n" for each line end; a Windows file would look changed as soon as it is shown.
      body: isEncrypted ? (unlocked ? unlocked.body : '') : diskBody.replace(/\r\n?/g, '\n'),
      locked: isEncrypted && !unlocked,
      modified: stat?.modified ?? Date.now(),
    };
    notesMap.set(path, entry);
    return entry;
  }

  /** Resets the auto-lock timer for an unlocked encrypted note. @param {string} path */
  function touchUnlockedSession(path) {
    const session = unlockedSessions.get(path);
    if (!session) return;
    session.timer?.();
    const minutes = Math.max(1, Number(ctx.settings.get('autoLockMinutes')) || 5);
    session.timer = ctx.timers.setTimeout(() => {
      void lockNoteInMemory(path);
    }, minutes * 60_000);
  }

  /** Locks an encrypted note in memory, once its text is saved. @param {string} path */
  async function lockNoteInMemory(path) {
    await saving; // if it fails, the text is unsaved again
    while (unsaved.has(path)) if (!(await saveNoteNow(/** @type {NoteEntry} */ (unsaved.get(path))))) return;
    const session = unlockedSessions.get(path);
    if (session?.timer) session.timer();
    unlockedSessions.delete(path);
    const entry = notesMap.get(path);
    if (entry && entry.meta.encrypted) {
      entry.locked = true;
      entry.body = '';
      if (state.activePath === path) renderMain();
      renderList();
    }
  }

  // ─── DOM Structure ────────────────────────────────────────────────────
  const sidebarEl = h('aside', { class: 'nx-notes-sidebar', 'aria-label': t('folders') });
  const listPaneEl = h('section', { class: 'nx-notes-list-pane' });
  const mainEl = h('main', { class: 'nx-notes-main' });
  const inspectorEl = h('aside', { class: 'nx-notes-inspector' });
  // App frame (phase 14.5): folders are the sidebar (a sheet in narrow windows); the note list and
  // the editor share the content and stack when the window is narrow.
  const frame = createAppFrame({
    label: t('appTitle'),
    locale: () => ctx.i18n.locale,
    sidebar: sidebarEl,
    sidebarLabel: t('folders'),
    content: h('div', { class: 'nx-notes-content' }, h('div', { class: 'nx-notes-split' }, listPaneEl, mainEl)),
    inspector: inspectorEl,
    bare: true,
  });
  const rootEl = h('div', { class: `nx-notes${state.showInspector ? ' has-inspector' : ''}` }, frame.root);
  inspectorEl.hidden = !state.showInspector;
  container.replaceChildren(rootEl);

  // List header controls (created once so search input never loses focus while typing)
  const searchInput = h('input', {
    class: 'nx-input',
    type: 'search',
    placeholder: t('searchPlaceholder'),
    value: state.query,
    'aria-label': t('searchPlaceholder'),
    oninput: () => {
      state.query = searchInput.value;
      renderList();
      ctx.window?.stateChanged();
    },
  });
  const sortSelect = h(
    'select',
    {
      class: 'nx-select',
      'aria-label': t('sortBy'),
      onchange: () => {
        state.sortBy = /** @type {any} */ (sortSelect.value);
        renderList();
        ctx.window?.stateChanged();
      },
    },
    h('option', { value: 'updated', text: t('sortUpdated') }),
    h('option', { value: 'created', text: t('sortCreated') }),
    h('option', { value: 'title', text: t('sortTitle') }),
  );
  sortSelect.value = state.sortBy;

  const dateFromInput = h('input', {
    class: 'nx-input',
    type: 'date',
    value: state.dateFrom,
    title: t('filterDateFrom'),
    'aria-label': t('filterDateFrom'),
    onchange: () => {
      state.dateFrom = dateFromInput.value;
      renderList();
    },
  });
  const dateToInput = h('input', {
    class: 'nx-input',
    type: 'date',
    value: state.dateTo,
    title: t('filterDateTo'),
    'aria-label': t('filterDateTo'),
    onchange: () => {
      state.dateTo = dateToInput.value;
    },
  });
  dateToInput.addEventListener('change', () => renderList());

  const listItemsEl = h('div', { class: 'nx-notes-list', role: 'listbox', 'aria-label': t('allNotes') });
  listPaneEl.replaceChildren(
    h(
      'div',
      { class: 'nx-notes-list-header' },
      h('div', { class: 'nx-notes-search-row' }, searchInput),
      h('div', { class: 'nx-notes-filter-row' }, sortSelect, dateFromInput, dateToInput),
    ),
    listItemsEl,
  );

  // Create shared CodeMirror note editor instance
  let shownPath = ''; // the note whose text and undo history the editor holds
  const previewPaneEl = h('div', { class: 'nx-notes-preview-pane nx-markdown' });
  const editorPaneEl = h('div', { class: 'nx-notes-editor-pane' });
  const workspaceEl = h('div', { class: `nx-notes-workspace mode-${state.mode}` }, editorPaneEl, previewPaneEl);
  const cmEditor = createNoteEditor({
    text: '',
    locale: ctx.i18n.locale,
    getNoteTitles: () => [...notesMap.values()].map((n) => n.title),
    onChange: (newText) => {
      const active = getActiveNote();
      // The same text: the app has just shown another note, nobody typed.
      if (!active || active.locked || active.body === newText) return;
      changeBody(active, newText);
      schedulePreview();
      renderStatus();
    },
    onPasteImages: (files) => void handlePasteOrDropImages(files),
    onScroll: (ratio) => {
      if (syncScrolling || state.mode !== 'split') return;
      syncScrolling = true;
      const max = previewPaneEl.scrollHeight - previewPaneEl.clientHeight;
      if (max > 0) previewPaneEl.scrollTop = ratio * max;
      setTimeout(() => {
        syncScrolling = false;
      }, 40);
    },
  });
  editorPaneEl.append(cmEditor.dom);

  previewPaneEl.addEventListener('scroll', () => {
    if (syncScrolling || state.mode !== 'split') return;
    syncScrolling = true;
    const max = previewPaneEl.scrollHeight - previewPaneEl.clientHeight;
    if (max > 0) cmEditor.setScrollRatio(previewPaneEl.scrollTop / max);
    setTimeout(() => {
      syncScrolling = false;
    }, 40);
  });

  // Handle clicks inside preview (wiki links, interactive checkboxes, footnotes)
  previewPaneEl.addEventListener('click', (e) => {
    const target = /** @type {HTMLElement} */ (e.target);
    if (target.tagName === 'INPUT' && target.getAttribute('type') === 'checkbox' && target.dataset.taskIndex) {
      const active = getActiveNote();
      if (!active || active.locked) return;
      const idx = Number(target.dataset.taskIndex);
      const checked = /** @type {HTMLInputElement} */ (target).checked;
      const updated = toggleMarkdownTask(active.body, idx, checked);
      active.body = updated;
      cmEditor.setText(updated);
      void renderPreview();
      scheduleAutosave(active);
      return;
    }
    const link = /** @type {HTMLAnchorElement | null} */ (target.closest('a[data-wiki]'));
    if (link) {
      e.preventDefault();
      const wikiTitle = link.dataset.wiki ?? '';
      if (wikiTitle) void openOrCreateWikiTarget(wikiTitle);
    }
  });

  // The paper gets the note and nothing else of the desktop. The events also come for the browser's own print command.
  const paper = h('div', { class: 'nx-notes-print' });
  const fillPaper = () => {
    const active = getActiveNote();
    if (ctx.window?.isFocused === false || !active || active.locked || !previewPaneEl.firstChild) return;
    const copy = /** @type {HTMLElement} */ (previewPaneEl.cloneNode(true));
    copy.className = 'nx-markdown';
    copy.hidden = false;
    paper.replaceChildren(copy);
    document.body.append(paper);
  };
  async function printNote() {
    await renderPreview(true);
    await Promise.all([...previewPaneEl.querySelectorAll('img')].map((img) => img.decode().catch(() => {})));
    window.print();
  }
  window.addEventListener('beforeprint', fillPaper, { signal: ctx.signal });
  window.addEventListener('afterprint', () => paper.remove(), { signal: ctx.signal });
  ctx.signal.addEventListener('abort', () => paper.remove());

  /** @returns {NoteEntry | null} */
  function getActiveNote() {
    return state.activePath ? (notesMap.get(state.activePath) ?? null) : null;
  }

  /** Resolves relative image URLs inside the active note's folder to blob: URLs. @param {string} src */
  function resolveNoteImage(src) {
    const active = getActiveNote();
    const known = picturePaths(src, active ? parentOf(active.path) : notesRoot, fs.home).find((p) =>
      imageBlobUrls.has(p),
    );
    return known ? imageBlobUrls.get(known) : src;
  }

  /** Loads a picture of the preview that is not known yet, for example from outside the notes. @param {Element} img @param {string} dir */
  async function loadPreviewImage(img, dir) {
    const picture = await findPicture(img.getAttribute('data-blocked-src') ?? '', fs, dir);
    if (!picture) return;
    const blob = await fs.readFile(picture.path, { as: 'blob' }).catch(() => null);
    if (!blob) return;
    if (!imageBlobUrls.has(picture.path)) imageBlobUrls.set(picture.path, URL.createObjectURL(blob));
    img.setAttribute('src', imageBlobUrls.get(picture.path));
    img.removeAttribute('data-blocked-src');
  }

  /** @param {NoteEntry} note @param {string} text */
  function changeBody(note, text) {
    note.body = text;
    const session = unlockedSessions.get(note.path);
    if (session) {
      session.body = text;
      touchUnlockedSession(note.path);
    }
    scheduleAutosave(note);
  }

  /** Paths of the notes that wait for a slow result. They follow a rename. @type {Set<{ path: string }>} */
  const waiting = new Set();

  /**
   * Puts a slow result into the note that is open now, also when another one is open when it arrives.
   * @param {Promise<string>} result @param {{ replace?: boolean }} [options]  replace: the whole text, not an addition
   */
  async function addWhenReady(result, { replace: whole = false } = {}) {
    const asked = /** @type {NoteEntry} */ (getActiveNote());
    const { title, body } = asked;
    const target = { path: asked.path };
    waiting.add(target);
    const text = await result.finally(() => waiting.delete(target));
    if (!text) return;
    const note = notesMap.get(target.path);
    if (!note || note.locked || (whole && note.body !== body))
      ctx.notify({ title: t('resultDropped', { name: title }) });
    else if (state.activePath !== note.path) changeBody(note, whole ? text : `${note.body}${text}`);
    else if (whole) cmEditor.setText(text);
    else cmEditor.insertText(text);
  }

  /**
   * Pastes or drops image files into the VFS folder next to the active note and inserts `![](...)`.
   * @param {File[]} files
   */
  async function handlePasteOrDropImages(files) {
    const active = getActiveNote();
    if (!active || active.locked) return;
    const dir = parentOf(active.path);
    const store = async (/** @type {File} */ file) => {
      const ext = (file.name.split('.').pop() || 'png').toLowerCase();
      const base = `image-${Date.now()}.${ext}`;
      const imgPath = await fs.uniquePath(joinPath(dir, base));
      await fs.writeFile(imgPath, file, { mime: file.type || 'image/png' });
      const blobUrl = URL.createObjectURL(file);
      imageBlobUrls.set(imgPath, blobUrl);
      const fileName = baseName(imgPath);
      return `![${fileName}](${fileName})\n`;
    };
    const all = async () => {
      let links = '';
      for (const file of files)
        links += await store(file).catch((error) => (ctx.log.warn('Could not store the image', error), ''));
      return links;
    };
    await addWhenReady(all());
  }

  /** Opens a wiki-linked note by title, or creates it if missing. @param {string} targetTitle */
  async function openOrCreateWikiTarget(targetTitle) {
    const clean = targetTitle.trim();
    const existing = [...notesMap.values()].find((n) => n.title.toLowerCase() === clean.toLowerCase());
    if (existing) {
      selectNote(existing.path);
      return;
    }
    const active = getActiveNote();
    const folder = active?.folder ?? (state.view === 'folder' ? state.selectedFolder : '');
    await createNewNote({ title: clean, folder, body: `# ${clean}\n\n` });
  }

  /**
   * Creates a new note in `folder` and selects it.
   * @param {{ title?: string, folder?: string, body?: string, tags?: string[] }} [init]
   */
  async function createNewNote(init = {}) {
    const folder = init.folder ?? (state.view === 'folder' ? state.selectedFolder : '');
    const targetDir = folder ? joinPath(notesRoot, folder) : notesRoot;
    if (!(await fs.exists(targetDir))) await fs.mkdir(targetDir, { recursive: true });
    const rawTitle = sanitizeTitle(init.title || t('untitled'));
    const path = await fs.uniquePath(joinPath(targetDir, `${rawTitle}.md`));
    const finalTitle = baseName(path).replace(/\.md$/i, '');
    const now = new Date().toISOString();
    const body = init.body ?? `# ${finalTitle}\n\n`;
    const meta = {
      tags: init.tags ?? (state.view === 'tag' && state.selectedTag ? [state.selectedTag] : []),
      favorite: state.view === 'favorites',
      pinned: false,
      created: now,
      updated: now,
      encrypted: null,
    };
    selfWritingPaths.add(path);
    await fs.writeFile(path, serializeFrontMatter(meta, body), { createParents: true });
    selfWritingPaths.delete(path);
    await readNoteEntry(path);
    if (state.view === 'trash') state.view = 'all';
    selectNote(path);
  }

  /** Saves `note` immediately to VFS. @param {NoteEntry} note @returns {Promise<boolean>} false if it failed */
  function saveNoteNow(note) {
    // One after the other: the second save of a note needs the version that the first one made.
    const save = (note.saving ?? Promise.resolve()).then(() => writeNote(note));
    note.saving = save.catch(() => {});
    saving = Promise.all([saving, save]);
    return save;
  }

  /** @param {NoteEntry} note @returns {Promise<boolean>} */
  async function writeNote(note) {
    if (note.locked) return true;
    unsaved.delete(note.path);
    state.saveStatus = 'saving';
    renderStatus();
    note.meta.updated = new Date().toISOString();
    try {
      const session = unlockedSessions.get(note.path);
      if (session) {
        note.meta.encrypted = await ctx.crypto.encrypt(note.body, session.password);
      }
      const serialized = serializeFrontMatter(note.meta, note.body);
      const tags = note.meta.tags.map((tag) => tag.trim()).filter(Boolean);
      for (let done = false; !done;) {
        const { path, modified: ifModified } = note;
        selfWritingPaths.add(path);
        try {
          note.modified = (await fs.writeFile(path, serialized, { createParents: true, tags, ifModified })).modified;
          done = true;
        } catch (error) {
          if (/** @type {any} */ (error).code !== 'ECHANGED') throw error;
          // Changed here and elsewhere: this window keeps its text, the other version becomes a copy.
          const other = await fs.stat(path);
          if (other) {
            const copy = await fs.uniquePath(path);
            await fs.copy(path, copy);
            ctx.notify({ title: t('conflictCopy', { name: baseName(copy).replace(/\.md$/i, '') }) });
          }
          note.modified = other?.modified; // undefined: it was deleted, and the new text writes it back
        } finally {
          selfWritingPaths.delete(path);
        }
      }
      state.saveStatus = unsaved.size ? 'unsaved' : 'saved';
      if (!unsaved.has(note.path)) void drafts.drop(draftId(note));
      ctx.events.emit('notes:saved', { path: note.path, title: note.title });
    } catch (error) {
      ctx.log.warn('Could not save the note', error);
      if (!unsaved.has(note.path)) unsaved.set(note.path, note);
      state.saveStatus = 'failed';
      renderStatus();
      return false;
    }
    renderStatus();
    renderList();
    renderInspector();
    return true;
  }

  /** Waits for running saves, then writes all that is not on disk. @returns {Promise<boolean>} false if it failed */
  async function saveUnsaved() {
    await saving;
    return (await Promise.all([...unsaved.values()].map(saveNoteNow))).every(Boolean);
  }

  /** Schedules an autosave for `note` after `autosaveMs`. @param {NoteEntry} note */
  function scheduleAutosave(note) {
    state.saveStatus = 'unsaved';
    cancelSave?.();
    unsaved.set(note.path, note);
    const delay = Math.max(200, Number(ctx.settings.get('autosaveMs')) || 800);
    cancelSave = ctx.timers.setTimeout(() => void saveUnsaved(), delay);
    // The text of an encrypted note must not be stored readable, so it has no draft.
    if (!note.meta.encrypted)
      drafts.set(draftId(note), () => ({
        path: note.path,
        text: serializeFrontMatter(note.meta, note.body),
        at: Date.now(),
      }));
  }

  /** Encrypts the text that other windows, open or closed, keep for `note`. */
  async function lockDrafts(/** @type {NoteEntry} */ note, /** @type {string} */ password) {
    for (const draft of (await drafts.list()).all.filter((d) => d.path === note.path)) {
      const { meta, body } = parseFrontMatter(draft.text);
      if (meta.encrypted) continue; // encrypted before: the body is empty, the text is in `meta.encrypted`
      const encrypted = await ctx.crypto.encrypt(body, password);
      await ctx.storage.kv.set(`draft:${draft.id}`, {
        ...draft,
        text: serializeFrontMatter({ ...meta, encrypted }, ''),
      });
    }
  }

  /** Saves the text that a closed or reloaded browser tab left behind. */
  async function restoreDrafts() {
    for (const { id, path, text, at } of (await drafts.list()).left) {
      if (!(await drafts.take(id))) continue; // another window saves it
      try {
        const node = await fs.stat(path);
        const newer = node?.modified > at; // changed since: keep both texts
        const { meta, body } = parseFrontMatter(text);
        // Nobody can compare an encrypted text here.
        const same =
          newer && !meta.encrypted && parseFrontMatter(await fs.readFile(path, { as: 'text' })).body === body;
        if (!same) await fs.writeFile(newer ? await fs.uniquePath(path) : path, text, { createParents: true });
        await drafts.drop(id);
      } catch (error) {
        ctx.log.warn('Could not save the text of a closed tab', error); // stays for the next start
      }
    }
  }

  function schedulePreview() {
    cancelPreview?.();
    cancelPreview = ctx.timers.setTimeout(() => {
      void renderPreview();
      renderInspector();
    }, 80);
  }

  /** @param {boolean} [force]  also when only the editor shows, for the paper */
  async function renderPreview(force = false) {
    const active = getActiveNote();
    if (!active || active.locked) return;
    if (state.mode === 'edit' && !force) return previewPaneEl.replaceChildren();
    const titlesLower = new Set([...notesMap.values()].map((n) => n.title.toLowerCase()));
    await renderMarkdownInto(previewPaneEl, active.body, {
      math: true,
      footnotes: true,
      wikiLinks: true,
      wikiExists: (target) => titlesLower.has(target.trim().toLowerCase()),
      resolveImage: resolveNoteImage,
      interactiveTasks: true,
    });
    if (state.activePath !== active.path) return; // another note is open by now
    const unknown = [...previewPaneEl.querySelectorAll('img[data-blocked-src]')];
    await Promise.all(unknown.map((img) => loadPreviewImage(img, parentOf(active.path))));
  }

  /** Selects a note by VFS path. @param {string | null} path */
  function selectNote(path) {
    void saveUnsaved();
    state.activePath = path;
    state.saveStatus = 'saved';
    const active = getActiveNote();
    if (active) {
      ctx.window?.setTitle(`${active.title} — ${t('appTitle')}`);
      if (!active.locked) touchUnlockedSession(active.path);
    } else {
      ctx.window?.setTitle(t('appTitle'));
    }
    ctx.window?.stateChanged();
    renderSidebar();
    renderList();
    renderMain();
    renderInspector();
  }

  // ─── Sidebar Rendering ─────────────────────────────────────────────────
  function renderSidebar() {
    const allNotes = [...notesMap.values()];
    const favCount = allNotes.filter((n) => n.meta.favorite).length;
    /** @type {Map<string, number>} */
    const tagCounts = new Map();
    for (const n of allNotes) {
      for (const tag of n.meta.tags) tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
    }

    const navItem = (
      /** @type {string} */ label,
      /** @type {string} */ iconName,
      /** @type {boolean} */ active,
      /** @type {number | undefined} */ count,
      /** @type {() => void} */ onClick,
      /** @type {string | undefined} */ dropFolder,
    ) => {
      const btn = h(
        'button',
        {
          class: `nx-notes-nav-item${active ? ' is-active' : ''}`,
          type: 'button',
          onclick: onClick,
        },
        icon(iconName, { size: 16 }),
        h('span', { text: label }),
        count !== undefined ? h('span', { class: 'nx-notes-nav-count', text: String(count) }) : null,
      );
      if (dropFolder !== undefined) {
        btn.dataset.folder = dropFolder;
        btn.addEventListener('dragover', (e) => {
          if (e.dataTransfer?.types.includes('text/x-nexus-note-path')) {
            e.preventDefault();
            btn.classList.add('is-drop-target');
          }
        });
        btn.addEventListener('dragleave', () => btn.classList.remove('is-drop-target'));
        btn.addEventListener('drop', (e) => {
          btn.classList.remove('is-drop-target');
          const notePath = e.dataTransfer?.getData('text/x-nexus-note-path');
          if (notePath) void moveNoteToFolder(notePath, dropFolder);
        });
      }
      return btn;
    };

    const sortedFolders = [...foldersSet].filter(Boolean).sort((a, b) => a.localeCompare(b));
    const sortedTags = [...tagCounts.entries()].sort((a, b) => a[0].localeCompare(b[0]));

    replace(
      sidebarEl,
      h(
        'div',
        { class: 'nx-notes-side-actions' },
        button({
          label: t('newNote'),
          icon: 'plus',
          variant: 'primary',
          onClick: () => void createNewNote(),
        }),
        iconButton({
          icon: 'calendar',
          label: t('dailyNote'),
          onClick: () => void openDailyNote(),
        }),
        iconButton({
          icon: 'sparkles',
          label: t('templates'),
          onClick: (e) => openTemplatesMenu(/** @type {HTMLElement} */ (e.currentTarget)),
        }),
        iconButton({
          icon: 'share',
          label: t('graphView'),
          pressed: state.showGraph,
          onClick: () => {
            state.showGraph = !state.showGraph;
            renderMain();
          },
        }),
      ),
      h(
        'div',
        { class: 'nx-notes-nav-group' },
        navItem(t('allNotes'), 'note', state.view === 'all', allNotes.length, () => {
          state.view = 'all';
          state.selectedTag = null;
          renderSidebar();
          renderList();
        }),
        navItem(t('favorites'), 'star', state.view === 'favorites', favCount, () => {
          state.view = 'favorites';
          state.selectedTag = null;
          renderSidebar();
          renderList();
        }),
        navItem(t('recent'), 'clock', state.view === 'recent', Math.min(25, allNotes.length), () => {
          state.view = 'recent';
          state.selectedTag = null;
          renderSidebar();
          renderList();
        }),
        navItem(t('trash'), 'trash', state.view === 'trash', trashItems.length, () => {
          state.view = 'trash';
          state.selectedTag = null;
          renderSidebar();
          renderList();
          renderMain();
        }),
      ),
      h(
        'div',
        { class: 'nx-notes-nav-heading' },
        h('span', { text: t('folders') }),
        iconButton({
          icon: 'folder-plus',
          label: t('newFolder'),
          onClick: () => void promptNewFolder(),
        }),
      ),
      h(
        'div',
        { class: 'nx-notes-nav-group' },
        navItem(
          t('rootFolder'),
          'folder',
          state.view === 'folder' && state.selectedFolder === '',
          allNotes.filter((n) => n.folder === '').length,
          () => {
            state.view = 'folder';
            state.selectedFolder = '';
            renderSidebar();
            renderList();
          },
          '',
        ),
        ...sortedFolders.map((folder) => {
          const depth = folder.split('/').length - 1;
          const count = allNotes.filter((n) => n.folder === folder || n.folder.startsWith(`${folder}/`)).length;
          const item = navItem(
            folder.split('/').pop() ?? folder,
            'folder',
            state.view === 'folder' && state.selectedFolder === folder,
            count,
            () => {
              state.view = 'folder';
              state.selectedFolder = folder;
              renderSidebar();
              renderList();
            },
            folder,
          );
          if (depth > 0) item.classList.add(`nx-notes-depth-${Math.min(3, depth)}`);
          return item;
        }),
      ),
      sortedTags.length
        ? h(
            'div',
            { class: 'nx-notes-nav-group' },
            h('div', { class: 'nx-notes-nav-heading' }, h('span', { text: t('tags') })),
            ...sortedTags.map(([tag, count]) =>
              navItem(`#${tag}`, 'tag', state.view === 'tag' && state.selectedTag === tag, count, () => {
                state.view = 'tag';
                state.selectedTag = tag;
                renderSidebar();
                renderList();
              }),
            ),
          )
        : null,
      h(
        'div',
        { class: 'nx-notes-side-actions nx-notes-side-bottom' },
        button({
          label: t('import'),
          icon: 'upload',
          onClick: (e) => openImportMenu(/** @type {HTMLElement} */ (e.currentTarget)),
        }),
        button({
          label: t('export'),
          icon: 'download',
          onClick: (e) => openExportMenu(/** @type {HTMLElement} */ (e.currentTarget)),
        }),
      ),
    );
  }

  // ─── Note List Rendering ───────────────────────────────────────────────
  let listFilter = '';
  function renderList() {
    if (state.view === 'trash') {
      if (!trashItems.length) {
        replace(listItemsEl, h('div', { class: 'nx-empty', text: t('emptyList') }));
        return;
      }
      replace(
        listItemsEl,
        button({
          label: t('emptyTrash'),
          icon: 'trash',
          variant: 'danger',
          onClick: async () => {
            for (const item of trashItems) await fs.deletePermanently(item.path);
            await loadAllNotes();
            renderSidebar();
            renderList();
          },
        }),
        ...trashItems.map((item) =>
          h(
            'div',
            { class: 'nx-notes-card' },
            h(
              'div',
              { class: 'nx-notes-card-top' },
              icon('file-text', { size: 15 }),
              h('span', {
                class: 'nx-notes-card-title',
                text: baseName(item.trash.originalPath).replace(/\.md$/i, ''),
              }),
            ),
            h(
              'div',
              { class: 'nx-notes-card-meta' },
              h('span', { text: item.trash.originalPath.slice(notesRoot.length + 1) }),
            ),
            h(
              'div',
              { class: 'nx-notes-side-actions' },
              button({
                label: t('restoreNote'),
                icon: 'undo',
                onClick: async () => {
                  const restored = await fs.restore(item.path);
                  await loadAllNotes();
                  state.view = 'all';
                  selectNote(restored.path);
                },
              }),
              button({
                label: t('deleteForever'),
                icon: 'x',
                variant: 'danger',
                onClick: async () => {
                  await fs.deletePermanently(item.path);
                  await loadAllNotes();
                  renderSidebar();
                  renderList();
                },
              }),
            ),
          ),
        ),
      );
      return;
    }

    const filter = {
      query: state.query,
      folder: state.view === 'folder' ? state.selectedFolder : null,
      tag: state.view === 'tag' ? state.selectedTag : null,
      favoritesOnly: state.view === 'favorites',
      recentOnly: state.view === 'recent',
      dateFrom: state.dateFrom,
      dateTo: state.dateTo,
      sortBy: state.sortBy,
    };
    const filtered = filterNotes([...notesMap.values()], filter);
    // The same list again (a click, a save) keeps its length, so it does not jump.
    const shown = listFilter === JSON.stringify(filter) ? listItemsEl.childNodes.length : 0;
    listFilter = JSON.stringify(filter);

    if (!filtered.length) {
      replace(listItemsEl, h('div', { class: 'nx-empty', text: t('emptyList') }));
      return;
    }

    replaceLong(
      listItemsEl,
      listItemsEl,
      filtered,
      ({ note, snippet, matchRanges }) => {
        const snippetEl = h('div', { class: 'nx-notes-card-snippet' });
        if (note.locked) {
          snippetEl.textContent = `🔒 ${t('lockedTitle')}`;
        } else if (matchRanges.length && snippet) {
          const [start, end] = matchRanges[0];
          snippetEl.append(snippet.slice(0, start), h('mark', { text: snippet.slice(start, end) }), snippet.slice(end));
        } else {
          snippetEl.textContent = snippet;
        }

        const card = h(
          'div',
          {
            class: `nx-notes-card${state.activePath === note.path ? ' is-active' : ''}`,
            role: 'option',
            'aria-selected': String(state.activePath === note.path),
            draggable: 'true',
            dataset: { path: note.path },
            onclick: () => selectNote(note.path),
          },
          h(
            'div',
            { class: 'nx-notes-card-top' },
            note.meta.pinned ? icon('pin', { size: 14 }) : null,
            note.meta.favorite ? icon('star', { size: 14 }) : null,
            note.meta.encrypted ? icon(note.locked ? 'lock' : 'unlock', { size: 14 }) : null,
            h('span', { class: 'nx-notes-card-title', text: note.title }),
          ),
          snippetEl,
          h(
            'div',
            { class: 'nx-notes-card-meta' },
            note.folder ? h('span', { text: `📁 ${note.folder}` }) : null,
            ...note.meta.tags.slice(0, 3).map((tag) => h('span', { class: 'nx-notes-tag-pill', text: `#${tag}` })),
          ),
        );

        card.addEventListener('dragstart', (e) => {
          e.dataTransfer?.setData('text/x-nexus-note-path', note.path);
        });

        attachContextMenu(card, () => [
          {
            label: t(note.meta.pinned ? 'unpin' : 'pin'),
            icon: note.meta.pinned ? 'pin-off' : 'pin',
            run: () => void togglePin(note),
          },
          {
            label: t(note.meta.favorite ? 'unfavorite' : 'favorite'),
            icon: 'star',
            run: () => void toggleFavorite(note),
          },
          {
            label: t('moveToFolder'),
            icon: 'folder',
            run: () => void promptMoveNote(note),
          },
          'separator',
          {
            label: t('deleteNote'),
            icon: 'trash',
            danger: true,
            run: () => void trashNote(note),
          },
        ]);

        return card;
      },
      shown,
    );
  }

  // ─── Main Pane (Editor / Preview / Lock Screen / Graph) ────────────────
  const statusEl = h('footer', { class: 'nx-notes-statusbar' });

  function renderStatus() {
    const active = getActiveNote();
    if (!active || active.locked) {
      replace(statusEl);
      return;
    }
    const stats = analyzeNote(active.body);
    const statusText =
      state.saveStatus === 'saving'
        ? t('saving')
        : state.saveStatus === 'unsaved'
          ? t('unsaved')
          : state.saveStatus === 'failed'
            ? t('saveFailed')
            : state.saveStatus === 'conflict'
              ? t('conflictReloaded')
              : t('saved');
    replace(
      statusEl,
      h('span', { dataset: { status: state.saveStatus }, text: statusText }),
      h('span', {
        text: `${t('words', { count: stats.words })} · ${t('chars', { count: stats.chars })} · ${t('readingTime', { minutes: stats.readingMinutes })}`,
      }),
    );
  }

  function renderMain() {
    if (state.showGraph) {
      renderGraphView();
      return;
    }
    const active = getActiveNote();
    if (!active) {
      replace(
        mainEl,
        h(
          'div',
          { class: 'nx-empty nx-notes-empty-center' },
          icon('note', { size: 32 }),
          h('p', { text: t('selectOrCreate') }),
          button({ label: t('newNote'), icon: 'plus', variant: 'primary', onClick: () => void createNewNote() }),
        ),
      );
      return;
    }

    const titleInput = h('input', {
      class: 'nx-input is-inline',
      'data-testid': 'note-title',
      type: 'text',
      value: active.title,
      placeholder: t('titlePlaceholder'),
      'aria-label': t('titlePlaceholder'),
      onchange: () => void renameActiveNote(titleInput.value),
      onkeydown: (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          void renameActiveNote(titleInput.value);
        }
      },
    });

    const topbar = h(
      'header',
      { class: 'nx-notes-topbar' },
      titleInput,
      iconButton({
        icon: active.meta.pinned ? 'pin-off' : 'pin',
        label: t(active.meta.pinned ? 'unpin' : 'pin'),
        pressed: active.meta.pinned,
        onClick: () => void togglePin(active),
      }),
      iconButton({
        icon: 'star',
        label: t(active.meta.favorite ? 'unfavorite' : 'favorite'),
        pressed: active.meta.favorite,
        onClick: () => void toggleFavorite(active),
      }),
      iconButton({
        icon: active.meta.encrypted ? (active.locked ? 'lock' : 'unlock') : 'key',
        label: t(active.meta.encrypted ? 'decryptNote' : 'encryptNote'),
        pressed: Boolean(active.meta.encrypted),
        onClick: () => void toggleEncryption(active),
      }),
      active.meta.encrypted && !active.locked
        ? iconButton({
            icon: 'lock',
            label: t('lockNow'),
            onClick: () => void lockNoteInMemory(active.path),
          })
        : null,
      h(
        'div',
        { class: 'nx-btn-group', role: 'group' },
        .../** @type {const} */ (['edit', 'split', 'preview']).map((m) =>
          h('button', {
            class: `nx-btn${state.mode === m ? ' is-primary' : ''}`,
            type: 'button',
            text: t(m === 'edit' ? 'modeEdit' : m === 'split' ? 'modeSplit' : 'modePreview'),
            onclick: () => {
              state.mode = m;
              renderMain();
              ctx.window?.stateChanged();
            },
          }),
        ),
      ),
      iconButton({
        icon: 'sidebar',
        label: t('outline'),
        pressed: state.showInspector,
        onClick: () => {
          state.showInspector = !state.showInspector;
          inspectorEl.hidden = !state.showInspector;
          rootEl.classList.toggle('has-inspector', state.showInspector);
          renderInspector();
        },
      }),
      iconButton({
        icon: 'trash',
        label: t('deleteNote'),
        onClick: () => void trashNote(active),
      }),
    );

    if (active.locked) {
      const pwInput = h('input', {
        class: 'nx-input',
        type: 'password',
        placeholder: t('passwordPrompt'),
        'aria-label': t('passwordPrompt'),
      });
      const errEl = h('p', { class: 'nx-notes-err' });
      const unlockNow = async () => {
        if (!active.meta.encrypted) return;
        try {
          const decrypted = await ctx.crypto.decryptText(active.meta.encrypted, pwInput.value);
          unlockedSessions.set(active.path, { password: pwInput.value, body: decrypted, timer: null });
          active.locked = false;
          active.body = decrypted;
          touchUnlockedSession(active.path);
          renderMain();
          renderList();
          renderInspector();
        } catch {
          errEl.textContent = t('wrongPassword');
        }
      };
      pwInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') void unlockNow();
      });
      replace(
        mainEl,
        topbar,
        h(
          'div',
          { class: 'nx-notes-lock-screen' },
          icon('lock', { size: 40 }),
          h('h3', { text: t('lockedTitle') }),
          h('p', { text: t('lockedHint') }),
          h(
            'div',
            { class: 'nx-notes-lock-form' },
            pwInput,
            button({ label: t('unlock'), icon: 'unlock', variant: 'primary', onClick: unlockNow }),
          ),
          errEl,
        ),
      );
      return;
    }

    const tagsInput = h('input', {
      class: 'nx-notes-tag-field',
      type: 'text',
      value: active.meta.tags.join(', '),
      placeholder: t('tagsPlaceholder'),
      'aria-label': t('tagsPlaceholder'),
      onchange: () => {
        active.meta.tags = tagsInput.value
          .split(',')
          .map((s) => s.trim().replace(/^#/, ''))
          .filter(Boolean);
        scheduleAutosave(active);
        renderSidebar();
      },
    });

    const metaBar = h(
      'div',
      { class: 'nx-notes-meta-bar' },
      icon('tag', { size: 14 }),
      tagsInput,
      active.folder ? h('span', { text: `📁 ${active.folder}` }) : null,
    );

    const fmtBtn = (
      /** @type {Parameters<typeof cmEditor.format>[0]} */ action,
      /** @type {string} */ labelKey,
      /** @type {string} */ textLabel,
    ) =>
      h('button', {
        class: 'nx-btn is-ghost',
        type: 'button',
        title: t(labelKey),
        'aria-label': t(labelKey),
        dataset: { fmt: action },
        text: textLabel,
        onclick: () => cmEditor.format(action),
      });

    const fmtToolbar = h(
      'div',
      { class: 'nx-notes-toolbar', role: 'toolbar', 'aria-label': ctx.i18n.t('formatting') },
      fmtBtn('bold', 'fmtBold', 'B'),
      fmtBtn('italic', 'fmtItalic', 'I'),
      fmtBtn('h1', 'fmtH1', 'H1'),
      fmtBtn('h2', 'fmtH2', 'H2'),
      fmtBtn('h3', 'fmtH3', 'H3'),
      h('span', { class: 'nx-sep' }),
      fmtBtn('ul', 'fmtUl', `• ${t('btnList')}`),
      fmtBtn('ol', 'fmtOl', `1. ${t('btnList')}`),
      fmtBtn('task', 'fmtTask', `☑ ${t('btnTask')}`),
      h('span', { class: 'nx-sep' }),
      fmtBtn('code', 'fmtCode', '</>'),
      fmtBtn('codeblock', 'fmtCodeBlock', '```'),
      fmtBtn('quote', 'fmtQuote', '❝'),
      fmtBtn('link', 'fmtLink', '🔗'),
      fmtBtn('wikilink', 'fmtWiki', '[[Wiki]]'),
      fmtBtn('table', 'fmtTable', `⊞ ${t('fmtTable')}`),
      fmtBtn('math', 'fmtMath', `∑ ${t('btnMath')}`),
      fmtBtn('hr', 'fmtHr', '―'),
      iconButton({
        icon: 'image',
        label: t('addImage'),
        onClick: () => pickImageFile(),
      }),
      ...(ctx.ai?.isAvailable()
        ? [
            h('span', { class: 'nx-sep' }),
            iconButton({
              icon: 'sparkles',
              label: ctx.i18n.t('ai.assistant'),
              onClick: (e) => showAiNotesMenu(/** @type {HTMLElement} */ (e.currentTarget)),
            }),
          ]
        : []),
    );

    if (shownPath === active.path) cmEditor.setText(active.body);
    else {
      shownPath = active.path;
      cmEditor.openText(active.body);
    }
    workspaceEl.className = `nx-notes-workspace mode-${state.mode}`;
    editorPaneEl.hidden = state.mode === 'preview';
    previewPaneEl.hidden = state.mode === 'edit';

    replace(mainEl, topbar, metaBar, fmtToolbar, workspaceEl, statusEl);
    renderStatus();
    void renderPreview();
  }

  function showAiNotesMenu(triggerEl) {
    const rect = triggerEl.getBoundingClientRect();
    const menu = h('div', {
      class: 'nx-notes-ai-menu',
      style: `position: fixed; top: ${rect.bottom + 4}px; left: ${rect.left}px; background: var(--surface-1); border: 1px solid var(--border); border-radius: 6px; padding: 4px; z-index: 1000; box-shadow: 0 8px 24px rgba(0,0,0,0.5); display: flex; flex-direction: column; gap: 2px;`,
    });

    const items = [
      {
        label: ctx.i18n.t('ai.summarize'),
        run: async () => {
          ctx.notify({ title: ctx.i18n.t('ai.summarizing'), duration: 2000 });
          const answer = ctx.ai.complete(`Summarize the following note in 3-5 bullet points:\n\n${cmEditor.text}`);
          await addWhenReady(answer.then((res) => `\n\n## Summary\n${res}\n`));
        },
      },
      {
        label: ctx.i18n.t('ai.continue'),
        run: async () => {
          ctx.notify({ title: ctx.i18n.t('ai.continuing'), duration: 2000 });
          const answer = ctx.ai.complete(
            `Continue writing the following note smoothly and cohesively:\n\n${cmEditor.text}`,
          );
          await addWhenReady(answer.then((res) => `\n\n${res}\n`));
        },
      },
      {
        label: ctx.i18n.t('ai.grammar'),
        run: async () => {
          ctx.notify({ title: ctx.i18n.t('ai.checking'), duration: 2000 });
          const answer = ctx.ai.complete(
            `Fix any grammar, spelling, or punctuation errors in this text without changing meaning. Output only the corrected text:\n\n${cmEditor.text}`,
          );
          await addWhenReady(answer, { replace: true });
        },
      },
      {
        label: ctx.i18n.t('ai.outline'),
        run: async () => {
          ctx.notify({ title: ctx.i18n.t('ai.outlining'), duration: 2000 });
          const answer = ctx.ai.complete(`Generate a structured Markdown outline for this note:\n\n${cmEditor.text}`);
          await addWhenReady(answer.then((res) => `\n\n## Outline\n${res}\n`));
        },
      },
      {
        label: ctx.i18n.t('ai.ask'),
        run: () => {
          ctx.commands.execute('shell.launchApp', {
            appId: 'nexus.assistant',
            args: { text: cmEditor.text },
          });
        },
      },
    ];

    for (const it of items) {
      const btn = h(
        'button',
        {
          class: 'nx-notes-menu-item',
          style:
            'text-align: left; padding: 6px 12px; background: transparent; border: none; color: #fff; font-size: 12px; cursor: pointer; border-radius: 4px;',
          onmouseenter: (e) => /** @type {HTMLElement} */ (e.target.style.background = 'rgba(255,255,255,0.08)'),
          onmouseleave: (e) => /** @type {HTMLElement} */ (e.target.style.background = 'transparent'),
          onclick: () => {
            menu.remove();
            void it.run();
          },
        },
        it.label,
      );
      menu.appendChild(btn);
    }

    document.body.appendChild(menu);
    const closeListener = (/** @type {PointerEvent} */ e) => {
      if (!menu.contains(/** @type {Node} */ (e.target))) {
        menu.remove();
        window.removeEventListener('pointerdown', closeListener);
      }
    };
    setTimeout(() => window.addEventListener('pointerdown', closeListener, { signal: ctx.signal }), 10);
  }

  // ─── Inspector (Outline, Backlinks, Checklist -> Tasks) ────────────────
  function renderInspector() {
    if (!state.showInspector) return;
    const active = getActiveNote();
    if (!active || active.locked) {
      replace(inspectorEl);
      return;
    }
    const { outline, checklist } = analyzeNote(active.body);
    const backlinks = computeBacklinks([...notesMap.values()], active.title);
    const openChecklist = checklist.filter((c) => !c.done);

    replace(
      inspectorEl,
      h(
        'section',
        {},
        h('h4', { text: t('outline') }),
        outline.length
          ? h(
              'div',
              {},
              ...outline.map((item) =>
                h('button', {
                  class: `nx-notes-outline-item nx-notes-outline-${Math.min(4, item.level)}`,
                  type: 'button',
                  text: item.text,
                  onclick: () => cmEditor.scrollToLine(item.line),
                }),
              ),
            )
          : h('small', { class: 'nx-notes-muted', text: t('noOutline') }),
      ),
      h(
        'section',
        {},
        h('h4', { text: `${t('backlinks')} (${backlinks.length})` }),
        backlinks.length
          ? h(
              'div',
              {},
              ...backlinks.map(({ note, snippet }) =>
                h(
                  'button',
                  {
                    class: 'nx-notes-backlink-item',
                    type: 'button',
                    onclick: () => selectNote(note.path),
                  },
                  h('strong', { text: note.title }),
                  h('small', { text: snippet }),
                ),
              ),
            )
          : h('small', { class: 'nx-notes-muted', text: t('noBacklinks') }),
      ),
      openChecklist.length
        ? h(
            'section',
            {},
            h('h4', { text: t('checklistToTask') }),
            ...openChecklist.slice(0, 10).map((item) =>
              h('button', {
                class: 'nx-notes-outline-item',
                type: 'button',
                title: t('createTask'),
                text: `+ ${item.text}`,
                onclick: () => void sendChecklistItemToTasks(active, item.text),
              }),
            ),
          )
        : null,
    );
  }

  /** Adds a checklist item to Nexus Tasks. @param {NoteEntry} note @param {string} title */
  async function sendChecklistItemToTasks(note, title) {
    await ctx.commands.execute('tasks.create', { title, notePath: note.path });
    ctx.notify({ title: t('taskSent', { title }) });
  }

  // ─── Graph View (Canvas force-directed wiki-link graph) ────────────────
  function renderGraphView() {
    const all = [...notesMap.values()];
    const canvas = h('canvas', { class: 'nx-notes-graph-canvas' });
    const overlay = h(
      'div',
      { class: 'nx-notes-graph-overlay' },
      h(
        'header',
        { class: 'nx-notes-topbar' },
        icon('share', { size: 18 }),
        h('strong', { text: t('graphView') }),
        h('div', { class: 'nx-notes-spacer' }),
        button({
          label: t('closeGraph'),
          icon: 'x',
          onClick: () => {
            state.showGraph = false;
            renderMain();
          },
        }),
      ),
      canvas,
    );
    replace(mainEl, overlay);

    requestAnimationFrame(() => {
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(400, rect.width || 600);
      const hPx = Math.max(300, rect.height || 400);
      canvas.width = w;
      canvas.height = hPx;
      const g = canvas.getContext('2d');
      if (!g) return;

      const nodes = all.map((n, i) => {
        const angle = (2 * Math.PI * i) / Math.max(1, all.length);
        const r = Math.min(w, hPx) * 0.32;
        return {
          note: n,
          x: w / 2 + Math.cos(angle) * r,
          y: hPx / 2 + Math.sin(angle) * r,
        };
      });
      const byTitle = new Map(nodes.map((nd) => [nd.note.title.toLowerCase(), nd]));
      /** @type {{ from: typeof nodes[0], to: typeof nodes[0] }[]} */
      const edges = [];
      for (const nd of nodes) {
        if (nd.note.locked) continue;
        for (const target of extractWikiLinks(nd.note.body)) {
          const dest = byTitle.get(target.toLowerCase());
          if (dest && dest !== nd) edges.push({ from: nd, to: dest });
        }
      }

      const accent = ctx.theme.token('--accent') || '#6ee7b7';
      const textCol = ctx.theme.token('--text-1') || '#f3f4f6';
      const lineCol = ctx.theme.token('--border') || '#374151';

      g.clearRect(0, 0, w, hPx);
      g.strokeStyle = lineCol;
      g.lineWidth = 1.5;
      for (const edge of edges) {
        g.beginPath();
        g.moveTo(edge.from.x, edge.from.y);
        g.lineTo(edge.to.x, edge.to.y);
        g.stroke();
      }
      g.font = '12px sans-serif';
      g.textAlign = 'center';
      for (const nd of nodes) {
        g.fillStyle = nd.note.path === state.activePath ? accent : textCol;
        g.beginPath();
        g.arc(nd.x, nd.y, 8, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = textCol;
        g.fillText(nd.note.title, nd.x, nd.y + 22);
      }

      canvas.addEventListener('click', (e) => {
        const r = canvas.getBoundingClientRect();
        const cx = e.clientX - r.left;
        const cy = e.clientY - r.top;
        const hit = nodes.find((nd) => Math.hypot(nd.x - cx, nd.y - cy) < 18);
        if (hit) {
          state.showGraph = false;
          selectNote(hit.note.path);
        }
      });
    });
  }

  // ─── Actions: Rename, Pin, Favorite, Move, Trash, Encrypt ──────────────
  let renameQueue = Promise.resolve();
  /** @param {string} rawNewTitle */
  function renameActiveNote(rawNewTitle) {
    const targetPath = state.activePath;
    renameQueue = renameQueue
      .then(async () => {
        if (!targetPath || state.activePath !== targetPath) return;
        const active = getActiveNote();
        if (!active) return;
        const newTitle = sanitizeTitle(rawNewTitle);
        if (newTitle === active.title) return;
        if (!(await saveUnsaved())) throw new Error('The note could not be saved');
        const oldTitle = active.title;
        const oldPath = active.path;
        const newPath = await fs.uniquePath(joinPath(parentOf(active.path), `${newTitle}.md`));
        selfWritingPaths.add(oldPath);
        selfWritingPaths.add(newPath);
        try {
          await fs.move(oldPath, newPath);
          for (const target of waiting) if (target.path === oldPath) target.path = newPath;
        } finally {
          selfWritingPaths.delete(oldPath);
          selfWritingPaths.delete(newPath);
        }
        if (active.body.startsWith(`# ${oldTitle}\n`)) {
          active.body = `# ${newTitle}\n` + active.body.slice(`# ${oldTitle}\n`.length);
        }
        const session = unlockedSessions.get(oldPath);
        if (session) {
          unlockedSessions.delete(oldPath);
          unlockedSessions.set(newPath, session);
        }
        notesMap.delete(oldPath);
        const renamedEntry = await readNoteEntry(newPath);
        renamedEntry.body = active.body;
        await saveNoteNow(renamedEntry);
        selectNote(newPath);
      })
      .catch((error) => {
        ctx.log.warn('Could not rename the note', error);
        const active = getActiveNote();
        ctx.notify({ title: t('renameFailed', { name: sanitizeTitle(rawNewTitle) }) });
        const input = /** @type {HTMLInputElement | null} */ (mainEl.querySelector('[data-testid=note-title]'));
        if (input && active?.path === targetPath) input.value = active.title;
      });
    return renameQueue;
  }

  /** @param {NoteEntry} note */
  async function togglePin(note) {
    note.meta.pinned = !note.meta.pinned;
    await saveNoteNow(note);
    renderMain();
  }

  /** @param {NoteEntry} note */
  async function toggleFavorite(note) {
    note.meta.favorite = !note.meta.favorite;
    await saveNoteNow(note);
    renderSidebar();
    renderMain();
  }

  /** @param {NoteEntry} note */
  async function toggleEncryption(note) {
    if (note.meta.encrypted) {
      if (note.locked) {
        const pw = await /** @type {any} */ (ctx.dialog).prompt(t('passwordPrompt'), '', { title: t('decryptNote') });
        if (!pw) return;
        try {
          note.body = await ctx.crypto.decryptText(note.meta.encrypted, pw);
          note.locked = false;
        } catch {
          await /** @type {any} */ (ctx.dialog).alert(t('wrongPassword'));
          return;
        }
      }
      note.meta.encrypted = null;
      const session = unlockedSessions.get(note.path);
      if (session?.timer) session.timer();
      unlockedSessions.delete(note.path);
      await saveNoteNow(note);
      renderMain();
      return;
    }

    const pw = await /** @type {any} */ (ctx.dialog).prompt(
      `${t('passwordPrompt')}\n\n⚠️ ${t('passwordWarning')}`,
      '',
      {
        title: t('encryptNote'),
      },
    );
    if (!pw) return;
    await lockDrafts(note, pw);
    note.meta.encrypted = await ctx.crypto.encrypt(note.body, pw);
    await drafts.drop(draftId(note)); // also if the save fails: it holds the text readable
    unlockedSessions.set(note.path, { password: pw, body: note.body, timer: null });
    touchUnlockedSession(note.path);
    await saveNoteNow(note);
    renderMain();
  }

  /** @param {NoteEntry} note */
  async function trashNote(note) {
    if (!(await saveUnsaved())) return;
    const oldPath = note.path;
    const session = unlockedSessions.get(oldPath);
    if (session?.timer) session.timer();
    unlockedSessions.delete(oldPath);
    selfWritingPaths.add(oldPath);
    await fs.trash(oldPath);
    selfWritingPaths.delete(oldPath);
    await loadAllNotes();
    if (state.activePath === oldPath) {
      const next = [...notesMap.keys()][0] ?? null;
      selectNote(next);
    } else {
      renderSidebar();
      renderList();
    }
  }

  async function promptNewFolder() {
    const name = await /** @type {any} */ (ctx.dialog).prompt(t('folderPrompt'), '', { title: t('newFolder') });
    if (!name || !name.trim()) return;
    const rel = name
      .trim()
      .replace(/^\/+|\/+$/g, '')
      .split('/')
      .map(sanitizeTitle)
      .join('/');
    await fs.mkdir(joinPath(notesRoot, rel), { recursive: true });
    foldersSet.add(rel);
    state.view = 'folder';
    state.selectedFolder = rel;
    renderSidebar();
    renderList();
  }

  /** @param {NoteEntry} note */
  async function promptMoveNote(note) {
    const folder = await /** @type {any} */ (ctx.dialog).prompt(t('movePrompt'), note.folder, {
      title: t('moveToFolder'),
    });
    if (folder === null || folder === undefined) return;
    await moveNoteToFolder(note.path, folder.trim().replace(/^\/+|\/+$/g, ''));
  }

  /**
   * Moves `notePath` into `targetRelFolder` inside Notes root.
   * @param {string} notePath
   * @param {string} targetRelFolder
   */
  async function moveNoteToFolder(notePath, targetRelFolder) {
    const note = notesMap.get(notePath);
    if (!note || note.folder === targetRelFolder || !(await saveUnsaved())) return;
    const destDir = targetRelFolder ? joinPath(notesRoot, targetRelFolder) : notesRoot;
    if (!(await fs.exists(destDir))) await fs.mkdir(destDir, { recursive: true });
    const destPath = await fs.uniquePath(joinPath(destDir, `${note.title}.md`));
    selfWritingPaths.add(notePath);
    selfWritingPaths.add(destPath);
    await fs.move(notePath, destPath);
    for (const target of waiting) if (target.path === notePath) target.path = destPath;
    selfWritingPaths.delete(notePath);
    selfWritingPaths.delete(destPath);
    const session = unlockedSessions.get(notePath);
    if (session) {
      unlockedSessions.delete(notePath);
      unlockedSessions.set(destPath, session);
    }
    await loadAllNotes();
    if (state.activePath === notePath) selectNote(destPath);
    else {
      renderSidebar();
      renderList();
    }
  }

  async function openDailyNote() {
    const today = formatLocalDate();
    const existing = [...notesMap.values()].find((n) => n.title === today);
    if (existing) {
      selectNote(existing.path);
      return;
    }
    const tpl = NOTE_TEMPLATES[0];
    await createNewNote({
      title: today,
      tags: [...tpl.tags],
      body: tpl.body(today, ctx.i18n.locale),
    });
  }

  /** @param {HTMLElement} anchor */
  function openTemplatesMenu(anchor) {
    const today = formatLocalDate();
    openMenu(
      [
        {
          label: t('templateDaily'),
          icon: 'calendar',
          run: () => void openDailyNote(),
        },
        {
          label: t('templateMeeting'),
          icon: 'users',
          run: () =>
            void createNewNote({
              title: NOTE_TEMPLATES[1].title(today, ctx.i18n.locale),
              tags: [...NOTE_TEMPLATES[1].tags],
              body: NOTE_TEMPLATES[1].body(today, ctx.i18n.locale),
            }),
        },
        {
          label: t('templateLecture'),
          icon: 'book',
          run: () =>
            void createNewNote({
              title: NOTE_TEMPLATES[2].title(today, ctx.i18n.locale),
              tags: [...NOTE_TEMPLATES[2].tags],
              body: NOTE_TEMPLATES[2].body(today, ctx.i18n.locale),
            }),
        },
      ],
      { anchor },
    );
  }

  // ─── Import / Export ───────────────────────────────────────────────────
  function pickImageFile() {
    const input = h('input', { type: 'file', accept: 'image/*', multiple: true });
    input.addEventListener('change', () => {
      if (input.files?.length) void handlePasteOrDropImages([...input.files]);
    });
    input.click();
  }

  /** @param {boolean} directory */
  function triggerFileImport(directory) {
    const input = h('input', { type: 'file', multiple: true, accept: '.md,.markdown,.txt' });
    if (directory) input.setAttribute('webkitdirectory', '');
    input.addEventListener('change', async () => {
      if (!input.files?.length) return;
      const targetDir =
        state.view === 'folder' && state.selectedFolder ? joinPath(notesRoot, state.selectedFolder) : notesRoot;
      // The images of a folder come along: its notes show them.
      const files = [...input.files].filter(
        (f) => /\.(md|markdown|txt)$/i.test(f.name) || (directory && f.type.startsWith('image/')),
      );
      let lastPath = null;
      for (const file of files) {
        const rel = file.webkitRelativePath || file.name;
        if (file.type.startsWith('image/')) {
          await fs.writeFile(await fs.uniquePath(joinPath(targetDir, rel)), file, { createParents: true });
          continue;
        }
        const text = await readAnyText(file);
        const mdRel = rel.replace(/\.(md|markdown|txt)$/i, '.md');
        const dest = await fs.uniquePath(joinPath(targetDir, mdRel));
        const { meta, body } = parseFrontMatter(text);
        await fs.writeFile(dest, serializeFrontMatter(meta, body), { createParents: true });
        lastPath = dest;
      }
      await loadAllNotes();
      if (lastPath) selectNote(lastPath);
      else {
        renderSidebar();
        renderList();
      }
    });
    input.click();
  }

  /** @param {HTMLElement} anchor */
  function openImportMenu(anchor) {
    openMenu(
      [
        { label: t('importFiles'), icon: 'file-plus', run: () => triggerFileImport(false) },
        { label: t('importFolder'), icon: 'folder-plus', run: () => triggerFileImport(true) },
      ],
      { anchor },
    );
  }

  /** @param {HTMLElement} anchor */
  function openExportMenu(anchor) {
    const active = getActiveNote();
    openMenu(
      [
        {
          label: t('exportMd'),
          icon: 'file-text',
          disabled: !active || active.locked,
          run: () => {
            if (!active) return;
            const md = serializeFrontMatter({ ...active.meta, encrypted: null }, active.body);
            fs.downloadBlob(new Blob([md], { type: 'text/markdown;charset=utf-8' }), `${active.title}.md`);
          },
        },
        {
          label: t('exportHtml'),
          icon: 'file-code',
          disabled: !active || active.locked,
          run: async () => {
            if (!active) return;
            const rendered = await renderMarkdown(active.body, { math: true, footnotes: true, wikiLinks: true });
            const bodyHtml = await embedImages(rendered, fs, parentOf(active.path));
            const doc = `<!doctype html>\n<html lang="${ctx.i18n.locale}"><head><meta charset="utf-8"><title>${escapeHtml(active.title)}</title></head><body>${bodyHtml}</body></html>`;
            fs.downloadBlob(new Blob([doc], { type: 'text/html;charset=utf-8' }), `${active.title}.html`);
          },
        },
        {
          label: t('exportPrint'),
          icon: 'file',
          disabled: !active || active.locked,
          run: printNote,
        },
        'separator',
        {
          label: t('exportZip'),
          icon: 'file-zip',
          run: () => void fs.download(notesRoot),
        },
        {
          label: t('exportJson'),
          icon: 'archive',
          run: () => {
            const bundle = {
              exportedAt: new Date().toISOString(),
              notes: [...notesMap.values()].map((n) => ({
                path: n.path.slice(notesRoot.length + 1),
                title: n.title,
                folder: n.folder,
                meta: n.meta,
                body: n.locked ? null : n.body,
              })),
            };
            fs.downloadBlob(
              new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' }),
              'nexus-notes-export.json',
            );
          },
        },
      ],
      { anchor },
    );
  }

  // ─── Keyboard Shortcuts & Commands ─────────────────────────────────────
  const scOpts = { allowInInputs: true };
  ctx.shortcuts.register('Mod+N', () => void createNewNote(), scOpts);
  ctx.shortcuts.register(
    'Mod+S',
    () => {
      const active = getActiveNote();
      if (active) void saveNoteNow(active);
    },
    scOpts,
  );
  // In the edit mode there is no preview that the print command of the browser could print.
  ctx.shortcuts.register('Mod+P', () => void printNote(), scOpts);
  ctx.shortcuts.register('Mod+B', () => cmEditor.format('bold'), scOpts);
  ctx.shortcuts.register('Mod+I', () => cmEditor.format('italic'), scOpts);
  ctx.shortcuts.register('Mod+K', () => cmEditor.format('link'), scOpts);
  ctx.shortcuts.register('Mod+F', () => cmEditor.find(), scOpts);

  /**
   * Files or another window renamed or moved a note or a folder of notes: the notes, their unsaved text and
   * their passwords go along. A note that left the Notes folder also leaves the list.
   * @param {string} from @param {string} to
   */
  async function followMove(from, to) {
    const next = (/** @type {string} */ path) =>
      path === from || path.startsWith(`${from}/`) ? to + path.slice(from.length) : path;
    cancelSave?.(); // it would write a note back to its old place
    for (const target of waiting) target.path = next(target.path);
    for (const path of [...notesMap.keys()].filter((p) => next(p) !== p)) {
      const dest = next(path);
      const session = unlockedSessions.get(path);
      if (session) {
        unlockedSessions.delete(path);
        unlockedSessions.set(dest, session);
        touchUnlockedSession(dest);
      }
      const entry = await readNoteEntry(dest);
      const old = /** @type {NoteEntry} */ (notesMap.get(path));
      notesMap.delete(path);
      if (!dest.startsWith(`${notesRoot}/`) || !dest.endsWith('.md')) notesMap.delete(dest);
      if (unsaved.delete(path)) {
        void drafts.drop(draftId(old));
        Object.assign(entry, { body: old.body, meta: old.meta });
        unsaved.set(dest, entry);
      }
      if (shownPath === path) shownPath = dest;
      if (state.activePath === path) state.activePath = dest;
    }
    for (const [path, url] of [...imageBlobUrls]) if (imageBlobUrls.delete(path)) imageBlobUrls.set(next(path), url);
    state.selectedFolder = next(joinPath(notesRoot, state.selectedFolder)).slice(notesRoot.length + 1);
    await loadAllNotes(); // saves the unsaved text first
    selectNote(notesMap.has(state.activePath ?? '') ? state.activePath : ([...notesMap.keys()][0] ?? null));
  }

  // A picture that was edited is loaded again.
  fs.watch(
    '/',
    async (/** @type {any} */ { path }) => {
      const url = imageBlobUrls.get(path);
      if (!url) return;
      URL.revokeObjectURL(url);
      imageBlobUrls.delete(path);
      await released(previewPaneEl);
      schedulePreview();
    },
    { recursive: true },
  );

  // Watch Notes root for external edits or second open window (conflict-safe)
  fs.watch(
    notesRoot,
    async (/** @type {any} */ event) => {
      const gone = event?.type === 'trashed' ? event.oldPath : event?.path; // the new path is in the trash
      if (!gone || selfWritingPaths.has(gone)) return;
      if (event.type === 'moved') return followMove(event.oldPath, event.path);
      if (event.type === 'deleted' || event.type === 'trashed') {
        for (const path of [...notesMap.keys()]) {
          // Text that waits for the autosave is not in the trash: that save writes the note back.
          if ((path !== gone && !path.startsWith(`${gone}/`)) || unsaved.has(path)) continue;
          notesMap.delete(path);
          if (state.activePath === path) selectNote([...notesMap.keys()][0] ?? null);
        }
        for (const rel of foldersSet) if (`${notesRoot}/${rel}/`.startsWith(`${gone}/`)) foldersSet.delete(rel);
        await loadTrash();
        renderSidebar();
        renderList();
        return;
      }
      if (event.path.endsWith('.md') && (await fs.exists(event.path))) {
        if (unsaved.has(event.path)) {
          cancelSave?.();
          await saveUnsaved(); // it keeps both versions
          return;
        }
        const wasLocked = notesMap.get(event.path)?.locked;
        const entry = await readNoteEntry(event.path);
        const session = unlockedSessions.get(event.path);
        if (session && entry.meta.encrypted) {
          try {
            session.body = entry.body = await ctx.crypto.decryptText(entry.meta.encrypted, session.password);
          } catch {
            await lockNoteInMemory(event.path); // another password now
          }
        }
        if (state.activePath === event.path && entry.locked !== wasLocked) renderMain();
        else if (state.activePath === event.path && !entry.locked) {
          if (cmEditor.text !== entry.body) {
            cmEditor.setText(entry.body);
            state.saveStatus = 'conflict';
            renderStatus();
            void renderPreview();
          }
        }
        renderSidebar();
        renderList();
        renderInspector();
      }
    },
    { recursive: true },
  );

  ctx.i18n.onChange(() => {
    searchInput.placeholder = t('searchPlaceholder');
    cmEditor.setLocale(ctx.i18n.locale);
    renderSidebar();
    renderList();
    renderMain();
    renderInspector();
  });

  // ─── Initial Load & Intent Handling ────────────────────────────────────
  await restoreDrafts();
  await loadAllNotes();
  const launchPath = /** @type {string | undefined} */ (args.intent?.path ?? args.path);
  // After a reload the note that was open last. It can be outside the notes folder, like the launch path.
  const openPath = args.restoredState ? state.activePath : launchPath;
  if (openPath && (await fs.exists(openPath))) {
    if (!notesMap.has(openPath)) await readNoteEntry(openPath);
    selectNote(openPath);
  } else {
    const first = filterNotes([...notesMap.values()], { sortBy: state.sortBy })[0]?.note.path ?? null;
    selectNote(first);
  }

  /** @param {import('../../kernel/types').Intent} intent */
  function onIntent(intent) {
    if (intent.path) {
      const { path } = intent;
      void saveUnsaved()
        .then(() => (unsaved.has(path) ? null : readNoteEntry(path))) // could not be saved: keep the text
        .then(() => selectNote(path));
    } else if (intent.action === 'share' && typeof intent.data === 'string') {
      void createNewNote({ body: intent.data });
    }
  }
  if (args.intent?.action === 'share' && args.restoredState === undefined) onIntent(args.intent); // not again after a reload

  return {
    async canClose() {
      if (await saveUnsaved()) return true;
      if (!(await ctx.dialog.confirm(t('closeUnsaved')))) return false;
      for (const note of unsaved.values()) await drafts.drop(draftId(note)); // thrown away
      return true;
    },
    saveState: () => ({
      view: state.view,
      selectedFolder: state.selectedFolder,
      selectedTag: state.selectedTag,
      activePath: state.activePath,
      query: state.query,
      dateFrom: state.dateFrom,
      dateTo: state.dateTo,
      sortBy: state.sortBy,
      mode: state.mode,
      showInspector: state.showInspector,
    }),
    onIntent,
    onLaunch: ({ path }) => {
      if (path) onIntent({ action: 'open', type: 'text/markdown', path: String(path) });
    },
    unmount() {
      drafts.close();
      cancelSave?.();
      cancelPreview?.();
      for (const session of unlockedSessions.values()) if (session.timer) session.timer();
      for (const url of imageBlobUrls.values()) URL.revokeObjectURL(url);
      cmEditor.destroy();
    },
  };
}
