// @ts-check
// Picks the best available storage engine: IndexedDB, then localStorage, then memory.
// The fallbacks exist for browsers/modes where IndexedDB is blocked; the UI must show the
// returned `warning` (data may be small-capacity or lost on reload).
import { createIdbEngine } from './engine-idb.js';
import { createLocalStorageEngine } from './engine-localstorage.js';
import { createMemoryEngine } from './engine-memory.js';
import { isQuotaError } from './types.js';

/**
 * @typedef {object} SelectedEngine
 * @property {import('./types.js').Engine} engine
 * @property {null | 'localstorage' | 'memory'} warning  null when IndexedDB works
 * @property {string[]} reasons  why better engines were skipped
 */

/**
 * @param {object} [env]
 * @param {IDBFactory} [env.indexedDB]
 * @param {typeof IDBKeyRange} [env.IDBKeyRange]
 * @param {Storage} [env.localStorage]
 * @param {string} [env.probeName] database used to test IndexedDB (deleted again)
 * @param {number} [env.stallMs]
 * @param {(answered: Promise<unknown>) => Promise<void>} [env.onStalled] called when IndexedDB does not
 *   answer. The user's data is probably still in there, so the fallback starts only when the returned
 *   promise resolves; `answered` settles when IndexedDB answers after all. Without it: fall back at once.
 * @returns {Promise<SelectedEngine>}
 */
export async function selectEngine(env = {}) {
  /** @type {string[]} */
  const reasons = [];
  const idbFactory = env.indexedDB ?? safe(() => globalThis.indexedDB);
  if (idbFactory) {
    const engine = createIdbEngine({ indexedDB: idbFactory, IDBKeyRange: env.IDBKeyRange });
    const probing = probe(engine, env.probeName ?? 'nexus-probe');
    try {
      await withTimeout(probing, env.stallMs ?? 5000).catch((error) => {
        if (!(error instanceof StallError) || !env.onStalled) throw error;
        const goOn = env.onStalled(probing).then(() => {
          throw error;
        });
        return Promise.race([probing, goOn]);
      });
      return { engine, warning: null, reasons };
    } catch (error) {
      reasons.push(`IndexedDB unavailable: ${describe(error)}`);
    }
  } else {
    reasons.push('IndexedDB unavailable: not supported');
  }

  const storage = env.localStorage ?? safe(() => globalThis.localStorage);
  if (storage) {
    try {
      const key = 'nexus-probe';
      storage.setItem(key, '1');
      storage.removeItem(key);
      return { engine: createLocalStorageEngine(storage), warning: 'localstorage', reasons };
    } catch (error) {
      reasons.push(`localStorage unavailable: ${describe(error)}`);
    }
  } else {
    reasons.push('localStorage unavailable: not supported');
  }
  return { engine: createMemoryEngine(), warning: 'memory', reasons };
}

/** @param {import('./types.js').Engine} engine @param {string} name */
async function probe(engine, name) {
  const db = await engine.open(name, { probe: {} });
  await db.put('probe', 1, 'ok').catch(async (error) => {
    // Full, but the user's data is in there: another engine would show an empty desktop.
    if (!isQuotaError(error) || !(await engine.databases()).some((n) => n !== name)) throw error;
  });
  db.close();
  await withTimeout(engine.deleteDatabase(name), 5000).catch(() => {});
}

class StallError extends Error {}

/**
 * Accessing indexedDB/localStorage can itself throw (e.g. SecurityError on blocked cookies).
 * @template T
 * @param {() => T} get
 * @returns {T | undefined}
 */
function safe(get) {
  try {
    return get() ?? undefined;
  } catch {
    return undefined;
  }
}

/**
 * Some browsers leave IndexedDB requests pending forever in restricted modes.
 * @template T
 * @param {Promise<T>} promise
 * @param {number} ms
 * @returns {Promise<T>}
 */
export function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new StallError(`timed out after ${ms} ms`)), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

/** @param {unknown} error */
function describe(error) {
  const e = /** @type {{ name?: string, message?: string }} */ (error);
  return e?.name && e?.message ? `${e.name}: ${e.message}` : String(error);
}
