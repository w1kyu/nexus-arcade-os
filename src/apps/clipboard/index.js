// @ts-check
// Nexus Clipboard Manager: history of copied text, pinned clips, and snippets with dynamic templates.
import { h, icon, released, replace } from '../../ui/dom.js';
import { changedFields, updateRecord } from '../../ui/record-form.js';
import { expandSnippet, filterEntries, formatClipPreview, formatRelativeTime } from './model.js';
import './styles.css';

const btn = (
  /** @type {{ class?: string, title?: string, onClick?: (e: any) => void }} */ { class: cls, title, onClick, ...rest },
  /** @type {any[]} */ ...children
) => h('button', { type: 'button', class: cls, title, onclick: onClick, ...rest }, ...children);

/**
 * @typedef {object} PinnedClip
 * @property {string} id
 * @property {string} text
 * @property {'text' | 'image'} [kind]
 * @property {string} [app]
 * @property {number} at
 * @property {number} pinnedAt
 */

/**
 * @typedef {object} SnippetItem
 * @property {string} id
 * @property {string} title
 * @property {string} body
 * @property {string} [shortcut]
 * @property {number} createdAt
 */

/**
 * Terminal command handler: `clipboard [list | clear | copy <id|index> | snippet <title>]`.
 * @type {Record<string, (ctx: import('../../kernel/types').HeadlessContext, io: import('../../kernel/types').TerminalIo) => Promise<number>>}
 */
export const terminal = {
  async clipboard(ctx, io) {
    const sub = io.args[0] ?? 'list';
    const snippetsCol = /** @type {import('../../kernel/types').Collection<SnippetItem>} */ (
      ctx.storage.collection('snippets')
    );

    if (sub === 'list') {
      const history = ctx.clipboard?.history?.() ?? [];
      if (!history.length) {
        io.out(`${ctx.i18n.t('terminal.empty')}\n`);
        return 0;
      }
      io.out(`${ctx.i18n.t('terminal.title', { count: history.length })}\n`);
      history.slice(0, 20).forEach((entry, i) => {
        const preview = formatClipPreview(entry.text, 60);
        io.out(`[${i + 1}] (${entry.app || ctx.i18n.t('terminal.system')}) ${preview}\n`);
      });
      return 0;
    }

    if (sub === 'clear') {
      await ctx.clipboard?.clearHistory?.();
      io.out(`${ctx.i18n.t('terminal.cleared')}\n`);
      return 0;
    }

    if (sub === 'copy') {
      const target = io.args[1];
      if (!target) {
        io.err('Usage: clipboard copy <index|id>\n');
        return 1;
      }
      const history = ctx.clipboard?.history?.() ?? [];
      const idx = parseInt(target, 10);
      const entry =
        !isNaN(idx) && idx >= 1 && idx <= history.length ? history[idx - 1] : history.find((h) => h.id === target);
      if (!entry?.text) {
        io.err(`${ctx.i18n.t('terminal.notFound')}\n`);
        return 1;
      }
      await ctx.clipboard.writeText(entry.text);
      io.out(`${ctx.i18n.t('terminal.copied')}\n`);
      return 0;
    }

    if (sub === 'snippet') {
      const title = io.args.slice(1).join(' ').trim();
      if (!title) {
        io.err('Usage: clipboard snippet <title>\n');
        return 1;
      }
      const snippets = await snippetsCol.all();
      const snip = snippets.find((s) => s.title.toLowerCase() === title.toLowerCase());
      if (!snip) {
        io.err(`${ctx.i18n.t('terminal.notFound')}\n`);
        return 1;
      }
      const history = ctx.clipboard?.history?.() ?? [];
      const current = history.length ? history[0].text : '';
      const expanded = expandSnippet(snip.body, { clipboard: current, now: new Date() });
      await ctx.clipboard.writeText(expanded);
      io.out(`${ctx.i18n.t('terminal.snippetCopied', { title: snip.title })}\n`);
      return 0;
    }

    io.err('Usage: clipboard [list | clear | copy <id|index> | snippet <title>]\n');
    return 1;
  },
};

/** @type {import('../../kernel/types').AppModule['commands']} */
export const commands = {
  'clipboard.clear': async (ctx) => {
    await ctx.clipboard.clearHistory();
  },
  'clipboard.copyLatest': async (ctx) => {
    const history = ctx.clipboard.history();
    if (history.length && history[0].text) {
      await ctx.clipboard.writeText(history[0].text);
    }
  },
};

