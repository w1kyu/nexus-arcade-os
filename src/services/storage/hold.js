// @ts-check
// A Database whose writes can be held back: while a restore replaces everything, and until the page
// reloads, the apps and services of this page still have the old data and must not write it.

/**
 * @param {import('./types.js').Database} raw
 * @returns {{ db: import('./types.js').Database, hold: () => () => void, isHeld: () => boolean }} `hold` returns the release
 */
export function withHold(raw) {
  /** @type {Promise<void> | null} */
  let held = null;
  /**
   * @template {(...args: any[]) => Promise<any>} F
   * @param {F} fn
   * @returns {F}
   */
  const wait = (fn) =>
    /** @type {F} */ ((/** @type {any[]} */ ...args) => (held ? held.then(() => fn(...args)) : fn(...args)));
  const write = wait(raw.transaction);
  return {
    db: {
      ...raw,
      put: wait(raw.put),
      delete: wait(raw.delete),
      clear: wait(raw.clear),
      transaction: (stores, mode, fn) => (mode === 'readwrite' ? write : raw.transaction)(stores, mode, fn),
    },
    isHeld: () => held !== null,
    hold() {
      let release = () => {};
      held = new Promise((resolve) => {
        release = () => {
          held = null;
          resolve();
        };
      });
      return release;
    },
  };
}
