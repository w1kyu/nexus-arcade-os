// @ts-check
// Nexus Journal: daily Markdown entries, 5-point mood tracking,
// "On this day" historical recall, VFS photos, writing prompts, and AES-GCM password encryption.
import { formatLocalDate, onNewDay } from '../../ui/dates.js';
import { button, h, icon, released, replace } from '../../ui/dom.js';
import { createDrafts } from '../../ui/drafts.js';
import { createAppFrame } from '../../ui/frame/app-frame.js';
import { openModal } from '../../ui/overlay.js';
import { renderMarkdownInto } from '../../ui/markdown.js';
import {
  byNewest,
  computeMoodStats,
  countWords,
  findOnThisDay,
  MOOD_META,
  recordMood,
  WRITING_PROMPTS,
} from './model.js';
import './styles.css';

/** @typedef {import('./model.js').JournalEntry} JournalEntry */
/** @typedef {import('./model.js').MoodLevel} MoodLevel */
/** @typedef {Pick<JournalEntry, 'date' | 'title' | 'content' | 'mood'>} EntryText */

/**
 * The open editor.
 * @typedef {object} Editor
 * @property {string} draftId
 * @property {string} id              of the entry that a save writes
 * @property {JournalEntry | null} base  the entry as it was opened; null = a new entry
 * @property {EntryText} text         what the editor shows
 * @property {boolean} dirty
 * @property {HTMLElement} el
 */

const SEAL_DELAY_MS = 800;

/**
 * Terminal command handler: `journal [today | list | mood <1-5> | onthisday]`.
 * @type {Record<string, (ctx: import('../../kernel/types').HeadlessContext, io: import('../../kernel/types').TerminalIo) => Promise<number>>}
 */
export const terminal = {
  async journal(ctx, io) {
    const entriesCol = /** @type {import('../../kernel/types').Collection<JournalEntry>} */ (
      ctx.storage.collection('entries')
    );
    const entries = await entriesCol.all();
    const today = formatLocalDate();
    const sub = io.args[0] ?? 'today';

    if (sub === 'today') {
      const todayEntries = entries.filter((e) => e.date === today).sort(byNewest);
      if (!todayEntries.length) {
        io.out(`${ctx.i18n.t('cli.noneToday', { date: today })}\n`);
        return 0;
      }
      for (const todayEntry of todayEntries) {
        const m = MOOD_META[todayEntry.mood];
        io.out(`--- ${ctx.i18n.t('appTitle')}: ${today} ${m.emoji} (${m.label[ctx.i18n.locale]}) ---\n`);
        if (todayEntry.title) io.out(`${ctx.i18n.t('cli.title', { title: todayEntry.title })}\n`);
        io.out(`\n${todayEntry.content || ctx.i18n.t('cli.encrypted')}\n`);
      }
      return 0;
    }

    if (sub === 'list') {
      io.out(`${ctx.i18n.t('cli.entries', { count: entries.length })}\n`);
      const sorted = [...entries].sort(byNewest);
      for (const e of sorted.slice(0, 15)) {
        const m = MOOD_META[e.mood] || MOOD_META[3];
        io.out(
          `• ${e.date} ${m.emoji} — ${e.title || ctx.i18n.t('untitled')} (${ctx.i18n.t('wordCount', { count: countWords(e.content) })})\n`,
        );
      }
      return 0;
    }

    if (sub === 'mood') {
      const val = parseInt(io.args[1], 10);
      if (!val || val < 1 || val > 5) {
        io.err('Usage: journal mood <1-5> (1 = awful, 5 = great)\n');
        return 1;
      }
      const lvl = /** @type {MoodLevel} */ (val);
      await recordMood(entriesCol, lvl);
      const m = MOOD_META[lvl];
      io.out(`${ctx.i18n.t('cli.mood', { emoji: m.emoji, mood: m.label[ctx.i18n.locale] })}\n`);
      return 0;
    }

    if (sub === 'onthisday') {
      const past = findOnThisDay(entries);
      if (past.length === 0) {
        io.out(`${ctx.i18n.t('cli.nonePast')}\n`);
        return 0;
      }
      io.out(`${ctx.i18n.t('cli.onThisDay', { count: past.length })}\n`);
      for (const e of past) {
        const m = MOOD_META[e.mood];
        io.out(`• [${e.date}] ${m.emoji} ${e.title || ctx.i18n.t('untitled')}\n`);
      }
      return 0;
    }

    io.err(`Unknown subcommand "${sub}". Try: journal [today | list | mood <1-5> | onthisday]\n`);
    return 1;
  },
};

