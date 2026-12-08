// @ts-check
// localStorage engine: the memory engine plus a persistence adapter that writes each changed
// store as one JSON entry. Used only when IndexedDB is unavailable. localStorage holds ~5 MB,
// so quota errors are likely. A transaction serializes every store it changed before it writes
// any; when a write fails, the entries already written get their previous value back, and the
// error surfaces from the transaction.
import { createMemoryEngine } from './engine-memory.js';
import { decode, encode } from './serialize.js';

const PREFIX = 'nexus-db:';

/**
 * @param {Storage} [storage]
 * @returns {import('./types.js').Engine}
 */
export function createLocalStorageEngine(storage = globalThis.localStorage) {
  /** @param {string} db @param {string} store */
  const keyFor = (db, store) => `${PREFIX}${encodeURIComponent(db)}:${encodeURIComponent(store)}`;

  /** @param {string} db */
  const keysOf = (db) => {
    const prefix = `${PREFIX}${encodeURIComponent(db)}:`;
    /** @type {string[]} */
    const keys = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k?.startsWith(prefix)) keys.push(k);
    }
    return { prefix, keys };
  };

  return createMemoryEngine({
    persistence: {
      kind: 'localstorage',
      async load(db) {
        const { prefix, keys } = keysOf(db);
        /** @type {Record<string, import('./engine-memory.js').StoreSnapshot>} */
        const stores = {};
        for (const k of keys) {
          const raw = storage.getItem(k);
          if (raw) stores[decodeURIComponent(k.slice(prefix.length))] = decode(JSON.parse(raw));
        }
        return stores;
      },
      async saveAll(db, snapshots) {
        /** @type {[string, string][]} */
        const entries = [];
        for (const [store, snapshot] of snapshots)
          entries.push([keyFor(db, store), JSON.stringify(await encode(snapshot))]);
        const previous = entries.map(([k]) => /** @type {const} */ ([k, storage.getItem(k)]));
        let written = 0;
        try {
          for (const [k, v] of entries) {
            storage.setItem(k, v);
            written++;
          }
        } catch (error) {
          // The old values fitted before this transaction, so putting them back fits too.
          for (const [k, v] of previous.slice(0, written)) v === null ? storage.removeItem(k) : storage.setItem(k, v);
          throw error;
        }
      },
      async remove(db) {
        for (const k of keysOf(db).keys) storage.removeItem(k);
      },
      async list() {
        const names = new Set();
        for (let i = 0; i < storage.length; i++) {
          const k = storage.key(i);
          if (k?.startsWith(PREFIX)) names.add(decodeURIComponent(k.slice(PREFIX.length).split(':')[0]));
        }
        return /** @type {string[]} */ ([...names]);
      },
    },
  });
}
