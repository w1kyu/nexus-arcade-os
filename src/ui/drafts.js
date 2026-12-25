// @ts-check
// Unsaved text, kept in the app's key-value storage so that it survives a reload or a closed browser
// tab. It is written while the user types: a write on `pagehide` comes too late, Chromium drops it
// together with the page. One key per draft, so that two browser tabs cannot replace each other's text.

const DELAY_MS = 100;

/** @param {import('../kernel/types').AppContext} ctx */
export function createDrafts(ctx) {
  const { kv } = ctx.storage;
  const locks = globalThis.navigator?.locks;
  // Held while this window lives, so that others can tell its drafts from those that were left behind.
  const owner = `draft-owner:${crypto.randomUUID()}`;
  let release = () => {};
  const closed = new Promise((resolve) => (release = () => resolve(undefined)));
  void locks?.request(owner, () => closed);

  /** @type {Map<string, () => object>} */
  const waiting = new Map();
  let timer = 0;

  /** Writes what waits. */
  function flush() {
    clearTimeout(timer);
    timer = 0;
    for (const [id, read] of waiting) {
      kv.set(`draft:${id}`, { ...read(), owner, id }).catch((error) => ctx.log.warn('Could not keep a draft', error));
    }
    waiting.clear();
  }
  addEventListener('pagehide', flush, { signal: ctx.signal }); // in time in some browsers

  return {
    flush,
    /** @param {string} id @param {() => object} read  called when the draft is written */
    set(id, read) {
      waiting.set(id, read);
      timer ||= window.setTimeout(flush, DELAY_MS);
    },
    /** The text is saved or was thrown away. @param {string} id */
    drop(id) {
      waiting.delete(id);
      return kv.delete(`draft:${id}`).catch((error) => ctx.log.warn('Could not remove a draft', error));
    },
    /** All drafts, and those whose window is gone. @returns {Promise<{ all: any[], left: any[] }>} */
    async list() {
      const all = Object.entries(await kv.entries())
        .filter(([key]) => key.startsWith('draft:'))
        .map(([, draft]) => /** @type {any} */ (draft));
      const held = new Set((await locks?.query())?.held?.map((lock) => lock.name));
      // Without Web Locks nobody knows which windows are open: leave the drafts of others alone.
      return { all, left: locks ? all.filter((d) => !held.has(d.owner)) : [] };
    },
    /**
     * Takes over a draft that was left behind, until this window closes. False: another window was faster.
     * @param {string} id
     * @returns {Promise<boolean>}
     */
    take: (id) =>
      new Promise((resolve) => {
        void locks?.request(`draft-taken:${id}`, { ifAvailable: true }, (lock) => {
          resolve(Boolean(lock));
          return lock ? closed : undefined;
        });
      }),
    /** Call this on unmount. */
    close() {
      flush();
      release();
    },
  };
}
