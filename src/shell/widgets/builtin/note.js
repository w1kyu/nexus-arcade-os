// @ts-check
// Quick note widget: a text area backed by a real file in the VFS (default
// Documents/Quick note.md), so the note also opens in the editor and file explorer.
import { readUtf8 } from '../../../ui/document.js';
import { h } from '../../../ui/dom.js';

// Short, because the page may be reloaded: a write on `pagehide` comes too late in Chromium.
const SAVE_DELAY_MS = 100;

/**
 * @param {HTMLElement} container
 * @param {import('../../../kernel/types').WidgetContext} ctx
 * @param {import('../../shell.js').ShellContext} shell
 */
export function mount(container, ctx, shell) {
  const { t } = shell;
  const area = h('textarea', { class: 'nx-wnote', 'aria-label': t('widgets.note.label'), spellcheck: 'true' });
  area.readOnly = true; // until the file is read
  container.append(area);
  const path = () => String(ctx.widget.config.get('path') || `${ctx.fs.home}/Documents/Quick note.md`);
  /** The file that the text area shows. */
  let file = '';
  /** Its text when this widget last read or wrote it. */
  let base = '';
  const isDirty = () => area.value !== base;
  let saveFailed = false;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  /** One read or write at a time. */
  let queue = Promise.resolve();
  const enqueue = (/** @type {() => Promise<void>} */ job) =>
    (queue = queue.then(job).catch((error) => ctx.log.error('Quick note failed', error)));

  /** @returns {Promise<Blob | null>} null: there is no file */
  const readBlob = async () =>
    (await ctx.fs.exists(file)) ? /** @type {Promise<Blob>} */ (ctx.fs.readFile(file, { as: 'blob' })) : null;
  /** The text as a text area keeps it; null if it is not UTF-8. @param {Blob | null} blob */
  const textOf = async (blob) => (blob ? ((await readUtf8(blob))?.replace(/\r\n?/g, '\n') ?? null) : '');

  async function load() {
    if (path() === file) return;
    if (file) await save();
    if (isDirty()) return; // not saved: the text stays here
    area.readOnly = true;
    file = path();
    await refresh();
  }

  /** Shows what the file has now, unless there is unsaved text. */
  async function refresh() {
    const text = await readBlob().then(textOf, () => null); // e.g. a folder
    if (isDirty()) return;
    // The next save would damage a file that is no text.
    area.readOnly = text === null;
    area.placeholder = t(text === null ? 'widgets.note.unreadable' : 'widgets.note.placeholder');
    base = text ?? '';
    if (isDirty()) area.value = base;
  }

  async function save() {
    if (!isDirty()) return;
    const text = area.value;
    try {
      const other = await readBlob();
      const otherText = await textOf(other);
      if (other?.size && otherText !== base && otherText !== text) {
        const copy = await ctx.fs.writeFile(file, other, { unique: true });
        ctx.notify({ title: t('widgets.note.label'), body: t('widgets.note.conflictCopy', { name: copy.name }) });
      }
      await ctx.fs.writeFile(file, text, { createParents: true });
      base = text;
      saveFailed = false;
    } catch (error) {
      // The next input, blur or unmount tries again.
      ctx.log.warn('Could not save the quick note', error);
      if (!saveFailed) ctx.notify({ title: t('widgets.note.label'), body: t('widgets.note.saveFailed') });
      saveFailed = true;
    }
  }

  function saveNow() {
    clearTimeout(timer);
    timer = undefined;
    if (isDirty()) void enqueue(save);
  }

  area.addEventListener('input', () => (timer ??= setTimeout(saveNow, SAVE_DELAY_MS)), { signal: ctx.signal });
  area.addEventListener('blur', saveNow, { signal: ctx.signal });
  ctx.fs.watch(
    '/',
    (change) => {
      const holds = (/** @type {string | undefined} */ p) => p && (file === p || file.startsWith(`${p}/`));
      if (change.type === 'moved' && holds(change.oldPath)) {
        file = change.path + file.slice(/** @type {string} */ (change.oldPath).length);
        ctx.widget.config.set('path', file);
      } else if (holds(change.path) || holds(change.oldPath)) void enqueue(refresh);
    },
    { recursive: true },
  );
  ctx.widget.config.onChange((key) => key === 'path' && void enqueue(load));
  void enqueue(load);
  return { unmount: saveNow };
}