/**
 * Opens the Journal and tells it what to do: an event also reaches a window that is open already.
 * @param {import('../../kernel/types').AppContext} ctx
 * @param {'new' | 'lock'} action
 */
async function launchWith(ctx, action) {
  await ctx.commands.execute('shell.launchApp', { appId: 'nexus.journal' });
  ctx.events.emit('journal:action', action);
}

/** @type {import('../../kernel/types').AppModule['commands']} */
export const commands = {
  'journal.new': (ctx) => launchWith(ctx, 'new'),
  'journal.lock': (ctx) => launchWith(ctx, 'lock'),
};

/**
 * @param {HTMLElement} root
 * @param {import('../../kernel/types').AppContext} ctx
 */
export async function mount(root, ctx) {
  const entriesCol = /** @type {import('../../kernel/types').Collection<JournalEntry>} */ (
    ctx.storage.collection('entries')
  );
  const configCol = ctx.storage.collection('config');

  /** @type {string | null} */
  let activePassword = null;
  /** @type {string | null} */
  let selectedEntryId = null;
  /** The open editor. It outlives every render, so that typed text stays. @type {Editor | null} */
  let editor = null;
  let isProtected = false;
  let searchQuery = '';
  /** Decrypted texts by their encrypted data: a decryption takes about 0.2 s. @type {Map<string, string>} */
  const texts = new Map();
  let renders = 0;
  let newAfterUnlock = false;
  const drafts = createDrafts(ctx);
  // ctx.timers.setTimeout returns the function that cancels the timer.
  let cancelSeal = /** @type {(() => void) | null} */ (null);

  const container = h('div', { class: 'nx-journal' });
  replace(root, container);

  // Created once, so that the search box and the editor keep the focus and their text.
  const toolbar = h('header', { class: 'nx-journal-toolbar' });
  const searchInput = h('input', { type: 'text', class: 'nx-input', style: { width: '100%' } });
  searchInput.addEventListener('input', () => {
    searchQuery = searchInput.value;
    render();
  });
  const list = h('div', { class: 'nx-journal-entries-list' });
  const mainPane = h('main', { class: 'nx-journal-main' });
  // App frame (phase 14.5): the sidebar becomes a sheet in narrow windows and on phones.
  const frame = createAppFrame({
    label: ctx.i18n.t('appTitle'),
    locale: () => ctx.i18n.locale,
    sidebar: h(
      'aside',
      { class: 'nx-journal-sidebar' },
      h('div', { class: 'nx-journal-sidebar-search' }, searchInput),
      list,
    ),
    content: mainPane,
    bare: true,
  });
  const body = h('div', { class: 'nx-journal-body' }, frame.root);

  /** Reads whether the journal has a password. */
  async function loadSecurity() {
    /** @type {{ id: string, hasPassword?: boolean, passwordHash?: import('../../services/crypto.js').SecretHash } | null} */
    const secConfig = (await configCol.get('security')) ?? null;
    isProtected = Boolean(secConfig?.hasPassword && secConfig?.passwordHash);
    return secConfig;
  }

  /**
   * The entry with its text decrypted; `unreadable` if the password does not fit (an entry from a backup).
   * @param {JournalEntry} raw
   * @returns {Promise<JournalEntry & { unreadable?: boolean }>}
   */
  async function decrypted(raw) {
    if (!raw.encryptedPayload) return raw;
    const { data } = raw.encryptedPayload;
    try {
      if (!activePassword) throw new Error('no password');
      const content = texts.get(data) ?? (await ctx.crypto.decryptText(raw.encryptedPayload, activePassword));
      if (activePassword) texts.set(data, content); // not locked meanwhile
      return { ...raw, content };
    } catch {
      return { ...raw, unreadable: true };
    }
  }

  /**
   * Encrypts what is still readable in the storage. Runs when the password is set and at every unlock, so
   * that a run which stopped half way is finished later. Each text is replaced in one write.
   */
  async function encryptStored() {
    const password = /** @type {string} */ (activePassword);
    /** @param {string} id */
    async function encryptEntry(id) {
      for (;;) {
        const raw = await entriesCol.get(id);
        if (!raw?.content || raw.encryptedPayload) return;
        const encryptedPayload = await ctx.crypto.encrypt(raw.content, password);
        if ((await entriesCol.get(id))?.content !== raw.content) continue; // changed meanwhile
        if (activePassword) texts.set(encryptedPayload.data, raw.content);
        let isDone = false;
        await entriesCol.update(id, (stored) => {
          isDone = stored.content === raw.content;
          return isDone ? { content: '', isEncrypted: true, encryptedPayload } : {};
        });
        if (isDone) return;
      }
    }
    /** @param {{ id: string, owner: string, entry: object }} draft */
    async function encryptDraft({ id, owner, entry }) {
      const secret = await ctx.crypto.encrypt(JSON.stringify(entry), password);
      await ctx.storage.kv.set(`draft:${id}`, { id, owner, secret });
    }
    const { left } = await drafts.list();
    const results = await Promise.allSettled([
      ...(await entriesCol.all()).map((e) => encryptEntry(e.id)),
      ...left.filter((d) => d.entry).map(encryptDraft),
      editor?.dirty && sealDraft(), // the text of the open editor
    ]);
    const failed = results.find((result) => result.status === 'rejected');
    if (!failed) return;
    ctx.log.warn('Could not encrypt everything', failed.reason);
    ctx.notify({ title: ctx.i18n.t('encryptFailed'), body: ctx.i18n.t('encryptFailedBody') });
  }

  async function render() {
    const run = ++renders;
    const secConfig = await loadSecurity();
    if (run !== renders) return; // a newer one runs, maybe for a journal that is locked now

    // If encrypted and locked, show lock screen
    if (isProtected && !activePassword) {
      // Another browser tab has set the password: the text waits here, but not readable on the disk.
      if (editor) void drafts.drop(editor.draftId);
      if (!container.querySelector('.nx-journal-lock-screen')) renderLockScreen(secConfig);
      return;
    }

    const entries = await Promise.all((await entriesCol.all()).map(decrypted));
    const waited = await released(container);
    if (run !== renders) return;
    if (waited) return render();
    entries.sort(byNewest);

    if (!selectedEntryId && entries.length > 0) {
      selectedEntryId = entries[0].id;
    }

    const selectedEntry = entries.find((e) => e.id === selectedEntryId) ?? entries[0] ?? null;

    replace(
      toolbar,
      h(
        'div',
        { class: 'nx-journal-toolbar-title' },
        icon('book', { size: 18 }),
        h('span', { text: ctx.i18n.t('journal') }),
      ),
      h(
        'div',
        { class: 'nx-journal-toolbar-actions' },
        button({
          label: ctx.i18n.t('newEntry'),
          icon: 'plus',
          variant: 'primary',
          onClick: () => void newEntry(),
        }),
        button({
          label: ctx.i18n.t('moodStats'),
          icon: 'activity',
          onClick: () => showMoodStatsModal(entries),
        }),
        isProtected
          ? button({
              label: ctx.i18n.t('lockNow'),
              icon: 'lock',
              onClick: () => void lock(),
            })
          : button({
              label: ctx.i18n.t('enableEncryption'),
              icon: 'lock',
              onClick: () => showEncryptionSetupModal(),
            }),
      ),
    );

    // Sidebar entries list
    searchInput.placeholder = ctx.i18n.t('searchPlaceholder');
    const filteredEntries = searchQuery
      ? entries.filter(
          (e) =>
            e.title?.toLowerCase().includes(searchQuery.toLowerCase()) ||
            e.content?.toLowerCase().includes(searchQuery.toLowerCase()) ||
            e.date.includes(searchQuery),
        )
      : entries;

    const entryItems = filteredEntries.map((e) => {
      const m = MOOD_META[e.mood] || MOOD_META[3];
      const isSelected = selectedEntry?.id === e.id && !editor;
      return h(
        'button',
        {
          type: 'button',
          class: `nx-journal-entry-item${isSelected ? ' is-selected' : ''}`,
          'data-entry': e.id,
          'aria-current': isSelected ? 'true' : undefined,
          onclick: async () => {
            if (!(await leaveEditor())) return;
            selectedEntryId = e.id;
            render();
          },
        },
        h('span', { class: 'nx-journal-entry-meta' }, h('span', { text: e.date }), h('span', { text: m.emoji })),
        h('span', { class: 'nx-journal-entry-title', text: e.title || ctx.i18n.t('newEntry') }),
        h('span', { class: 'nx-journal-entry-snippet', text: e.content ? e.content.slice(0, 60) : '...' }),
      );
    });
    const active = /** @type {HTMLElement | null} */ (document.activeElement);
    const focused = list.contains(active) ? active?.dataset.entry : undefined;
    replace(list, ...entryItems);
    if (focused) entryItems.find((item) => item.dataset.entry === focused)?.focus();

    // Main Pane. The empty editor of an empty journal becomes `editor` with the first change.
    if (editor || !selectedEntry) {
      const { el } = editor ?? createEditor(null);
      if (mainPane.firstChild !== el) replace(mainPane, el);
    } else {
      renderViewer(mainPane, selectedEntry, entries);
    }

    if (!container.contains(body)) replace(container, toolbar, body);
  }

  // ─── Unsaved text ──────────────────────────────────────────────────────
  /** Keeps the text of the editor for the next start, encrypted if the journal has a password. */
  function keepDraft() {
    if (!editor?.dirty) return;
    const { draftId, id, base, text } = editor;
    if (isProtected) cancelSeal ??= ctx.timers.setTimeout(() => void sealDraft(), SEAL_DELAY_MS);
    else drafts.set(draftId, () => ({ entry: { id, base, text } }));
  }

  async function sealDraft() {
    cancelSeal = null;
    const [sealing, password] = [editor, activePassword];
    if (!sealing || !password) return;
    const { draftId, id, base, text } = sealing;
    const secret = await ctx.crypto.encrypt(JSON.stringify({ id, base, text }), password);
    if (editor !== sealing) return; // saved or thrown away meanwhile
    drafts.set(draftId, () => ({ secret }));
    drafts.flush();
  }

  /** Opens the text that a closed or reloaded browser tab left behind. The next one waits for the next start. */
  async function restoreDraft() {
    for (const { id: draftId, entry, secret } of (await drafts.list()).left) {
      if (editor) return;
      if (!(await drafts.take(draftId))) continue; // another window has just opened it
      try {
        const { id, base, text } = secret
          ? JSON.parse(await ctx.crypto.decryptText(secret, /** @type {string} */ (activePassword)))
          : entry;
        const raw = await entriesCol.get(id);
        const saved = raw && (await decrypted(raw));
        const same = /** @type {const} */ (['date', 'content', 'mood']).every((key) => saved?.[key] === text[key]);
        if (saved && same && saved.title === text.title.trim()) {
          await drafts.drop(draftId); // the browser closed right after the save
          continue;
        }
        if (editor) return;
        editor = createEditor(base, { draftId, id, text, dirty: true });
        keepDraft(); // it belongs to this window now
        return;
      } catch (error) {
        ctx.log.warn('Could not restore a draft', error); // stays for the next start
      }
    }
  }

  function closeEditor() {
    const closing = editor;
    editor = null;
    cancelSeal?.();
    cancelSeal = null;
    return closing ? drafts.drop(closing.draftId) : undefined;
  }

  /** Closes the editor; asks before typed text is lost. @returns {Promise<boolean>} false to stay */
  async function leaveEditor() {
    if (editor?.dirty) {
      const choice = await openModal({
        title: ctx.i18n.t('unsavedTitle'),
        body: ctx.i18n.t('unsavedBody'),
        actions: [
          { label: ctx.i18n.t('cancel'), value: 'cancel' },
          { label: ctx.i18n.t('discard'), value: 'discard', variant: 'danger' },
          { label: ctx.i18n.t('save'), value: 'save', variant: 'primary' },
        ],
        dismissValue: 'cancel',
      });
      if (choice === 'cancel') return false;
      if (choice === 'save') return saveEditor();
    }
    await closeEditor();
    return true;
  }

  async function newEntry() {
    newAfterUnlock = isProtected && !activePassword;
    if (newAfterUnlock) return;
    if (!(await leaveEditor())) return;
    editor = createEditor(null);
    render();
  }

  /** Locks the journal, once the text of the editor is saved. */
  async function lock() {
    if (editor?.dirty && !(await saveEditor())) return;
    await closeEditor();
    activePassword = null;
    texts.clear();
    render();
  }

  /** Saves the text of the editor and closes it. @returns {Promise<boolean>} false if it is not saved */
  async function saveEditor() {
    if (!editor) return true;
    const { id, base, text, el } = editor;
    el.inert = true; // text typed now would be lost
    try {
      await loadSecurity();
      if (isProtected && !activePassword) {
        render(); // another browser tab has just set the password
        return false;
      }
      const raw = await entriesCol.get(id);
      const stored = raw && (await decrypted(raw));
      const before = /** @type {Partial<JournalEntry>} */ (base ?? {});
      // Changed here and elsewhere: keep both texts.
      const conflict =
        !!stored &&
        (stored.unreadable ||
          /** @type {const} */ (['title', 'content']).some(
            (key) => text[key] !== before[key] && stored[key] !== before[key] && stored[key] !== text[key],
          ));
      const current = (conflict ? undefined : stored) ?? base;
      /** What was not changed here stays as it is stored now. @template {keyof EntryText} K @param {K} key */
      const pick = (key) => (current && text[key] === before[key] ? current[key] : text[key]);
      const content = pick('content');
      /** @type {JournalEntry} */
      const toSave = {
        id: conflict ? crypto.randomUUID() : id,
        date: pick('date') || base?.date || formatLocalDate(),
        title: pick('title').trim(),
        content,
        mood: pick('mood'),
        tags: current?.tags ?? [],
        photos: current?.photos ?? [],
        wordCount: countWords(content),
        createdAt: current?.createdAt ?? Date.now(),
        updatedAt: Date.now(),
      };

      if (isProtected && activePassword) {
        toSave.isEncrypted = true;
        toSave.encryptedPayload = await ctx.crypto.encrypt(content, activePassword);
        toSave.content = ''; // Clear plaintext on disk
      }

      // Decryption and encryption take time: another window can have saved the entry meanwhile.
      const isSame = (/** @type {JournalEntry | undefined} */ now) => JSON.stringify(now) === JSON.stringify(raw);
      let isCurrent = isSame(await entriesCol.get(id));
      if (isCurrent && raw && !conflict)
        await entriesCol.update(id, (now) => {
          isCurrent = isSame(now);
          return isCurrent ? toSave : {};
        });
      else if (isCurrent) await entriesCol.put(toSave);
      if (!isCurrent) return await saveEditor();
      if (conflict) ctx.notify({ title: ctx.i18n.t('conflictCopy') });
      selectedEntryId = toSave.id;
      await closeEditor();
      return true;
    } catch (error) {
      ctx.log.warn('Could not save the entry', error);
      ctx.notify({ title: ctx.i18n.t('saveFailed'), body: String(/** @type {Error} */ (error).message) });
      return false;
    } finally {
      el.inert = false;
    }
  }

  /**
   * Render lock screen.
   * @param {any} secConfig
   */
  function renderLockScreen(secConfig) {
    let enteredPass = '';
    const passInput = h('input', {
      type: 'password',
      class: 'nx-input',
      placeholder: ctx.i18n.t('password'),
      style: { width: '240px' },
    });
    passInput.addEventListener('input', (e) => {
      enteredPass = /** @type {HTMLInputElement} */ (e.target).value;
    });

    const errorMsg = h('div', { style: { color: 'var(--nx-danger, #f87171)', fontSize: '13px', display: 'none' } });

    async function tryUnlock() {
      if (!enteredPass) return;
      const ok = await ctx.crypto.verifySecret(enteredPass, secConfig.passwordHash);
      if (ok) {
        activePassword = enteredPass;
        screen.inert = true;
        errorMsg.textContent = ctx.i18n.t('unlocking');
        errorMsg.style.display = 'block';
        try {
          await encryptStored();
          await restoreDraft();
          await render();
          if (newAfterUnlock) await newEntry();
        } finally {
          screen.inert = false;
        }
      } else {
        errorMsg.textContent = ctx.i18n.t('wrongPassword');
        errorMsg.style.display = 'block';
      }
    }

    passInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') void tryUnlock();
    });

    const screen = h(
      'div',
      { class: 'nx-journal-lock-screen' },
      icon('lock', { size: 48 }),
      h('h2', { text: ctx.i18n.t('lockedTitle') }),
      h('p', { style: { color: 'var(--nx-text-muted, #7d8590)', maxWidth: '400px' }, text: ctx.i18n.t('lockedDesc') }),
      h(
        'div',
        { style: { display: 'flex', gap: '8px', alignItems: 'center' } },
        passInput,
        button({
          label: ctx.i18n.t('unlock'),
          variant: 'primary',
          onClick: () => void tryUnlock(),
        }),
      ),
      errorMsg,
    );

    replace(container, screen);
  }

  /**
   * Viewer for a journal entry.
   * @param {HTMLElement} host
   * @param {JournalEntry & { unreadable?: boolean }} entry
   * @param {JournalEntry[]} allEntries
   */
  function renderViewer(host, entry, allEntries) {
    const m = MOOD_META[entry.mood] || MOOD_META[3];
    const words = countWords(entry.content);

    const onThisDayMatches = findOnThisDay(allEntries, new Date(`${entry.date}T12:00:00`));

    const header = h(
      'div',
      { class: 'nx-journal-view-header' },
      h(
        'div',
        { class: 'nx-journal-view-title' },
        h('span', { text: m.emoji }),
        h('span', { text: entry.title || entry.date }),
      ),
      h(
        'div',
        { style: { display: 'flex', gap: '8px', alignItems: 'center' } },
        // An edit would replace the text that nobody can read now.
        ...(entry.unreadable
          ? []
          : [
              h('span', {
                style: { fontSize: '12px', color: 'var(--nx-text-muted, #7d8590)' },
                text: ctx.i18n.t('wordCount', { count: words }),
              }),
              button({
                label: ctx.i18n.t('editEntry'),
                icon: 'edit',
                onClick: () => {
                  editor = createEditor(entry);
                  render();
                },
              }),
            ]),
        button({
          icon: 'trash',
          title: ctx.i18n.t('deleteEntry'),
          onClick: async () => {
            if (await ctx.dialog.confirm(ctx.i18n.t('confirmDelete'))) {
              await entriesCol.delete(entry.id);
              selectedEntryId = null;
              render();
            }
          },
        }),
      ),
    );

    const meta = h(
      'div',
      { style: { display: 'flex', gap: '16px', fontSize: '13px', color: 'var(--nx-text-secondary, #94a3b8)' } },
      h('span', { text: `📅 ${entry.date}` }),
      h('span', { text: `${ctx.i18n.t('mood')}: ${m.emoji} ${m.label[ctx.i18n.locale] ?? m.label.en}` }),
    );

    // Markdown rendered content
    const contentEl = h('div', { class: 'nx-journal-markdown' });
    if (entry.unreadable) contentEl.textContent = ctx.i18n.t('unreadable');
    else void renderMarkdownInto(contentEl, entry.content || '_No content_');

    // Photos
    const photosEl = h('div', { class: 'nx-journal-photos' });
    if (entry.photos && entry.photos.length > 0) {
      for (const p of entry.photos) {
        photosEl.appendChild(h('img', { src: p, class: 'nx-journal-photo-thumb' }));
      }
    }

    // On This Day banner
    const onThisDaySection = h('div');
    if (onThisDayMatches.length > 0) {
      const items = onThisDayMatches.map((past) => {
        const pm = MOOD_META[past.mood] || MOOD_META[3];
        return h(
          'button',
          {
            type: 'button',
            class: 'nx-journal-on-this-day-entry',
            style: { fontSize: '13px', color: 'var(--nx-accent, #ff8a3d)' },
            onclick: async () => {
              selectedEntryId = past.id;
              await render();
              list.querySelector('[aria-current]')?.focus(); // the button is gone
            },
          },
          `• ${past.date} (${pm.emoji}): ${past.title || ctx.i18n.t('untitled')}`,
        );
      });

      onThisDaySection.appendChild(
        h(
          'div',
          { class: 'nx-journal-on-this-day' },
          h(
            'div',
            { class: 'nx-journal-on-this-day-title' },
            icon('calendar', { size: 14 }),
            h('span', { text: ctx.i18n.t('onThisDay') }),
          ),
          ...items,
        ),
      );
    }

    replace(host, header, meta, onThisDaySection, contentEl, photosEl);
  }

  /**
   * Editor for new or existing entry.
   * @param {JournalEntry | null} base
   * @param {Partial<Editor>} [restored]
   * @returns {Editor}
   */
  function createEditor(base, restored) {
    const text = restored?.text ?? {
      date: base?.date ?? formatLocalDate(),
      title: base?.title ?? '',
      content: base?.content ?? '',
      mood: base?.mood ?? 3,
    };
    const el = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '14px', height: '100%' } });
    /** @type {Editor} */
    const self = {
      draftId: crypto.randomUUID(),
      id: base?.id ?? crypto.randomUUID(),
      base,
      dirty: false,
      ...restored,
      text,
      el,
    };
    function changed() {
      editor = self;
      self.dirty = true;
      keepDraft();
    }

    const dateInput = h('input', {
      type: 'date',
      class: 'nx-input',
      value: text.date,
      style: { width: '180px' },
      'aria-label': ctx.i18n.t('date'),
    });
    dateInput.addEventListener('input', (e) => {
      text.date = /** @type {HTMLInputElement} */ (e.target).value;
      changed();
    });

    const titleInput = h('input', {
      type: 'text',
      class: 'nx-input',
      value: text.title,
      placeholder: ctx.i18n.t('titlePlaceholder'),
      style: { flex: '1 1 160px' },
    });
    titleInput.addEventListener('input', (e) => {
      text.title = /** @type {HTMLInputElement} */ (e.target).value;
      changed();
    });

    const moodRow = h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } });
    function renderMoods() {
      const moodButtons = /** @type {MoodLevel[]} */ ([1, 2, 3, 4, 5]).map((lvl) => {
        const m = MOOD_META[lvl];
        return button({
          label: `${m.emoji} ${m.label[ctx.i18n.locale] ?? m.label.en}`,
          size: 'small',
          variant: text.mood === lvl ? 'primary' : 'secondary',
          onClick: () => {
            text.mood = lvl;
            changed();
            renderMoods();
          },
        });
      });
      replace(
        moodRow,
        h('span', { style: { fontSize: '12px', fontWeight: '600' } }, ctx.i18n.t('mood')),
        ...moodButtons,
      );
    }
    renderMoods();

    const prompts = WRITING_PROMPTS[ctx.i18n.locale === 'de' ? 'de' : 'en'];
    const promptSelect = h(
      'select',
      { class: 'nx-select', style: { width: '100%' }, 'aria-label': ctx.i18n.t('writingPrompts') },
      h('option', { value: '', text: ctx.i18n.t('writingPrompts') }),
      ...prompts.map((p) => h('option', { value: p, text: p })),
    );
    promptSelect.addEventListener('change', (e) => {
      const sel = /** @type {HTMLSelectElement} */ (e.target).value;
      if (sel) {
        text.content = text.content ? `${text.content}\n\n**${sel}**\n` : `**${sel}**\n`;
        textarea.value = text.content;
        changed();
        updateWordCount();
      }
    });

    const textarea = h('textarea', {
      class: 'nx-textarea',
      placeholder: ctx.i18n.t('contentPlaceholder'),
      style: { width: '100%', minHeight: '340px', fontFamily: 'monospace', fontSize: '13px' },
    });
    textarea.value = text.content;
    const wordCountSpan = h('span', { style: { fontSize: '12px', color: 'var(--nx-text-muted, #7d8590)' } });
    function updateWordCount() {
      wordCountSpan.textContent = ctx.i18n.t('wordCount', { count: countWords(textarea.value) });
    }
    textarea.addEventListener('input', (e) => {
      text.content = /** @type {HTMLTextAreaElement} */ (e.target).value;
      changed();
      updateWordCount();
    });
    updateWordCount();

    const saveBtn = button({
      label: ctx.i18n.t('save'),
      variant: 'primary',
      icon: 'check',
      onClick: async () => {
        editor = self;
        if (await saveEditor()) render();
      },
    });

    const cancelBtn = button({
      label: ctx.i18n.t('cancel'),
      variant: 'secondary',
      onClick: async () => {
        if (await leaveEditor()) render();
      },
    });

    el.append(
      h(
        'div',
        { style: { display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'center' } },
        dateInput,
        titleInput,
        saveBtn,
        cancelBtn,
      ),
      moodRow,
      h('div', {}, promptSelect),
      textarea,
      h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' } }, wordCountSpan),
    );
    return self;
  }

  /**
   * Modal to show mood statistics over the past 30 days.
   * @param {JournalEntry[]} entries
   */
  function showMoodStatsModal(entries) {
    const stats = computeMoodStats(entries);
    const content = h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '16px' } },
      h(
        'div',
        { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' } },
        h(
          'div',
          {
            style: {
              padding: '12px',
              background: 'var(--nx-bg-surface, #1a1d26)',
              borderRadius: '8px',
              textAlign: 'center',
            },
          },
          h('div', {
            style: { fontSize: '24px', fontWeight: '700', color: '#ff8a3d' },
            text: String(stats.averageMood),
          }),
          h('div', {
            style: { fontSize: '12px', color: 'var(--nx-text-muted, #7d8590)' },
            text: ctx.i18n.t('avgMood'),
          }),
        ),
        h(
          'div',
          {
            style: {
              padding: '12px',
              background: 'var(--nx-bg-surface, #1a1d26)',
              borderRadius: '8px',
              textAlign: 'center',
            },
          },
          h('div', { style: { fontSize: '24px', fontWeight: '700' }, text: String(stats.totalEntries) }),
          h('div', {
            style: { fontSize: '12px', color: 'var(--nx-text-muted, #7d8590)' },
            text: ctx.i18n.t('totalEntries'),
          }),
        ),
      ),
      h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
        h('span', { style: { fontSize: '12px', fontWeight: '600' }, text: ctx.i18n.t('moodTimeline') }),
        h(
          'div',
          { style: { display: 'grid', gridTemplateColumns: 'repeat(15, 1fr)', gap: '4px' } },
          ...stats.recentTimeline.map((item) => {
            const m = item.mood ? MOOD_META[item.mood] : null;
            return h('div', {
              style: {
                height: '18px',
                borderRadius: '3px',
                background: m ? m.color : 'var(--nx-bg-subtle, #212631)',
              },
              title: `${item.date}: ${m ? `${m.emoji} (${m.label[ctx.i18n.locale]})` : ctx.i18n.t('noEntry')}`,
            });
          }),
        ),
      ),
    );

    void openModal({
      title: ctx.i18n.t('moodStats'),
      body: content,
      actions: [{ label: ctx.i18n.t('close'), value: undefined }],
    });
  }

  /**
   * Modal to setup AES-GCM password encryption.
   */
  function showEncryptionSetupModal() {
    let p1 = '';
    let p2 = '';
    const errEl = h('div', { style: { color: 'var(--nx-danger, #f87171)', fontSize: '12px', display: 'none' } });

    const i1 = h('input', { type: 'password', class: 'nx-input', placeholder: ctx.i18n.t('setPassword') });
    i1.addEventListener('input', (e) => {
      p1 = /** @type {HTMLInputElement} */ (e.target).value;
    });

    const i2 = h('input', { type: 'password', class: 'nx-input', placeholder: ctx.i18n.t('confirmPassword') });
    i2.addEventListener('input', (e) => {
      p2 = /** @type {HTMLInputElement} */ (e.target).value;
    });

    const form = h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '10px' } },
      h('p', {
        style: { fontSize: '12px', color: '#ff8a3d', lineHeight: '1.4' },
        text: ctx.i18n.t('encryptionNotice'),
      }),
      i1,
      i2,
      errEl,
    );

    void openModal({
      title: ctx.i18n.t('enableEncryption'),
      body: form,
      actions: [
        { label: ctx.i18n.t('cancel'), value: null },
        {
          label: ctx.i18n.t('save'),
          value: null,
          variant: 'primary',
          accept: async () => {
            if (!p1 || p1 !== p2) {
              errEl.textContent = ctx.i18n.t('passwordsDoNotMatch');
              errEl.style.display = 'block';
              return false;
            }
            const dialog = /** @type {HTMLElement} */ (form.closest('.nx-modal'));
            dialog.inert = true; // no second click: each entry takes about 0.2 s
            errEl.textContent = ctx.i18n.t('encrypting');
            errEl.style.display = 'block';
            try {
              const hash = await ctx.crypto.hashSecret(p1);
              await loadSecurity();
              if (isProtected) {
                render(); // another browser tab was faster: its password counts
                return true;
              }
              activePassword = p1; // before the put, whose change event renders
              await configCol.put({ id: 'security', hasPassword: true, passwordHash: hash });
              isProtected = true;
            } catch (error) {
              activePassword = null;
              errEl.textContent = String(/** @type {Error} */ (error).message);
              dialog.inert = false;
              return false;
            }
            await encryptStored();
            render();
            return true;
          },
        },
      ],
    });
  }

  entriesCol.onChange(() => void render());
  configCol.onChange(() => void render());
  onNewDay(ctx, () => {
    // A new entry without text gets the new date.
    if (editor && !editor.dirty && !editor.base) editor = createEditor(null);
    void render();
  });
  ctx.events.on('journal:action', (action) => {
    if (action === 'new') void newEntry();
    else if (isProtected) void lock();
    else showEncryptionSetupModal(); // nothing to lock with yet
  });
  await loadSecurity();
  if (!isProtected) await restoreDraft();
  await render();

  return {
    canClose: leaveEditor,
    unmount: () => drafts.close(),
  };
}
