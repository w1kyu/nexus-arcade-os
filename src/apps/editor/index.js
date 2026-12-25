// Nexus Edit: a tabbed text and code editor on CodeMirror 6. Files open from the VFS (intents,
// Open dialog, drag & drop from the File Explorer); unsaved work survives reloads as drafts and
// closing asks before anything is lost. Nothing runs at import time.
import { h, icon, iconButton } from '../../ui/dom.js';
import { draggedPaths, PATHS_MIME } from '../../ui/file-icons.js';
import { readAnyText } from '../../ui/document.js';
import { createDrafts } from '../../ui/drafts.js';
import { renderMarkdown } from '../../ui/markdown.js';
import { openModal } from '../../ui/overlay.js';
import { createEditor } from './editor.js';
import { detectEol, fileName, FONT_SIZES, tabTitles, toEditor, toFile, untitledName, zoom } from './model.js';
import './styles.css';

const MAX_BYTES = 8_000_000;
const TEXT_TYPES = /^text\/|json|xml|yaml|javascript|typescript|x-sh|sql|svg/;

/** @type {import('../../kernel/types').AppModule['commands']} */
export const commands = {
  'editor.new': (ctx) => ctx.commands.execute('shell.launchApp', { appId: 'nexus.editor', args: { newFile: true } }),
};

/**
 * @typedef {object} Tab
 * @property {string} id
 * @property {string | null} path
 * @property {string} untitled        name while there is no path
 * @property {import('./editor.js').Editor} editor
 * @property {string} saved           text at the last save/load ("\n" line ends)
 * @property {string} raw             the file at the last save/load: its byte order mark and line ends
 * @property {number} [modified]     the version of the file at the last save/load; none: any may be replaced
 * @property {import('./model.js').Eol} eol
 * @property {import('./model.js').Eol} savedEol  line end at the last save/load
 * @property {boolean} readOnly
 * @property {'changed' | 'deleted' | null} conflict
 * @property {boolean} saving
 * @property {(() => void) | null} unwatch
 * @property {HTMLElement} el
 * @property {HTMLElement} preview
 * @property {{ line: number, column: number, selected: number }} cursor
 */

