// @ts-check
// Nexus Bookmarks & Reading List: collections, tags, offline letter avatars,
// read/unread states, and standard Netscape Bookmarks HTML import/export.
import { button, h, icon, released, replace } from '../../ui/dom.js';
import { createAppFrame } from '../../ui/frame/app-frame.js';
import { notStored } from '../../ui/import.js';
import { openModal } from '../../ui/overlay.js';
import { createRecordForms, updateRecord } from '../../ui/record-form.js';
import { exportNetscapeBookmarksHtml, getLetterAvatar, linkFor, parseNetscapeBookmarksHtml } from './model.js';
import './styles.css';

/** @typedef {import('./model.js').BookmarkItem} BookmarkItem */

/**
 * The stored name of the first collection is always `Default`; the user sees it in their language.
 * @param {{ i18n: { t: (key: string) => string } }} ctx @param {string} [name]
 */
const collectionName = (ctx, name) => (!name || name === 'Default' ? ctx.i18n.t('defaultCollection') : name);

/**
 * Terminal command handler: `bookmarks [list | reading | add <url> <title>]`.
 * @type {Record<string, (ctx: import('../../kernel/types').HeadlessContext, io: import('../../kernel/types').TerminalIo) => Promise<number>>}
 */
export const terminal = {
  async bookmarks(ctx, io) {
    const col = /** @type {import('../../kernel/types').Collection<BookmarkItem>} */ (
      ctx.storage.collection('bookmarks')
    );
    const bookmarks = await col.all();
    const sub = io.args[0] ?? 'list';

    if (sub === 'list') {
      io.out(`${ctx.i18n.t('cli.title', { count: bookmarks.length })}\n`);
      for (const b of bookmarks) {
        io.out(`• ${b.title || b.url} — ${b.url} [${collectionName(ctx, b.collection)}]\n`);
      }
      return 0;
    }

    if (sub === 'reading') {
      const reading = bookmarks.filter((b) => b.isReadingList);
      io.out(`${ctx.i18n.t('cli.reading', { count: reading.length })}\n`);
      for (const b of reading) {
        const status = b.isRead ? ctx.i18n.t('cli.read') : ctx.i18n.t('cli.unread');
        io.out(`• ${status} ${b.title || b.url} — ${b.url}\n`);
      }
      return 0;
    }

    if (sub === 'add') {
      const url = io.args[1];
      const title = io.args.slice(2).join(' ') || url;
      if (!url) {
        io.err('Usage: bookmarks add <url> [title]\n');
        return 1;
      }
      await col.put({
        id: crypto.randomUUID(),
        url,
        title,
        collection: 'Default',
        tags: [],
        isReadingList: false,
        isRead: false,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
      io.out(`${ctx.i18n.t('cli.saved', { title, url })}\n`);
      return 0;
    }

    io.err(`Unknown subcommand "${sub}". Try: bookmarks [list | reading | add <url> <title>]\n`);
    return 1;
  },
};

/** @type {import('../../kernel/types').AppModule['commands']} */
export const commands = {
  'bookmarks.new': (ctx) =>
    ctx.commands.execute('shell.launchApp', {
      appId: 'nexus.bookmarks',
      // An intent also reaches a window that is already open.
      args: { intent: { action: 'open', type: 'application/x-nexus-bookmarks', data: { action: 'new' } } },
    }),
};

/**
 * @param {HTMLElement} root
 * @param {import('../../kernel/types').AppContext} ctx
 * @param {import('../../kernel/types').LaunchArgs} args
 */
export async function mount(root, ctx, args = {}) {
  const frame = createAppFrame({
    label: ctx.i18n.t('appTitle'),
    locale: () => ctx.i18n.locale,
    sidebar: h('div'),
    content: h('div'),
    bare: true,
  });
  const col = /** @type {import('../../kernel/types').Collection<BookmarkItem>} */ (
    ctx.storage.collection('bookmarks')
  );

  const forms = createRecordForms(ctx, { bookmark: { col, open: showBookmarkModal } });

  /** @type {'all' | 'reading' | string} */
  let activeFilter = 'all';
  let searchQuery = '';

  // Only the sidebar and the list are drawn again, so the search field keeps its focus.
  const toolbar = h(
    'header',
    { class: 'nx-bm-toolbar' },
    h(
      'div',
      { style: { display: 'flex', alignItems: 'center', gap: '8px', fontWeight: '600' } },
      icon('bookmark', { size: 18 }),
      h('span', { text: ctx.i18n.t('appTitle') }),
    ),
    h(
      'div',
      { style: { display: 'flex', flexWrap: 'wrap', gap: '8px' } },
      button({
        label: ctx.i18n.t('newBookmark'),
        icon: 'plus',
        variant: 'primary',
        onClick: () => showBookmarkModal(),
      }),
      button({
        label: ctx.i18n.t('htmlImport'),
        icon: 'download',
        onClick: () => showHtmlImportModal(),
      }),
      button({
        label: ctx.i18n.t('htmlExport'),
        icon: 'upload',
        onClick: async () => {
          const html = exportNetscapeBookmarksHtml(await col.all());
          ctx.fs.downloadBlob(new Blob([html], { type: 'text/html' }), 'bookmarks.html');
        },
      }),
    ),
  );
  const searchIn = h('input', {
    type: 'text',
    class: 'nx-input',
    placeholder: ctx.i18n.t('search'),
    style: { width: '100%' },
  });
  searchIn.addEventListener('input', () => {
    searchQuery = searchIn.value;
    void render();
  });
  const listContainer = h('div', { class: 'nx-bm-list' });
  frame.setContent(h('main', { class: 'nx-bm-main' }, searchIn, listContainer));

  const container = h('div', { class: 'nx-bookmarks' }, toolbar, h('div', { class: 'nx-bm-body' }, frame.root));
  replace(root, container);

  async function render() {
    const all = await col.all();
    if (await released(container)) return render();

    // Unique collections
    const collections = Array.from(new Set(all.map((b) => b.collection || 'Default')));
    const unreadCount = all.filter((b) => b.isReadingList && !b.isRead).length;
    // The last bookmark of the chosen collection may be gone.
    if (!['all', 'reading', ...collections].includes(activeFilter)) activeFilter = 'all';

    // Sidebar
    const navItems = [
      h(
        'div',
        {
          class: `nx-bm-nav-item${activeFilter === 'all' ? ' is-selected' : ''}`,
          onClick: () => {
            activeFilter = 'all';
            render();
          },
        },
        h('span', { text: ctx.i18n.t('allBookmarks') }),
        h('span', { style: { fontSize: '11px', opacity: '0.7' }, text: String(all.length) }),
      ),
      h(
        'div',
        {
          class: `nx-bm-nav-item${activeFilter === 'reading' ? ' is-selected' : ''}`,
          onClick: () => {
            activeFilter = 'reading';
            render();
          },
        },
        h('span', { text: ctx.i18n.t('readingList') }),
        unreadCount > 0 ? h('span', { class: 'nx-tt-badge', text: String(unreadCount) }) : h('span'),
      ),
      h('div', {
        style: {
          fontSize: '11px',
          fontWeight: '600',
          textTransform: 'uppercase',
          color: 'var(--nx-text-muted, #7d8590)',
          padding: '10px 4px 4px 4px',
        },
        text: ctx.i18n.t('collections'),
      }),
      ...collections.map((c) =>
        h(
          'div',
          {
            class: `nx-bm-nav-item${activeFilter === c ? ' is-selected' : ''}`,
            onClick: () => {
              activeFilter = c;
              render();
            },
          },
          h('span', { text: collectionName(ctx, c) }),
          h('span', {
            style: { fontSize: '11px', opacity: '0.7' },
            text: String(all.filter((b) => (b.collection || 'Default') === c).length),
          }),
        ),
      ),
    ];

    const sidebar = h('aside', { class: 'nx-bm-sidebar' }, ...navItems);

    // Main Area
    let filtered = all;
    if (activeFilter === 'reading') {
      filtered = all.filter((b) => b.isReadingList);
    } else if (activeFilter !== 'all') {
      filtered = all.filter((b) => (b.collection || 'Default') === activeFilter);
    }

    if (searchQuery) {
      filtered = filtered.filter(
        (b) =>
          b.title?.toLowerCase().includes(searchQuery.toLowerCase()) ||
          b.url?.toLowerCase().includes(searchQuery.toLowerCase()) ||
          (b.tags && b.tags.some((t) => t.toLowerCase().includes(searchQuery.toLowerCase()))),
      );
    }

    filtered.sort((a, b) => b.createdAt - a.createdAt);

    const cards = filtered.map((b) => {
      const avatar = getLetterAvatar(b.url, b.title);
      const isRead = Boolean(b.isRead);

      return h(
        'div',
        { class: `nx-bm-card${isRead ? ' is-read' : ''}` },
        h('div', { class: 'nx-bm-avatar', style: { background: avatar.color }, text: avatar.char }),
        h(
          'div',
          { class: 'nx-bm-info' },
          h('a', {
            href: linkFor(b.url),
            target: '_blank',
            rel: 'noopener',
            class: 'nx-bm-title',
            text: b.title || b.url,
          }),
          h('span', { class: 'nx-bm-url', text: b.url }),
        ),
        h(
          'div',
          { class: 'nx-bm-actions' },
          b.isReadingList
            ? button({
                label: isRead ? ctx.i18n.t('markUnread') : ctx.i18n.t('markRead'),
                size: 'small',
                variant: isRead ? 'secondary' : 'primary',
                onClick: async () => {
                  await updateRecord(ctx, col, b.id, { isRead: !isRead, updatedAt: Date.now() });
                },
              })
            : null,
          button({
            icon: 'edit',
            title: ctx.i18n.t('editBookmark'),
            size: 'small',
            onClick: () => showBookmarkModal(b),
          }),
          button({
            icon: 'trash',
            title: ctx.i18n.t('deleteBookmark'),
            size: 'small',
            onClick: async () => {
              if (await ctx.dialog.confirm(ctx.i18n.t('confirmDelete'))) {
                await col.delete(b.id);
              }
            },
          }),
        ),
      );
    });

    replace(listContainer, ...cards);
    if (cards.length === 0) {
      listContainer.appendChild(
        h(
          'div',
          { style: { padding: '40px', textAlign: 'center', color: 'var(--nx-text-muted, #7d8590)' } },
          h('p', { text: ctx.i18n.t('noBookmarksYet') }),
        ),
      );
    }

    // App frame (phase 14.5): the sidebar becomes a sheet in narrow windows and on phones.
    frame.setSidebar(sidebar);
  }

  /**
   * Modal for adding or editing a bookmark.
   * @param {BookmarkItem} [existing]
   * @param {import('../../ui/record-form.js').FormDraft} [draft]
   */
  function showBookmarkModal(existing, draft) {
    let urlVal = existing?.url ?? '';
    let titleVal = existing?.title ?? '';
    const defaultName = collectionName(ctx);
    let colVal = collectionName(ctx, existing?.collection);
    let tagsVal = existing?.tags ? existing.tags.join(', ') : '';
    let readingVal = existing?.isReadingList ?? activeFilter === 'reading';

    let autoTitle = !existing; // the title follows the address until the person types one
    const uIn = h('input', { type: 'url', class: 'nx-input', value: urlVal, placeholder: 'https://...' });
    uIn.addEventListener('input', (e) => {
      urlVal = /** @type {HTMLInputElement} */ (e.target).value;
      if (autoTitle) {
        try {
          const u = new URL(urlVal);
          titleVal = u.hostname.replace(/^www\./, '');
          tIn.value = titleVal;
        } catch {
          // Ignore invalid URL while typing
        }
      }
    });

    const tIn = h('input', {
      type: 'text',
      class: 'nx-input',
      value: titleVal,
      placeholder: ctx.i18n.t('titlePlaceholder'),
    });
    tIn.addEventListener('input', (e) => {
      titleVal = /** @type {HTMLInputElement} */ (e.target).value;
      autoTitle = !titleVal;
    });

    const cIn = h('input', {
      type: 'text',
      class: 'nx-input',
      value: colVal,
      placeholder: ctx.i18n.t('collectionPlaceholder'),
    });
    cIn.addEventListener('input', (e) => {
      colVal = /** @type {HTMLInputElement} */ (e.target).value;
    });

    const tagIn = h('input', { type: 'text', class: 'nx-input', value: tagsVal, placeholder: 'tag1, tag2' });
    tagIn.addEventListener('input', (e) => {
      tagsVal = /** @type {HTMLInputElement} */ (e.target).value;
    });

    const readCheck = h('input', { type: 'checkbox', checked: readingVal });
    readCheck.addEventListener('change', (e) => {
      readingVal = /** @type {HTMLInputElement} */ (e.target).checked;
    });

    const form = h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '10px', minWidth: '320px' } },
      h('label', { style: { fontSize: '12px' } }, ctx.i18n.t('url'), uIn),
      h('label', { style: { fontSize: '12px' } }, ctx.i18n.t('title'), tIn),
      h('label', { style: { fontSize: '12px' } }, ctx.i18n.t('collection'), cIn),
      h('label', { style: { fontSize: '12px' } }, ctx.i18n.t('tags'), tagIn),
      h(
        'label',
        { style: { display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', cursor: 'pointer' } },
        readCheck,
        ctx.i18n.t('addToReadingList'),
      ),
    );

    const read = () => {
      const name = colVal.trim();
      return {
        url: urlVal.trim(),
        title: titleVal.trim() || urlVal.trim(),
        collection: name && name !== defaultName ? name : 'Default',
        tags: tagsVal
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        isReadingList: readingVal,
        updatedAt: Date.now(),
      };
    };
    const edit = forms.track('bookmark', { form, record: existing, read, draft });
    void openModal({
      title: existing ? ctx.i18n.t('editBookmark') : ctx.i18n.t('newBookmark'),
      body: form,
      actions: [
        { label: ctx.i18n.t('cancel'), value: false },
        {
          label: ctx.i18n.t('save'),
          value: true,
          variant: 'primary',
          accept: async () => {
            if (!urlVal.trim()) return false;
            return Boolean(await edit.save({ isRead: false, createdAt: Date.now() }));
          },
        },
      ],
    }).then(edit.done);
  }

  function showHtmlImportModal() {
    let htmlText = '';
    const ta = h('textarea', {
      class: 'nx-textarea',
      placeholder: ctx.i18n.t('importPlaceholder'),
      style: { width: '100%', height: '140px', fontFamily: 'monospace', fontSize: '11px' },
    });
    ta.addEventListener('input', (e) => {
      htmlText = /** @type {HTMLTextAreaElement} */ (e.target).value;
    });

    void openModal({
      title: ctx.i18n.t('htmlImport'),
      body: h('div', { style: { minWidth: '340px' } }, ta),
      actions: [
        { label: ctx.i18n.t('cancel'), value: false },
        {
          label: ctx.i18n.t('htmlImport'),
          value: true,
          variant: 'primary',
          accept: async () => {
            if (!htmlText.trim()) return false;
            const links = parseNetscapeBookmarksHtml(htmlText);
            const imported = notStored(links, await col.all(), (b) => b.url);
            for (const b of imported) {
              await col.put(b);
            }
            const skipped = links.length - imported.length;
            const body = ctx.i18n.t('imported', { count: imported.length, skipped });
            ctx.notify({ title: ctx.i18n.t('appTitle'), body });
            return links.length > 0;
          },
        },
      ],
    });
  }

  col.onChange(() => void render());
  await render();

  /** @param {import('../../kernel/types').Intent} intent */
  function onIntent({ data }) {
    if (/** @type {{ action?: string } | undefined} */ (data)?.action === 'new') showBookmarkModal();
  }
  // Not again after a reload.
  if (args.intent && args.restoredState === undefined) onIntent(args.intent);
  else void forms.restore();

  return { onIntent, saveState: () => ({}), unmount: forms.close };
}