/**
 * @param {HTMLElement} root
 * @param {import('../../kernel/types').AppContext} ctx
 * @param {import('../../kernel/types').LaunchArgs} [args]
 */
export async function mount(root, ctx, args) {
  const t = (/** @type {string} */ key, /** @type {Record<string, unknown>} */ vars) => ctx.i18n.t(key, vars);
  const pinnedCol = /** @type {import('../../kernel/types').Collection<PinnedClip>} */ (
    ctx.storage.collection('pinned')
  );
  const snippetsCol = /** @type {import('../../kernel/types').Collection<SnippetItem>} */ (
    ctx.storage.collection('snippets')
  );

  /** @type {'history' | 'pinned' | 'snippets'} */
  let activeTab = 'history';
  let searchQuery = '';
  /** @type {SnippetItem | null} */
  let editingSnippet = null;
  /** The snippet as it was when its editor opened. @type {Partial<SnippetItem>} */
  let openedSnippet = {};
  let isEditingNew = false;
  /** The snippet editor holds text that is not saved. */
  let isDirty = false;

  const container = h('div', { class: 'nx-clipboard' });
  replace(root, container);

  const ago = (/** @type {number} */ at) => (ctx.i18n.locale === 'de' ? ctx.i18n.ago(at) : formatRelativeTime(at));

  /** What was copied last (text of a clip, id of a snippet): its button says so for a moment. */
  let copied = '';
  const copyButton = (/** @type {string} */ key, /** @type {() => string} */ text) =>
    btn(
      {
        class: 'nx-btn is-xs nx-cb-btn-accent',
        onClick: async () => {
          if (!text()) return;
          await ctx.clipboard.writeText(text());
          copied = key;
          render();
          ctx.timers.setTimeout(() => {
            if (copied !== key) return;
            copied = '';
            render();
          }, 1200);
        },
      },
      icon('copy', 13),
      copied === key ? t('actions.copied') : t('actions.copy'),
    );

  let renders = 0;
  async function render() {
    const mine = ++renders;
    const pinnedItems = await pinnedCol.all();
    const snippetItems = await snippetsCol.all();
    const waited = await released(container);
    if (mine !== renders) return; // a newer render is on its way
    if (waited) return render();
    const historyItems = ctx.clipboard.history();

    const pinnedMap = new Map(pinnedItems.map((p) => [p.id, p]));

    // --- Header ---
    const header = h('div', { class: 'nx-cb-header' });

    const tabsRow = h(
      'div',
      { class: 'nx-cb-tabs' },
      btn(
        {
          class: `nx-cb-tab ${activeTab === 'history' ? 'is-active' : ''}`,
          onClick: () => {
            activeTab = 'history';
            render();
          },
        },
        icon('clipboard', 14),
        h('span', {}, `${t('tabs.history')} (${historyItems.length})`),
      ),
      btn(
        {
          class: `nx-cb-tab ${activeTab === 'pinned' ? 'is-active' : ''}`,
          onClick: () => {
            activeTab = 'pinned';
            render();
          },
        },
        icon('bookmark', 14),
        h('span', {}, `${t('tabs.pinned')} (${pinnedItems.length})`),
      ),
      btn(
        {
          class: `nx-cb-tab ${activeTab === 'snippets' ? 'is-active' : ''}`,
          onClick: () => {
            activeTab = 'snippets';
            render();
          },
        },
        icon('sparkles', 14),
        h('span', {}, `${t('tabs.snippets')} (${snippetItems.length})`),
      ),
    );

    const searchBar = h(
      'div',
      { class: 'nx-cb-search-bar' },
      h('span', { class: 'nx-cb-search-icon' }, icon('search', 14)),
      h('input', {
        type: 'search',
        class: 'nx-input is-sm',
        placeholder: t('search.placeholder'),
        value: searchQuery,
        oninput: (/** @type {InputEvent} */ e) => {
          searchQuery = /** @type {HTMLInputElement} */ (e.target).value;
          renderList();
        },
      }),
    );

    header.append(tabsRow, searchBar);

    // --- Subbar ---
    const subbar = h('div', { class: 'nx-cb-subbar' });
    const countSpan = h('span', { class: 'nx-cb-count' });
    const subbarActions = h('div', { class: 'nx-cb-subbar-actions' });

    if (activeTab === 'history' && historyItems.length > 0) {
      subbarActions.append(
        btn(
          {
            class: 'nx-btn is-xs nx-cb-btn-danger',
            onClick: async () => {
              const ok = await ctx.dialog.confirm(t('actions.clearConfirm'));
              if (ok) {
                await ctx.clipboard.clearHistory();
                render();
              }
            },
          },
          icon('trash', 13),
          t('actions.clear'),
        ),
      );
    } else if (activeTab === 'snippets') {
      subbarActions.append(
        btn(
          {
            class: 'nx-btn is-xs nx-cb-btn-accent',
            onClick: () => {
              editingSnippet = {
                id: crypto.randomUUID(),
                title: '',
                body: '',
                shortcut: '',
                createdAt: Date.now(),
              };
              isEditingNew = true;
              renderModal();
            },
          },
          icon('plus', 13),
          t('actions.newSnippet'),
        ),
      );
    }

    subbar.append(countSpan, subbarActions);

    // --- Body ---
    const listContainer = h('div', { class: 'nx-cb-body' });

    function renderList() {
      replace(listContainer);

      if (activeTab === 'history') {
        const filtered = filterEntries(historyItems, searchQuery);
        countSpan.textContent = `${filtered.length} / ${historyItems.length}`;

        if (!filtered.length) {
          listContainer.append(
            h(
              'div',
              { class: 'nx-cb-empty' },
              h('div', { class: 'nx-cb-empty-icon' }, icon('clipboard', 40)),
              h('div', { class: 'nx-cb-empty-title' }, t('empty.history')),
              h('div', { class: 'nx-cb-empty-sub' }, t('empty.historySub')),
            ),
          );
          return;
        }

        for (const item of filtered) {
          const isPinned = pinnedMap.has(item.id);
          const card = h('div', { class: `nx-cb-card ${isPinned ? 'is-pinned' : ''}` });

          const cardHeader = h(
            'div',
            { class: 'nx-cb-card-header' },
            h(
              'div',
              { class: 'nx-cb-badge-group' },
              h('span', { class: 'nx-cb-badge' }, item.app || ctx.i18n.t('terminal.system')),
              isPinned
                ? h('span', { class: 'nx-cb-badge nx-cb-badge-pinned' }, icon('bookmark', 11), t('tabs.pinned'))
                : null,
            ),
            h('span', { class: 'nx-cb-time' }, ago(item.at)),
          );

          const content = h('div', { class: 'nx-cb-card-content' }, item.text || '');

          const cardFooter = h(
            'div',
            { class: 'nx-cb-card-footer' },
            h('span', { class: 'nx-cb-char-count' }, t('chars', { count: item.text?.length ?? 0 })),
            h(
              'div',
              { class: 'nx-cb-card-actions' },
              btn(
                {
                  class: 'nx-btn is-xs is-icon',
                  title: isPinned ? t('actions.unpin') : t('actions.pin'),
                  onClick: async () => {
                    if (isPinned) {
                      await pinnedCol.delete(item.id);
                    } else if (item.text) {
                      await pinnedCol.put({
                        id: item.id,
                        text: item.text,
                        kind: item.kind,
                        app: item.app,
                        at: item.at,
                        pinnedAt: Date.now(),
                      });
                    }
                    render();
                  },
                },
                icon('bookmark', 13),
              ),
              btn(
                {
                  class: 'nx-btn is-xs is-icon nx-cb-btn-danger',
                  title: t('actions.delete'),
                  onClick: async () => {
                    await ctx.clipboard.remove(item.id);
                    render();
                  },
                },
                icon('trash', 13),
              ),
              copyButton(item.text, () => item.text),
            ),
          );

          card.append(cardHeader, content, cardFooter);
          listContainer.append(card);
        }
      } else if (activeTab === 'pinned') {
        const filtered = filterEntries(pinnedItems, searchQuery);
        countSpan.textContent = `${filtered.length} / ${pinnedItems.length}`;

        if (!filtered.length) {
          listContainer.append(
            h(
              'div',
              { class: 'nx-cb-empty' },
              h('div', { class: 'nx-cb-empty-icon' }, icon('bookmark', 40)),
              h('div', { class: 'nx-cb-empty-title' }, t('empty.pinned')),
              h('div', { class: 'nx-cb-empty-sub' }, t('empty.pinnedSub')),
            ),
          );
          return;
        }

        for (const item of filtered) {
          const card = h('div', { class: 'nx-cb-card is-pinned' });

          const cardHeader = h(
            'div',
            { class: 'nx-cb-card-header' },
            h(
              'div',
              { class: 'nx-cb-badge-group' },
              h('span', { class: 'nx-cb-badge' }, item.app || ctx.i18n.t('terminal.system')),
              h('span', { class: 'nx-cb-badge nx-cb-badge-pinned' }, icon('bookmark', 11), t('tabs.pinned')),
            ),
            h('span', { class: 'nx-cb-time' }, ago(item.pinnedAt || item.at)),
          );

          const content = h('div', { class: 'nx-cb-card-content' }, item.text || '');

          const cardFooter = h(
            'div',
            { class: 'nx-cb-card-footer' },
            h('span', { class: 'nx-cb-char-count' }, t('chars', { count: item.text?.length ?? 0 })),
            h(
              'div',
              { class: 'nx-cb-card-actions' },
              btn(
                {
                  class: 'nx-btn is-xs is-icon',
                  title: t('actions.unpin'),
                  onClick: async () => {
                    // The history drops old entries: then the pin is the only copy.
                    const kept = ctx.clipboard.history().some((entry) => entry.text === item.text);
                    if (!kept && !(await ctx.dialog.confirm(t('actions.unpinConfirm')))) return;
                    await pinnedCol.delete(item.id);
                    render();
                  },
                },
                icon('bookmark', 13),
              ),
              copyButton(item.text, () => item.text),
            ),
          );

          card.append(cardHeader, content, cardFooter);
          listContainer.append(card);
        }
      } else if (activeTab === 'snippets') {
        const filtered = filterEntries(snippetItems, searchQuery);
        countSpan.textContent = `${filtered.length} / ${snippetItems.length}`;

        if (!filtered.length) {
          listContainer.append(
            h(
              'div',
              { class: 'nx-cb-empty' },
              h('div', { class: 'nx-cb-empty-icon' }, icon('sparkles', 40)),
              h('div', { class: 'nx-cb-empty-title' }, t('empty.snippets')),
              h('div', { class: 'nx-cb-empty-sub' }, t('empty.snippetsSub')),
            ),
          );
          return;
        }

        const currentClipText = historyItems.length ? historyItems[0].text : '';

        for (const item of filtered) {
          const card = h('div', { class: 'nx-cb-card' });

          const cardHeader = h(
            'div',
            { class: 'nx-cb-card-header' },
            h(
              'div',
              { class: 'nx-cb-badge-group' },
              h('strong', {}, item.title),
              item.shortcut ? h('span', { class: 'nx-cb-badge' }, item.shortcut) : null,
            ),
            h('span', { class: 'nx-cb-time' }, ago(item.createdAt)),
          );

          const expandedPreview = expandSnippet(item.body, { clipboard: currentClipText, now: new Date() });
          const content = h('div', { class: 'nx-cb-card-content' }, expandedPreview);

          const cardFooter = h(
            'div',
            { class: 'nx-cb-card-footer' },
            h('span', { class: 'nx-cb-char-count' }, t('chars', { count: item.body?.length ?? 0 })),
            h(
              'div',
              { class: 'nx-cb-card-actions' },
              btn(
                {
                  class: 'nx-btn is-xs is-icon',
                  title: t('actions.editSnippet'),
                  onClick: () => {
                    editingSnippet = { ...item };
                    openedSnippet = { shortcut: '', ...item };
                    isEditingNew = false;
                    renderModal();
                  },
                },
                icon('edit', 13),
              ),
              btn(
                {
                  class: 'nx-btn is-xs is-icon nx-cb-btn-danger',
                  title: t('actions.delete'),
                  onClick: async () => {
                    if (!(await ctx.dialog.confirm(t('snippet.confirmDelete', { title: item.title })))) return;
                    await snippetsCol.delete(item.id);
                    render();
                  },
                },
                icon('trash', 13),
              ),
              copyButton(item.id, () =>
                expandSnippet(item.body, { clipboard: ctx.clipboard.history()[0]?.text ?? '', now: new Date() }),
              ),
            ),
          );

          card.append(cardHeader, content, cardFooter);
          listContainer.append(card);
        }
      }
    }

    renderList();
    replace(container, header, subbar, listContainer);
  }

  function renderModal() {
    if (!editingSnippet) return;
    const existing = root.querySelector('.nx-cb-modal');
    if (existing) existing.remove();

    const titleInput = /** @type {HTMLInputElement} */ (
      h('input', {
        type: 'text',
        class: 'nx-input is-sm',
        value: editingSnippet.title,
        placeholder: t('snippet.titlePlaceholder'),
      })
    );

    const shortcutInput = /** @type {HTMLInputElement} */ (
      h('input', {
        type: 'text',
        class: 'nx-input is-sm',
        value: editingSnippet.shortcut || '',
        placeholder: t('snippet.shortcutPlaceholder'),
      })
    );

    const bodyTextarea = /** @type {HTMLTextAreaElement} */ (
      h('textarea', {
        class: 'nx-input is-sm nx-textarea',
        placeholder: t('snippet.bodyPlaceholder'),
      })
    );
    bodyTextarea.value = editingSnippet.body;

    const close = () => {
      editingSnippet = null;
      isDirty = false;
      modal.remove();
      ctx.window?.stateChanged();
    };

    const modal = h(
      'div',
      {
        class: 'nx-cb-modal',
        oninput: () => {
          Object.assign(/** @type {SnippetItem} */ (editingSnippet), {
            title: titleInput.value,
            shortcut: shortcutInput.value,
            body: bodyTextarea.value,
          });
          isDirty = true;
          ctx.window?.stateChanged(); // the session keeps the text for the next start
        },
      },
      h(
        'div',
        { class: 'nx-cb-modal-box' },
        h(
          'div',
          { class: 'nx-cb-modal-header' },
          h('span', {}, isEditingNew ? t('actions.newSnippet') : t('actions.editSnippet')),
          btn(
            {
              class: 'nx-btn is-xs is-icon',
              onClick: close,
            },
            icon('x', 14),
          ),
        ),
        h(
          'div',
          { class: 'nx-cb-modal-body' },
          h('div', { class: 'nx-cb-form-group' }, h('label', { class: 'nx-cb-label' }, t('snippet.title')), titleInput),
          h(
            'div',
            { class: 'nx-cb-form-group' },
            h('label', { class: 'nx-cb-label' }, t('snippet.shortcut')),
            shortcutInput,
          ),
          h(
            'div',
            { class: 'nx-cb-form-group' },
            h('label', { class: 'nx-cb-label' }, t('snippet.body')),
            bodyTextarea,
            h('span', { class: 'nx-cb-help-vars' }, t('snippet.helpVars')),
          ),
        ),
        h(
          'div',
          { class: 'nx-cb-modal-footer' },
          btn(
            {
              class: 'nx-btn is-xs',
              onClick: close,
            },
            t('actions.cancel'),
          ),
          btn(
            {
              class: 'nx-btn is-xs nx-cb-btn-accent',
              onClick: async () => {
                const title = titleInput.value.trim() || t('snippet.untitled');
                const body = bodyTextarea.value;
                const shortcut = shortcutInput.value.trim();
                if (!editingSnippet) return;
                const { id, createdAt } = editingSnippet;
                const fields = { title, body, shortcut };
                const saved = isEditingNew
                  ? await snippetsCol.put({ id, ...fields, createdAt })
                  : await updateRecord(ctx, snippetsCol, id, changedFields(openedSnippet, fields));
                if (!saved) return; // deleted in another window; the text stays here
                close();
                render();
              },
            },
            t('actions.save'),
          ),
        ),
      ),
    );

    root.append(modal); // outside the container: a copy anywhere renders that again
    titleInput.focus();
  }

  // Subscribe to real-time clipboard updates
  ctx.clipboard.onChange(() => {
    render();
  });
  // Made in another window
  pinnedCol.onChange(() => void render());
  snippetsCol.onChange(() => void render());

  await render();

  const restored =
    /** @type {{ snippet: SnippetItem, opened?: Partial<SnippetItem>, isNew: boolean } | null | undefined} */ (
      args?.restoredState
    );
  if (restored) {
    editingSnippet = restored.snippet;
    openedSnippet = restored.opened ?? {};
    isEditingNew = restored.isNew;
    isDirty = true;
    renderModal();
  }

  return {
    canClose: async () => !isDirty || ctx.dialog.confirm(t('snippet.confirmUnsaved')),
    saveState: () => (isDirty ? { snippet: editingSnippet, opened: openedSnippet, isNew: isEditingNew } : null),
  };
}