/** @type {import('../../kernel/types').AppModule['mount']} */
export async function mount(container, ctx, args) {
  const t = (/** @type {string} */ key, /** @type {Record<string, unknown>} */ vars) => ctx.i18n.t(key, vars);
  const fs = /** @type {any} */ (ctx.fs);
  const saved = /** @type {any} */ (args.restoredState ?? null);
  const prefs = /** @type {any} */ ((await ctx.storage.kv.get('prefs')) ?? {});
  const drafts = createDrafts(ctx);

  const state = {
    wrap: /** @type {boolean} */ (prefs.wrap ?? false),
    fontSize: /** @type {number} */ (prefs.fontSize ?? FONT_SIZES.default),
    preview: /** @type {boolean} */ (prefs.preview ?? true),
  };
  /** @type {Tab[]} */
  const tabs = [];
  /** @type {Tab | null} */
  let active = null;

  // ─── Layout ─────────────────────────────────────────────────────────────
  const btn = (/** @type {string} */ iconName, /** @type {string} */ key, /** @type {() => void} */ run) => {
    const b = iconButton({ icon: iconName, label: t(key), onClick: run });
    b.dataset.label = key;
    return b;
  };
  const wrapBtn = btn('view-list', 'toolbar.wrap', () => toggleWrap());
  const previewBtn = btn('eye', 'toolbar.preview', () => togglePreview());
  const toolbar = h(
    'div',
    { class: 'nx-edit-toolbar', role: 'toolbar', 'aria-label': t('title') },
    btn('file-plus', 'toolbar.new', () => newTab()),
    btn('folder-open', 'toolbar.open', () => void openDialog()),
    btn('download', 'toolbar.save', () => active && void save(active)),
    h('span', { class: 'nx-edit-sep' }),
    btn('search', 'toolbar.find', () => active?.editor.find()),
    btn('hash', 'toolbar.gotoLine', () => active?.editor.gotoLine()),
    wrapBtn,
    previewBtn,
    h('span', { class: 'nx-edit-sep' }),
    btn('zoom-out', 'toolbar.zoomOut', () => setFont(zoom(state.fontSize, -1))),
    btn('zoom-in', 'toolbar.zoomIn', () => setFont(zoom(state.fontSize, 1))),
  );
  // A group of buttons, not a tablist: each file also has a close button, which a tablist may not
  // contain (axe aria-required-children). The open file is marked with aria-current.
  const tabBar = h('div', { class: 'nx-edit-tabs', role: 'group', 'aria-label': t('tabs') });
  const body = h('div', { class: 'nx-edit-body' });
  const empty = h(
    'div',
    { class: 'nx-empty nx-edit-empty' },
    icon('file-code', { size: 40 }),
    h('p', { text: t('empty') }),
    h(
      'div',
      { class: 'nx-edit-empty-actions' },
      h('button', { class: 'nx-btn is-primary', type: 'button', onclick: () => newTab() }, t('toolbar.new')),
      h('button', { class: 'nx-btn', type: 'button', onclick: () => void openDialog() }, t('toolbar.open')),
    ),
  );
  const pos = h('span', { dataset: { testid: 'edit-position' } });
  const lang = h('span', { dataset: { testid: 'edit-language' } });
  const eolBtn = h('button', {
    type: 'button',
    class: 'nx-edit-status-action',
    onclick: () => cycleEol(),
    dataset: { testid: 'edit-eol' },
  });
  const sizeBtn = h('button', {
    type: 'button',
    class: 'nx-edit-status-action',
    onclick: () => setFont(FONT_SIZES.default),
  });
  const status = h(
    'footer',
    { class: 'nx-edit-status', dataset: { testid: 'edit-status' } },
    pos,
    h('span', { class: 'nx-edit-status-fill' }),
    lang,
    h('span', { text: 'UTF-8', title: t('status.encoding') }),
    eolBtn,
    sizeBtn,
  );
  const root = h('div', { class: 'nx-edit', dataset: { testid: 'editor' } }, toolbar, tabBar, body, status);
  container.replaceChildren(root);

  // ─── Tabs ──────────────────────────────────────────────────────────────
  const isDirty = (/** @type {Tab} */ tab) =>
    tab.editor.text !== tab.saved || (tab.path ? tab.eol !== tab.savedEol : tab.editor.text !== '');
  const titles = () => tabTitles(tabs.map((x) => ({ id: x.id, path: x.path, untitled: x.untitled })));

  /**
   * @param {{ path?: string | null, text?: string, saved?: string, raw?: string, modified?: number, eol?: import('./model.js').Eol, savedEol?: import('./model.js').Eol, readOnly?: boolean, untitled?: string }} init
   */
  function addTab(init) {
    const { path = null, text = '', saved: savedText = text, eol = 'LF', readOnly = false, untitled } = init;
    const name = path
      ? fileName(path)
      : (untitled ??
        untitledName(
          tabs.map((x) => x.untitled),
          t('untitled'),
        ));
    const el = h('div', { class: 'nx-edit-pane' });
    const preview = h('div', { class: 'nx-edit-preview nx-markdown', 'aria-label': t('toolbar.preview') });
    /** @type {Tab} */
    const tab = /** @type {any} */ ({
      id: crypto.randomUUID(),
      path,
      untitled: path ? '' : name,
      saved: savedText,
      raw: init.raw ?? '',
      modified: init.modified,
      eol,
      savedEol: init.savedEol ?? eol,
      readOnly,
      conflict: null,
      saving: false,
      unwatch: null,
      el,
      preview,
      cursor: { line: 1, column: 1, selected: 0 },
    });
    tab.editor = createEditor({
      text,
      name,
      locale: ctx.i18n.locale,
      wrap: state.wrap,
      fontSize: state.fontSize,
      readOnly,
      onUpdate: (u) => {
        tab.cursor = u;
        if (u.docChanged) {
          keepDraft(tab);
          renderTabs();
          if (tab === active) schedulePreview();
        }
        if (tab === active) renderStatus();
      },
    });
    el.append(h('div', { class: 'nx-edit-cm' }, tab.editor.dom), preview);
    body.append(el);
    tabs.push(tab);
    keepDraft(tab); // shared or dropped text is unsaved from the start
    watch(tab);
    void tab.editor.setLanguage(name).then(() => tab === active && renderStatus());
    select(tab);
    return tab;
  }

  /** @param {Tab} tab */
  function select(tab) {
    active = tab;
    for (const x of tabs) x.el.hidden = x !== tab;
    empty.remove();
    renderTabs();
    renderStatus();
    renderNotice(tab);
    void renderPreview();
    requestAnimationFrame(() => tab.editor.focus());
    ctx.window?.stateChanged();
  }

  function newTab() {
    addTab({});
  }

  /** @param {Tab} tab @param {{ force?: boolean }} [options] */
  async function closeTab(tab, { force = false } = {}) {
    if (!force && isDirty(tab)) {
      const choice = await askSave([tab]);
      if (choice === 'cancel') return false;
      if (choice === 'save' && !(await save(tab))) return false;
    }
    tab.unwatch?.();
    tab.editor.destroy();
    tab.el.remove();
    const index = tabs.indexOf(tab);
    tabs.splice(index, 1);
    void drafts.drop(tab.id);
    if (active === tab) {
      active = tabs[Math.min(index, tabs.length - 1)] ?? null;
      if (active) select(active);
      else showEmpty();
    } else renderTabs();
    ctx.window?.stateChanged();
    return true;
  }

  function showEmpty() {
    body.append(empty);
    renderTabs();
    renderStatus();
  }

  function renderTabs() {
    const names = titles();
    tabBar.replaceChildren(
      ...tabs.map((tab) => {
        const dirty = isDirty(tab);
        const title = /** @type {string} */ (names.get(tab.id));
        return h(
          'div',
          {
            class: `nx-edit-tab${tab === active ? ' is-active' : ''}${dirty ? ' is-dirty' : ''}`,
          },
          h(
            'button',
            {
              type: 'button',
              class: 'nx-edit-tab-label',
              'aria-current': tab === active ? 'true' : undefined,
              title: tab.path ?? title,
              onclick: () => select(tab),
              onauxclick: (/** @type {MouseEvent} */ e) => e.button === 1 && void closeTab(tab),
              dataset: { testid: 'edit-tab' },
            },
            title,
            dirty ? h('span', { class: 'nx-edit-dirty', 'aria-label': t('dirty'), title: t('dirty') }) : null,
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'nx-edit-tab-close',
              'aria-label': t('closeTab', { name: title }),
              onclick: () => void closeTab(tab),
            },
            icon('x', { size: 12 }),
          ),
        );
      }),
    );
    const current = active ? `${isDirty(active) ? '● ' : ''}${names.get(active.id)} — ` : '';
    ctx.window?.setTitle(`${current}${t('title')}`);
  }

  function renderStatus() {
    status.hidden = !active;
    if (!active) return;
    const c = active.cursor;
    pos.textContent = `${t('status.position', { line: c.line, column: c.column })}${c.selected ? ` ${t('status.selected', { count: c.selected })}` : ''}`;
    lang.textContent = active.editor.language ?? t('status.plain');
    eolBtn.textContent = active.eol;
    eolBtn.title = t('status.eol');
    sizeBtn.textContent = `${Math.round((state.fontSize / FONT_SIZES.default) * 100)} %`;
    sizeBtn.title = t('status.zoom');
    wrapBtn.setAttribute('aria-pressed', String(state.wrap));
    const md = isMarkdown(active);
    previewBtn.hidden = !md;
    previewBtn.setAttribute('aria-pressed', String(state.preview));
  }

  /** Notice above the editor: changed elsewhere, deleted, read-only. @param {Tab} tab */
  function renderNotice(tab) {
    tab.el.querySelector('.nx-edit-notice')?.remove();
    const key = tab.conflict ?? (tab.readOnly ? 'readOnly' : null);
    if (!key) return;
    const actions =
      key === 'changed'
        ? [
            h('button', { class: 'nx-btn', type: 'button', onclick: () => void reload(tab) }, t('notice.reload')),
            h(
              'button',
              {
                class: 'nx-btn',
                type: 'button',
                onclick: () => ((tab.conflict = null), (tab.modified = undefined), renderNotice(tab)),
              },
              t('notice.keep'),
            ),
          ]
        : [h('button', { class: 'nx-btn', type: 'button', onclick: () => void saveAs(tab) }, t('notice.saveAs'))];
    tab.el.prepend(
      h(
        'div',
        { class: `nx-edit-notice is-${key}`, role: 'status' },
        icon('warning', { size: 16 }),
        h('span', { text: t(`notice.${key}`) }),
        ...actions,
      ),
    );
  }

  // ─── Files ─────────────────────────────────────────────────────────────
  /** UTF-8 text with its byte order mark, null for anything else. @param {Blob} blob */
  async function readWithMark(blob) {
    try {
      return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await blob.arrayBuffer());
    } catch {
      return null;
    }
  }

  /** Text that is not UTF-8 is shown, but read-only: saving it would destroy the file. @param {string} path */
  async function readRaw(path) {
    const utf8 = await readWithMark(await fs.readFile(path, { as: 'blob' }));
    return { raw: utf8 ?? /** @type {string} */ (await fs.readText(path)), lossy: utf8 === null };
  }

  /** @param {string} path */
  async function openPath(path) {
    const existing = tabs.find((x) => x.path === path);
    if (existing) return select(existing);
    try {
      const node = await fs.stat(path);
      if (!node) throw new Error(t('errors.notFound', { name: path }));
      if (node.type !== 'file') return;
      if (node.size > MAX_BYTES) throw new Error(t('errors.tooLarge', { name: node.name }));
      if (
        !TEXT_TYPES.test(node.mime) &&
        node.size > 0 &&
        !node.name.startsWith('.') &&
        node.mime !== 'application/octet-stream'
      )
        throw new Error(t('errors.binary', { name: node.name }));
      const { raw, lossy } = await readRaw(path);
      const eol = detectEol(raw);
      const text = toEditor(raw);
      // An empty untitled tab that was never touched is replaced by the opened file.
      const blank = tabs.length === 1 && !tabs[0]?.path && !tabs[0]?.editor.text ? tabs[0] : null;
      addTab({ path, text, raw, modified: node.modified, eol, readOnly: !!node.readOnly || lossy });
      if (blank) void closeTab(blank, { force: true });
    } catch (error) {
      ctx.notify({ title: t('errors.openTitle'), body: String(/** @type {Error} */ (error).message) });
    }
  }

  /** Text from the computer opens as a new, unsaved tab. @param {File} file */
  async function openFile(file) {
    if (file.size > MAX_BYTES) throw new Error(t('errors.tooLarge', { name: file.name }));
    const raw = (await readWithMark(file)) ?? (await readAnyText(file));
    const text = toEditor(raw);
    if (text.includes('\0')) throw new Error(t('errors.binary', { name: file.name }));
    addTab({ text, saved: '', raw, eol: detectEol(raw), untitled: file.name });
  }

  async function openDialog() {
    const picked = await /** @type {any} */ (ctx.dialog).openFile({
      title: t('toolbar.open'),
      multiple: true,
      startIn: active?.path ? active.path.slice(0, active.path.lastIndexOf('/')) : undefined,
    });
    for (const path of [picked ?? []].flat()) await openPath(path);
  }

  /** @param {Tab} tab @returns {Promise<boolean>} */
  async function save(tab) {
    if (!tab.path || tab.readOnly || tab.conflict === 'deleted') return saveAs(tab);
    if (tab.conflict === 'changed') {
      const node = await fs.stat(tab.path); // the version that the user allows to replace
      if (!(await askReplace(tab))) return false;
      tab.modified = node?.modified;
    }
    const saved = await writeTo(tab, tab.path, tab.modified);
    if (saved !== null) return saved;
    // Not the version that this tab knows: renamed or tagged, or another window was faster.
    const node = await fs.stat(tab.path);
    if (node && (await readRaw(tab.path)).raw === tab.raw) tab.modified = node.modified;
    else tab.conflict = node ? 'changed' : 'deleted';
    renderNotice(tab);
    return save(tab);
  }

  /** @param {Tab} tab @returns {Promise<boolean>} */
  async function saveAs(tab) {
    const titlesMap = titles();
    const path = await /** @type {any} */ (ctx.dialog).saveFile({
      title: t('toolbar.saveAs'),
      suggestedName: tab.path || /\.\w+$/.test(tab.untitled) ? titlesMap.get(tab.id) : `${titlesMap.get(tab.id)}.txt`,
      startIn: tab.path && !tab.readOnly ? tab.path.slice(0, tab.path.lastIndexOf('/')) : `${ctx.fs.home}/Documents`,
    });
    if (!path) return false;
    const ok = !!(await writeTo(tab, path));
    if (ok && path !== tab.path) {
      tab.path = path;
      tab.untitled = '';
      tab.readOnly = false;
      tab.editor.setReadOnly(false);
      watch(tab);
      await tab.editor.setLanguage(fileName(path));
      renderTabs();
      renderStatus();
      ctx.window?.stateChanged();
    }
    return ok;
  }

  /**
   * @param {Tab} tab @param {string} path @param {number} [ifModified]  the version that it may replace
   * @returns {Promise<boolean | null>} null: the file has another version
   */
  async function writeTo(tab, path, ifModified) {
    const { eol } = tab;
    const { text } = tab.editor;
    const raw = toFile(text, eol, tab.raw);
    tab.saving = true;
    try {
      tab.modified = (await fs.writeFile(path, raw, { ifModified })).modified;
      tab.saved = text;
      tab.raw = raw;
      // In a file with mixed line ends another one may be the usual one now.
      tab.savedEol = /[\r\n]/.test(raw) ? detectEol(raw) : eol;
      if (tab.eol === eol) tab.eol = tab.savedEol;
      tab.conflict = null;
      keepDraft(tab); // text typed while the file was written stays a draft
      renderNotice(tab);
      renderTabs();
      renderStatus();
      ctx.notify({ title: t('done.saved', { name: fileName(path) }), timeoutMs: 2000 });
      return true;
    } catch (error) {
      if (/** @type {any} */ (error).code === 'ECHANGED') return null;
      ctx.notify({ title: t('errors.saveTitle'), body: String(/** @type {Error} */ (error).message) });
      return false;
    } finally {
      tab.saving = false;
    }
  }

  /** @param {Tab} tab */
  async function reload(tab) {
    if (!tab.path) return;
    const node = await fs.stat(tab.path);
    const { raw, lossy } = await readRaw(tab.path);
    if (lossy) {
      tab.readOnly = true;
      tab.editor.setReadOnly(true);
    }
    const text = toEditor(raw);
    tab.saved = text;
    tab.raw = raw;
    tab.modified = node?.modified;
    tab.eol = tab.savedEol = detectEol(raw);
    tab.editor.setText(text);
    tab.conflict = null;
    renderNotice(tab);
    renderTabs();
    renderStatus();
  }

  /** Follows renames, reloads clean tabs changed elsewhere, flags dirty ones. @param {Tab} tab */
  function watch(tab) {
    tab.unwatch?.();
    tab.unwatch = null;
    if (!tab.path) return;
    const onChange = (/** @type {any} */ change) => {
      const from = change.oldPath ?? change.path;
      // A folder above the file announces only itself.
      if (tab.saving || !tab.path || (tab.path !== from && !tab.path.startsWith(`${from}/`))) return;
      if (change.type === 'moved') {
        tab.path = change.path + tab.path.slice(from.length);
        keepDraft(tab); // it holds the path
        void tab.editor.setLanguage(fileName(tab.path)).then(() => renderStatus());
        renderTabs();
        ctx.window?.stateChanged();
      } else if (change.type === 'trashed' || change.type === 'deleted') {
        tab.conflict = 'deleted';
        renderNotice(tab);
      } else if (change.type === 'modified' && change.path === tab.path) {
        if (isDirty(tab)) {
          tab.conflict = 'changed';
          renderNotice(tab);
        } else void reload(tab);
      }
    };
    tab.unwatch = fs.watch('/', onChange, { recursive: true });
  }

  // ─── Drafts: unsaved text survives a reload ────────────────────────────
  /** @param {Tab} tab */
  function keepDraft(tab) {
    if (!isDirty(tab)) return void drafts.drop(tab.id);
    drafts.set(tab.id, () => {
      const { path, untitled, saved: base, eol } = tab;
      return { path, untitled, base, eol, text: tab.editor.text };
    });
  }

  // ─── Closing ───────────────────────────────────────────────────────────
  /**
   * Asks whether to save. @param {Tab[]} dirty
   * @returns {Promise<'save' | 'discard' | 'cancel'>}
   */
  function askSave(dirty) {
    const names = titles();
    const one = dirty.length === 1;
    return openModal({
      title: t(one ? 'confirm.oneTitle' : 'confirm.manyTitle', {
        name: names.get(/** @type {Tab} */ (dirty[0]).id),
        count: dirty.length,
      }),
      body: one
        ? t('confirm.oneBody')
        : h(
            'div',
            {},
            h('p', { text: t('confirm.manyBody') }),
            h('ul', {}, ...dirty.map((x) => h('li', { text: names.get(x.id) ?? '' }))),
          ),
      actions: [
        { label: t('confirm.cancel'), value: /** @type {const} */ ('cancel') },
        { label: t('confirm.discard'), value: /** @type {const} */ ('discard'), variant: 'danger' },
        {
          label: t(one ? 'confirm.save' : 'confirm.saveAll'),
          value: /** @type {const} */ ('save'),
          variant: 'primary',
        },
      ],
      dismissValue: /** @type {const} */ ('cancel'),
    });
  }

  /** Asks before a save replaces the version from somewhere else. @param {Tab} tab @returns {Promise<boolean>} */
  function askReplace(tab) {
    return openModal({
      title: t('confirm.replaceTitle', { name: titles().get(tab.id) }),
      body: t('confirm.replaceBody'),
      actions: [
        { label: t('confirm.cancel'), value: false },
        { label: t('confirm.replace'), value: true, variant: 'danger' },
      ],
      dismissValue: false,
    });
  }

  // ─── Commands ──────────────────────────────────────────────────────────
  function toggleWrap() {
    state.wrap = !state.wrap;
    for (const tab of tabs) tab.editor.setWrap(state.wrap);
    persist();
    renderStatus();
  }
  function togglePreview() {
    state.preview = !state.preview;
    persist();
    void renderPreview();
    renderStatus();
  }
  /** @param {number} px */
  function setFont(px) {
    state.fontSize = px;
    for (const tab of tabs) tab.editor.setFontSize(px);
    persist();
    renderStatus();
  }
  function cycleEol() {
    if (!active) return;
    const order = /** @type {const} */ (['LF', 'CRLF', 'CR']);
    active.eol = order[(order.indexOf(active.eol) + 1) % order.length] ?? 'LF';
    renderTabs();
    renderStatus();
    keepDraft(active);
  }
  function persist() {
    void ctx.storage.kv.set('prefs', { wrap: state.wrap, fontSize: state.fontSize, preview: state.preview });
  }

  const isMarkdown = (/** @type {Tab} */ tab) =>
    /\.(md|markdown)$/i.test(tab.path ?? '') || tab.editor.language === 'Markdown';
  let previewTimer = 0;
  const schedulePreview = () => {
    clearTimeout(previewTimer);
    previewTimer = window.setTimeout(() => void renderPreview(), 250);
  };
  async function renderPreview() {
    const tab = active;
    if (!tab) return;
    const show = state.preview && isMarkdown(tab);
    tab.el.classList.toggle('has-preview', show);
    if (!show) return;
    const html = await renderMarkdown(tab.editor.text);
    if (tab === active) tab.preview.innerHTML = html;
  }

  // Shortcuts for this window (they win over system ones such as Ctrl+W).
  const opts = { allowInInputs: true };
  ctx.shortcuts.register('Mod+S', () => active && void save(active), opts);
  ctx.shortcuts.register('Mod+Shift+S', () => active && void saveAs(active), opts);
  ctx.shortcuts.register('Mod+O', () => void openDialog(), opts);
  ctx.shortcuts.register('Mod+Alt+N', () => newTab(), opts);
  ctx.shortcuts.register('Mod+W', () => active && void closeTab(active), opts);
  ctx.shortcuts.register('Mod+F', () => active?.editor.find(), opts);
  ctx.shortcuts.register('Mod+G', () => active?.editor.gotoLine(), opts);
  // These would otherwise open the shortcut overview and the launcher.
  ctx.shortcuts.register('Mod+/', () => active?.editor.toggleComment(), opts);
  ctx.shortcuts.register('Mod+Space', () => active?.editor.complete(), opts);
  ctx.shortcuts.register('Alt+Z', () => toggleWrap(), opts);
  ctx.shortcuts.register('Mod+Alt+P', () => togglePreview(), opts);
  ctx.shortcuts.register('Mod+=', () => setFont(zoom(state.fontSize, 1)), opts);
  ctx.shortcuts.register('Mod+-', () => setFont(zoom(state.fontSize, -1)), opts);
  ctx.shortcuts.register('Mod+0', () => setFont(FONT_SIZES.default), opts);

  // Drops: files from the File Explorer open; files from the computer open as new tabs.
  // Capture phase, so CodeMirror doesn't insert the dragged paths as text. Plain text drags
  // (selected text) still go to the editor.
  const isFileDrag = (/** @type {DragEvent} */ e) => {
    const types = e.dataTransfer?.types ?? [];
    return types.includes(PATHS_MIME) || types.includes('Files');
  };
  root.addEventListener(
    'dragover',
    (e) => {
      if (!isFileDrag(e)) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      root.classList.add('is-drop-target');
    },
    { capture: true },
  );
  root.addEventListener('dragleave', (e) => {
    if (!root.contains(/** @type {Node | null} */ (e.relatedTarget))) root.classList.remove('is-drop-target');
  });
  root.addEventListener(
    'drop',
    (e) => {
      root.classList.remove('is-drop-target');
      const dt = e.dataTransfer;
      if (!dt || !isFileDrag(e)) return;
      e.preventDefault();
      e.stopPropagation();
      if (dt.types.includes(PATHS_MIME)) {
        for (const path of draggedPaths(dt.getData(PATHS_MIME))) void openPath(path);
        return;
      }
      for (const file of dt.files)
        void openFile(file).catch((error) => ctx.notify({ title: t('errors.openTitle'), body: error.message }));
    },
    { capture: true },
  );

  ctx.i18n.onChange(() => {
    for (const b of toolbar.querySelectorAll('[data-label]')) {
      const label = t(/** @type {string} */ (/** @type {HTMLElement} */ (b).dataset.label));
      b.setAttribute('aria-label', label);
      /** @type {HTMLElement} */ (b).dataset.tooltip = label;
    }
    for (const tab of tabs) {
      tab.editor.setLocale(ctx.i18n.locale);
      renderNotice(tab);
    }
    renderTabs();
    renderStatus();
  });

  // ─── Start: restore tabs and drafts, then open what we were launched with ─────
  const { all, left: found } = await drafts.list();
  /** Those that no other window takes over. @type {any[]} */
  const left = [];
  for (const d of found) if (await drafts.take(d.id)) left.push(d);
  // Up to 1.1.1 all drafts were in one record.
  const old = /** @type {any} */ ((await ctx.storage.kv.get('drafts')) ?? {});
  /** @type {any[]} */
  const known = saved?.tabs ?? [];
  /** @type {Tab | undefined} */
  let again;
  // The tabs of all browser tabs share one saved session, so a draft may be missing there: open it too.
  for (const s of [...known, ...left.filter((d) => !known.some((x) => x.id === d.id))]) {
    const draft = all.find((d) => d.id === s.id) ?? old[s.id];
    if (found.includes(draft) && !left.includes(draft)) continue; // another window took it over
    /** @type {Tab | undefined} */
    let tab;
    if (s.path) {
      const node = await fs.stat(s.path).catch(() => null);
      const disk = node?.type === 'file' ? await readRaw(s.path) : null;
      if (disk === null && !draft) continue;
      const diskText = toEditor(disk?.raw ?? '');
      tab = addTab({
        path: s.path,
        text: draft?.text ?? diskText,
        saved: disk === null ? '\u0000' : (draft?.base ?? diskText),
        raw: disk?.raw,
        modified: node?.modified,
        eol: draft?.eol ?? detectEol(disk?.raw ?? ''),
        savedEol: detectEol(disk?.raw ?? ''),
        readOnly: !!node?.readOnly || !!disk?.lossy,
      });
      if (disk === null) tab.conflict = 'deleted';
      else if (tab.saved !== diskText) tab.conflict = 'changed';
      renderNotice(tab);
    } else tab = addTab({ text: draft?.text ?? '', saved: '', untitled: s.untitled, eol: (draft ?? s).eol });
    if (s.id === saved?.active) again = tab;
  }
  drafts.flush();
  for (const d of left) void drafts.drop(d.id);
  if (saved) void ctx.storage.kv.delete('drafts');
  if (again) select(again);
  const launchPath = /** @type {string | undefined} */ (args.intent?.path ?? args.path);
  if (launchPath && !saved) await openPath(launchPath); // after a reload it is one of the saved tabs
  if (args.intent?.action === 'share' && args.restoredState === undefined) onIntent(args.intent); // not again after a reload
  if (!tabs.length) {
    if (!saved) newTab();
    else showEmpty();
  }

  /** @param {import('../../kernel/types').Intent} intent */
  function onIntent(intent) {
    if (intent.path) void openPath(intent.path);
    else if (intent.action === 'share' && typeof intent.data === 'string') addTab({ text: intent.data, saved: '' });
  }

  return {
    async canClose() {
      const dirty = tabs.filter(isDirty);
      const choice = dirty.length ? await askSave(dirty) : 'none';
      if (choice === 'cancel') return false;
      if (choice === 'save') for (const tab of dirty) if (!(await save(tab))) return false;
      await Promise.all(tabs.map((tab) => drafts.drop(tab.id)));
      return true;
    },
    saveState: () => ({
      tabs: tabs.map((x) => ({ id: x.id, path: x.path, untitled: x.untitled, eol: x.eol })),
      active: active?.id ?? null,
    }),
    onIntent,
    onLaunch: ({ path, newFile }) => {
      if (path) void openPath(String(path));
      else if (newFile) newTab();
    },
    unmount() {
      drafts.close();
      clearTimeout(previewTimer);
      for (const tab of tabs) {
        tab.unwatch?.();
        tab.editor.destroy();
      }
    },
  };
}
