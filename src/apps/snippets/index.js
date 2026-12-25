// @ts-check
import { h, icon, released } from '../../ui/dom.js';
import { createAppFrame } from '../../ui/frame/app-frame.js';
import { changedFields, updateRecord } from '../../ui/record-form.js';
import './styles.css';

/**
 * @typedef {object} SnippetItem
 * @property {string} id
 * @property {string} title
 * @property {string} language
 * @property {string} code
 * @property {string[]} tags
 * @property {string} [description]
 * @property {boolean} [favorite]
 * @property {number} updated
 */

/** @type {import('../../kernel/types').AppModule['mount']} */
export async function mount(container, ctx, args = {}) {
  const t = (/** @type {string} */ k, /** @type {Record<string, unknown>} */ v = {}) => ctx.i18n.t(k, v);
  const store = /** @type {import('../../kernel/types').Collection<SnippetItem>} */ (
    ctx.storage.collection('snippets')
  );

  const defaultSnippets = /** @type {SnippetItem[]} */ ([
    {
      id: '1',
      title: 'Fetch with Timeout',
      language: 'javascript',
      tags: ['fetch', 'network', 'async'],
      description: 'Fetch API wrapper with AbortController timeout',
      code: `async function fetchWithTimeout(url, options = {}, timeoutMs = 5000) {\n  const controller = new AbortController();\n  const id = setTimeout(() => controller.abort(), timeoutMs);\n  try {\n    const res = await fetch(url, { ...options, signal: controller.signal });\n    clearTimeout(id);\n    return res;\n  } catch (err) {\n    clearTimeout(id);\n    throw err;\n  }\n}`,
      favorite: true,
      updated: Date.now(),
    },
    {
      id: '2',
      title: 'Debounce Helper',
      language: 'javascript',
      tags: ['utils', 'perf'],
      description: 'Standard debounce implementation',
      code: `function debounce(fn, wait = 300) {\n  let timer;\n  return function (...args) {\n    clearTimeout(timer);\n    timer = setTimeout(() => fn.apply(this, args), wait);\n  };\n}`,
      favorite: false,
      updated: Date.now(),
    },
    {
      id: '3',
      title: 'CSS Glassmorphism Card',
      language: 'css',
      tags: ['css', 'ui', 'glass'],
      description: 'Frosted glass container with border shine',
      code: `.glass-card {\n  background: rgba(255, 255, 255, 0.08);\n  backdrop-filter: blur(16px);\n  -webkit-backdrop-filter: blur(16px);\n  border: 1px solid rgba(255, 255, 255, 0.15);\n  border-radius: 12px;\n  box-shadow: 0 8px 32px 0 rgba(0, 0, 0, 0.37);\n}`,
      favorite: true,
      updated: Date.now(),
    },
  ]);

  /** @type {SnippetItem[]} */
  let snippets = [];
  async function load() {
    snippets = (await store.all()).sort((a, b) => b.updated - a.updated);
  }
  await load();
  // The samples come once, not again after the last snippet is deleted.
  if (!(await ctx.storage.kv.get('samplesAdded', false))) {
    await ctx.storage.kv.set('samplesAdded', true);
    if (!snippets.length) for (const s of defaultSnippets) await store.put(s);
    await load();
  }

  /**
   * The snippet that was open before a reload, with its unsaved text and the text it had without that.
   * @type {{ id?: string, typed?: string[], clean?: string }}
   */
  const restored = args.restoredState ?? {};
  /** @type {SnippetItem | null} */
  let activeSnippet = snippets.find((s) => s.id === restored.id) ?? null;
  // Unsaved text of a snippet that is gone becomes a new one: it must not replace another snippet.
  if (!restored.typed) activeSnippet ??= snippets[0] ?? null;

  const root = h('div', { class: 'nx-snippets-app' });

  // Sidebar
  const sidebar = h('aside', { class: 'nx-snippets-sidebar' });
  const searchBox = h('div', { class: 'nx-snippets-search' });
  const searchInput = h('input', { type: 'text', placeholder: t('sidebar.search'), spellcheck: 'false' });
  searchBox.append(searchInput);

  const sidebarHeader = h(
    'div',
    {
      style:
        'display: flex; align-items: center; justify-content: space-between; padding: 8px 10px; border-bottom: 1px solid var(--border);',
    },
    h('span', { style: 'font-size: 12px; font-weight: 600;' }, t('sidebar.all')),
    h('button', { class: 'nx-btn is-sm is-ghost', title: t('sidebar.newSnippet') }, icon('file-plus', { size: 14 })),
  );

  const listEl = h('ul', { class: 'nx-snippets-list' });
  sidebar.append(searchBox, sidebarHeader, listEl);

  // Main detail
  const mainEl = h('main', { class: 'nx-snippets-main' });
  // App frame (phase 14.5): the snippet list becomes a sheet in narrow windows and on phones.
  const frame = createAppFrame({
    label: t('app.name'),
    locale: () => ctx.i18n.locale,
    sidebar: sidebar,
    content: mainEl,
    bare: true,
  });
  root.append(frame.root);
  container.append(root);

  // Main Toolbar
  const toolbar = h('div', { class: 'nx-snippets-toolbar' });
  const copyBtn = h('button', { class: 'nx-btn is-sm is-primary' }, icon('copy', { size: 14 }), t('editor.copy'));
  const saveBtn = h('button', { class: 'nx-btn is-sm is-ghost' }, icon('check', { size: 14 }), t('editor.save'));
  const delBtn = h(
    'button',
    { class: 'nx-btn is-sm is-ghost', style: 'color: var(--danger);' },
    icon('trash', { size: 14 }),
    t('editor.delete'),
  );
  const exportBtn = h(
    'button',
    { class: 'nx-btn is-sm is-ghost' },
    icon('download', { size: 14 }),
    t('editor.exportJson'),
  );
  const importBtn = h(
    'button',
    { class: 'nx-btn is-sm is-ghost' },
    icon('upload', { size: 14 }),
    t('editor.importJson'),
  );

  const leftToolbar = h(
    'div',
    { style: 'display: flex; flex-wrap: wrap; gap: 6px; align-items: center;' },
    copyBtn,
    saveBtn,
    delBtn,
  );
  const rightToolbar = h(
    'div',
    { style: 'display: flex; flex-wrap: wrap; gap: 6px; align-items: center;' },
    exportBtn,
    importBtn,
  );
  toolbar.append(leftToolbar, rightToolbar);

  // Meta bar
  const metaBar = h('div', { class: 'nx-snippets-meta-bar' });
  const titleInput = h('input', {
    type: 'text',
    class: 'nx-input is-inline',
    placeholder: t('editor.titlePlaceholder'),
    spellcheck: 'false',
  });

  const langSelect = h(
    'select',
    { class: 'nx-select', 'aria-label': t('editor.language') },
    h('option', { value: 'javascript' }, 'JavaScript'),
    h('option', { value: 'typescript' }, 'TypeScript'),
    h('option', { value: 'html' }, 'HTML'),
    h('option', { value: 'css' }, 'CSS'),
    h('option', { value: 'json' }, 'JSON'),
    h('option', { value: 'sql' }, 'SQL'),
    h('option', { value: 'shell' }, 'Shell / Bash'),
    h('option', { value: 'python' }, 'Python'),
  );

  const tagsInput = h('input', {
    type: 'text',
    placeholder: t('editor.tagsPlaceholder'),
    style:
      'background: var(--surface-2); border: 1px solid var(--border); border-radius: 4px; padding: 4px 8px; font-size: 12px; color: var(--text-1); width: 180px;',
  });

  metaBar.append(titleInput, langSelect, tagsInput);

  // Code area
  const codeArea = h('div', { class: 'nx-snippets-code-area' });
  const codeTextarea = h('textarea', {
    class: 'nx-snippets-code',
    placeholder: t('editor.codePlaceholder'),
    spellcheck: 'false',
  });
  codeArea.append(codeTextarea);

  mainEl.append(toolbar, metaBar, codeArea);

  function renderList() {
    listEl.replaceChildren();
    const q = searchInput.value.toLowerCase().trim();
    const filtered = snippets.filter((s) => {
      return (
        s.title.toLowerCase().includes(q) ||
        s.code.toLowerCase().includes(q) ||
        s.tags.some((tag) => tag.toLowerCase().includes(q))
      );
    });

    for (const item of filtered) {
      const li = h(
        'li',
        { class: `nx-snippet-item${activeSnippet?.id === item.id ? ' active' : ''}` },
        h(
          'div',
          { class: 'nx-snippet-header' },
          h('span', { class: 'nx-snippet-title' }, item.title),
          h('span', { class: 'nx-snippet-lang-tag' }, item.language),
        ),
        h(
          'div',
          { class: 'nx-snippet-tags' },
          ...item.tags.map((tag) => h('span', { class: 'nx-snippet-tag' }, `#${tag}`)),
        ),
      );
      li.addEventListener('click', async () => {
        if (!(await mayDiscard())) return;
        activeSnippet = item;
        loadActiveSnippet();
        renderList();
      });
      listEl.append(li);
    }
  }

  const fields = [titleInput, langSelect, tagsInput, codeTextarea];
  const typed = () => JSON.stringify(fields.map((field) => field.value));
  /** The editor as it was loaded or saved. */
  let clean = typed();
  /** The fields of the snippet for the values of the editor. @param {string} values */
  const snippetFields = (values) => {
    const [title, language, tags, code] = JSON.parse(values);
    const tagList = tags.split(',').map((/** @type {string} */ s) => s.trim());
    return { title: title.trim() || t('sidebar.newSnippet'), language, tags: tagList.filter(Boolean), code };
  };
  /** Asks before unsaved changes are lost. */
  const mayDiscard = async () => typed() === clean || ctx.dialog.confirm(t('messages.confirmUnsaved'));

  function loadActiveSnippet() {
    titleInput.value = activeSnippet?.title ?? '';
    langSelect.value = activeSnippet?.language ?? 'javascript';
    tagsInput.value = activeSnippet?.tags.join(', ') ?? '';
    codeTextarea.value = activeSnippet?.code ?? '';
    clean = typed();
    ctx.window?.stateChanged();
  }

  /** @returns {SnippetItem} */
  const emptySnippet = () => ({
    id: crypto.randomUUID(),
    title: t('sidebar.newSnippet'),
    language: 'javascript',
    tags: [],
    code: '',
    updated: Date.now(),
  });

  async function saveCurrent() {
    const saving = typed();
    const fields = snippetFields(saving);
    const saved = activeSnippet
      ? await updateRecord(ctx, store, activeSnippet.id, {
          ...changedFields(snippetFields(clean), fields),
          updated: Date.now(),
        })
      : await store.put({ ...emptySnippet(), ...fields });
    if (!saved) return;
    activeSnippet = saved;
    clean = saving;
    // Show what another window changed meanwhile.
    if (typed() === saving && Object.keys(changedFields(saved, fields)).length) loadActiveSnippet();
    ctx.window?.stateChanged();
    ctx.notify({ title: t('messages.saved'), level: 'success' });
  }

  saveBtn.addEventListener('click', saveCurrent);

  copyBtn.addEventListener('click', async () => {
    if (codeTextarea.value) {
      await navigator.clipboard.writeText(codeTextarea.value);
      ctx.notify({ title: t('editor.copied'), level: 'info' });
    }
  });

  delBtn.addEventListener('click', async () => {
    if (!activeSnippet || !(await ctx.dialog.confirm(t('messages.confirmDelete')))) return;
    const { id } = activeSnippet;
    await store.delete(id);
    await load();
    activeSnippet = snippets[0] ?? null;
    loadActiveSnippet();
    renderList();
    ctx.notify({ title: t('messages.deleted'), level: 'info' });
  });

  async function addNew() {
    if (!(await mayDiscard())) return;
    activeSnippet = emptySnippet();
    loadActiveSnippet();
    await store.put(activeSnippet);
    titleInput.focus();
  }
  sidebarHeader.querySelector('button')?.addEventListener('click', addNew);

  searchInput.addEventListener('input', renderList);
  for (const field of fields) field.addEventListener('input', () => ctx.window?.stateChanged());

  exportBtn.addEventListener('click', () => {
    const json = JSON.stringify(snippets, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `snippets-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });

  importBtn.addEventListener('click', async () => {
    if (!(await mayDiscard())) return;
    const path = await ctx.dialog.openFile({ accept: ['.json'] });
    if (typeof path !== 'string') return;
    let imported;
    try {
      imported = JSON.parse(await ctx.fs.readText(path));
    } catch {
      // Not JSON: the message below says so.
    }
    const items = (Array.isArray(imported) ? imported : []).filter((item) => item?.title && item.code);
    if (!items.length) {
      ctx.notify({ title: t('messages.importFailed'), level: 'error' });
      return;
    }
    for (const item of items) {
      const { title, code, language, tags, updated } = item;
      activeSnippet = {
        ...item,
        id: crypto.randomUUID(),
        title: String(title),
        code: String(code),
        language: typeof language === 'string' ? language : 'javascript',
        tags: Array.isArray(tags) ? tags.map(String) : [],
        updated: Number(updated) || Date.now(),
      };
      await store.put(activeSnippet);
    }
    loadActiveSnippet();
    renderList();
    ctx.notify({ title: t('messages.imported', { count: items.length }), level: 'success' });
  });

  // Also changes from another window: the list follows, and the editor when it has no unsaved text.
  store.onChange(async () => {
    await load();
    const stored = snippets.find((s) => s.id === activeSnippet?.id);
    if (stored && typed() === clean && JSON.stringify(stored) !== JSON.stringify(activeSnippet)) {
      activeSnippet = stored;
      loadActiveSnippet();
    }
    await released(listEl);
    renderList();
  });

  // Initial render
  loadActiveSnippet();
  restored.typed?.forEach((value, i) => (fields[i].value = value));
  if (activeSnippet && restored.typed && restored.clean) clean = restored.clean;
  renderList();
  if (args.action === 'new' && args.restoredState === undefined) await addNew(); // not again after a reload

  const saveState = () => ({
    id: activeSnippet?.id,
    ...(typed() !== clean && { typed: fields.map((field) => field.value), clean }),
  });
  return { canClose: mayDiscard, unmount: () => root.remove(), saveState };
}

export const commands = {
  'snippets.open': (ctx, args) => ctx.commands?.execute?.('shell.launchApp', { appId: 'nexus.snippets', args }),
  'snippets.new': (ctx) =>
    ctx.commands.execute('shell.launchApp', { appId: 'nexus.snippets', args: { action: 'new' } }),
};

export const terminal = {
  snippet: async (ctx, io) => {
    const args = io.args || [];
    if (args.length === 0) {
      await ctx.commands?.execute?.('shell.launchApp', { appId: 'nexus.snippets' });
      return 0;
    }
    const query = args.join(' ').toLowerCase();
    const all = await ctx.storage.collection('snippets').all();
    const match = all.find(
      (s) => s.title?.toLowerCase().includes(query) || s.tags?.some((t) => t.toLowerCase().includes(query)),
    );
    if (match) {
      io.out(`// ${match.title} (${match.language})\n${match.code}\n`);
      return 0;
    }
    io.err(`snippet: ${ctx.i18n.t('messages.noMatch', { query })}\n`);
    return 1;
  },
};
