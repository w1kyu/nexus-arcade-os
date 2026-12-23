// @ts-check
import { loadStateFromVfs, saveStateToVfs, texts } from './engine.js';

/**
 * The files and the unsaved work of a lab window. The result of a save, load or export is shown.
 * @param {import('../../kernel/types').AppContext} ctx
 * @param {object} options
 * @param {() => string} options.suggestedName  file name in the save dialog
 * @param {() => any} options.get  the work as plain data
 * @param {(work: any) => boolean | void} options.set  shows the work, or returns false for data of another kind
 * @param {boolean} [options.disposable]  the work is quick to make again: never ask before it is replaced
 */
export function createLabDocument(ctx, { suggestedName, get, set, disposable = false }) {
  const s = () => texts(ctx.i18n.locale);
  const read = () => JSON.stringify(get());
  let saved = read();
  /** The save that still runs. @type {Promise<void>} */
  let saving = Promise.resolve();
  const isDirty = () => !disposable && read() !== saved;

  const doc = {
    isDirty,
    /** The work was changed: keep it for a reload. */
    changed: () => ctx.window?.stateChanged(),
    /** The work is in a file or is an example: no question before it is replaced. */
    markSaved() {
      saved = read();
      doc.changed();
    },
    mayDiscard: async () => !isDirty() || Boolean(await ctx.dialog.confirm(s().unsaved)),
    /** Runs a save, load or export and shows the path or the error. @param {() => Promise<string | null | void>} action */
    async run(action) {
      try {
        const path = await action();
        if (typeof path === 'string') ctx.notify({ title: s().saved.replace('{path}', () => path) });
      } catch (err) {
        ctx.notify({ title: s().failed, body: err instanceof Error ? err.message : String(err) });
      }
    },
    save: () =>
      (saving = doc.run(async () => {
        const path = await ctx.dialog.saveFile({ suggestedName: suggestedName() });
        if (typeof path !== 'string') return;
        const written = read();
        await saveStateToVfs(ctx.fs, path, JSON.parse(written));
        saved = written;
        doc.changed();
        return path;
      })),
    load: () =>
      doc.run(async () => {
        await saving;
        if (!(await doc.mayDiscard())) return;
        const path = await ctx.dialog.openFile({ accept: ['.csstate'] });
        if (typeof path !== 'string') return;
        if (set(await loadStateFromVfs(ctx.fs, path)) === false) throw new Error(s().invalid);
        doc.markSaved();
      }),
    /** For AppInstance.saveState, and back again. */
    saveState: () => ({ work: get(), dirty: isDirty() }),
    /** @param {any} state */
    restore(state) {
      if (!state?.work) return;
      set(state.work);
      if (!state.dirty) saved = read();
    },
  };
  return doc;
}
