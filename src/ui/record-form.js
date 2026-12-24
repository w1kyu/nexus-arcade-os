// @ts-check
// Forms for a stored record. Another window can change or delete the record while its form is open, and a reload
// can come at any time. So Save writes only what the user changed onto the record as it is now, and typed text is
// kept as a draft (drafts.js; readable, so not for secrets).
import { createDrafts } from './drafts.js';

/**
 * The fields of `after` that differ from `before`.
 * @template {object} T
 * @param {Record<string, any>} before
 * @param {T} after
 * @returns {Partial<T>}
 */
export function changedFields(before, after) {
  return /** @type {Partial<T>} */ (
    Object.fromEntries(Object.entries(after).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(before[k])))
  );
}

/**
 * Writes `patch` onto the stored record as it is now. A record that is gone stays gone: the user reads
 * `recordGone` from the messages of the app, and the result is undefined.
 * @template {{ id: string }} T
 * @param {import('../kernel/types').HeadlessContext} ctx
 * @param {import('../kernel/types').Collection<T>} col
 * @param {string} id
 * @param {Partial<T> | ((current: T) => Partial<T>)} patch
 * @returns {Promise<T | undefined>}
 */
export async function updateRecord(ctx, col, id, patch) {
  try {
    return await col.update(id, patch);
  } catch (error) {
    if (await col.get(id)) throw error;
    const { i18n } = ctx; // the messages of the app, not the system ones that check-i18n.js knows for this folder
    await ctx.dialog.alert(i18n.t('recordGone'));
  }
}

/**
 * @typedef {{ id: string, kind: string, record?: any, values: (string | boolean)[] }} FormDraft
 * @typedef {object} FormKind
 * @property {(record: any, draft: FormDraft) => unknown} open  opens the form again
 * @property {import('../kernel/types').Collection<any>} [col]  where the records are; none for a form that stores nothing
 * @property {(draft: FormDraft) => Promise<unknown>} [stored]  finds a new record that is saved under another id than its draft
 */

/**
 * The record forms of an app window. Call `restore()` when the app is ready and `close()` on unmount.
 * @param {import('../kernel/types').AppContext} ctx
 * @param {Record<string, FormKind>} kinds
 */
export function createRecordForms(ctx, kinds) {
  const drafts = createDrafts(ctx);
  return {
    close: drafts.close,

    /**
     * Follows an open form.
     * @param {string} kind
     * @param {object} options
     * @param {HTMLElement} options.form  holds the fields
     * @param {any} [options.record]  the record as it was when the form opened; none for a new one
     * @param {() => Record<string, any>} [options.read]  what the form says, as fields of the record
     * @param {FormDraft} [options.draft]  the text from before a reload
     */
    track(kind, { form, record, read = () => ({}), draft }) {
      const { col } = kinds[kind];
      const id = draft?.id ?? crypto.randomUUID();
      const opened = read();
      // Looked up each time: a form can add fields while the user types.
      const fields = () =>
        /** @type {NodeListOf<HTMLInputElement>} */ (form.querySelectorAll('input, select, textarea'));
      const valueKey = (/** @type {HTMLInputElement} */ field) => (field.type === 'checkbox' ? 'checked' : 'value');
      let done = false;
      const keep = () => {
        if (!done) drafts.set(id, () => ({ kind, record, values: [...fields()].map((f) => f[valueKey(f)]) }));
      };

      draft?.values.forEach((value, i) => {
        const field = /** @type {any} */ (fields()[i]);
        const key = field && valueKey(field);
        if (!field || field[key] === value) return;
        // For example an account that was deleted meanwhile.
        if (field.options && ![...field.options].some((o) => o.value === value)) return;
        field[key] = value;
        for (const type of ['input', 'change']) field.dispatchEvent(new Event(type, { bubbles: true }));
      });
      if (draft) keep(); // it belongs to this window now
      form.addEventListener('input', keep);
      form.addEventListener('change', keep);

      return {
        /**
         * Stores the form. Undefined: the record is gone, and the user knows; the form must stay open.
         * @param {Record<string, any>} [added]  the other fields of a new record
         * @param {(changes: any, current: any) => any} [merge]  for fields that need the stored value
         */
        async save(added, merge = (changes) => changes) {
          if (!col) return undefined;
          // The id of the draft: the text of a record that is already stored does not come back.
          if (!record) return col.put({ ...added, ...merge(read(), {}), id });
          const changes = changedFields(opened, read());
          return updateRecord(ctx, col, record.id, (current) => merge(changes, current));
        },
        /** The form is closed: saved or thrown away. */
        done() {
          done = true;
          return drafts.drop(id);
        },
      };
    },

    /** Opens the form that a reload or a closed browser tab left behind. The next one waits for the next start. */
    async restore() {
      for (const draft of (await drafts.list()).left) {
        const kind = kinds[draft.kind];
        if (!kind || !(await drafts.take(draft.id))) continue;
        if (!draft.record && (await (kind.stored?.(draft) ?? kind.col?.get(draft.id)))) {
          await drafts.drop(draft.id); // the page went away right after the save
          continue;
        }
        kind.open(draft.record, draft);
        return;
      }
    },
  };
}
