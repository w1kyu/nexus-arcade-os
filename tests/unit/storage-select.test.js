import { describe, expect, it, vi } from 'vitest';
import { createIdbEngine } from '../../src/services/storage/engine-idb.js';
import { selectEngine } from '../../src/services/storage/select.js';
import { FakeStorage } from '../helpers/fake-storage.js';

const brokenIdb = {
  open() {
    const error = new Error('The operation is insecure.');
    error.name = 'SecurityError';
    throw error;
  },
};

const throwingStorage = {
  setItem() {
    throw Object.assign(new Error('denied'), { name: 'SecurityError' });
  },
};

describe('engine selection', () => {
  it('uses IndexedDB when it works, and removes the probe database', async () => {
    const result = await selectEngine();
    expect(result.engine.kind).toBe('indexeddb');
    expect(result.warning).toBeNull();
    const names = (await indexedDB.databases()).map((d) => d.name);
    expect(names).not.toContain('nexus-probe');
  });

  it('falls back to localStorage with a warning', async () => {
    const result = await selectEngine({ indexedDB: brokenIdb, localStorage: new FakeStorage() });
    expect(result.engine.kind).toBe('localstorage');
    expect(result.warning).toBe('localstorage');
    expect(result.reasons[0]).toMatch(/SecurityError/);
  });

  it('falls back to memory as a last resort', async () => {
    const result = await selectEngine({ indexedDB: brokenIdb, localStorage: throwingStorage });
    expect(result.engine.kind).toBe('memory');
    expect(result.warning).toBe('memory');
    expect(result.reasons).toHaveLength(2);
  });

  it('a full disk keeps IndexedDB when data is in there', async () => {
    const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    try {
      const empty = await selectEngine({ localStorage: new FakeStorage() });
      expect(empty.engine.kind).toBe('localstorage');
      (await createIdbEngine().open('nexus-system', { kv: {} })).close();
      const { engine, warning } = await selectEngine({ localStorage: new FakeStorage() });
      expect([engine.kind, warning]).toEqual(['indexeddb', null]);
    } finally {
      put.mockRestore();
    }
  });

  describe('IndexedDB does not answer', () => {
    /** Opens only after `answer()`. */
    function slowIdb() {
      let answer = () => {};
      const ready = new Promise((r) => (answer = r));
      const factory = {
        open(...args) {
          const request = {};
          void ready.then(() => {
            const real = indexedDB.open(...args);
            real.onupgradeneeded = (e) => {
              Object.assign(request, { result: real.result, transaction: real.transaction });
              request.onupgradeneeded?.(e);
            };
            real.onsuccess = (e) => {
              request.result = real.result;
              request.onsuccess?.(e);
            };
          });
          return request;
        },
        deleteDatabase: (name) => indexedDB.deleteDatabase(name),
      };
      return { factory, answer };
    }

    it('keeps waiting and uses IndexedDB when it answers late', async () => {
      const { factory, answer } = slowIdb();
      const result = await selectEngine({
        indexedDB: factory,
        localStorage: new FakeStorage(),
        stallMs: 5,
        onStalled: () => {
          answer();
          return new Promise(() => {});
        },
      });
      expect(result.engine.kind).toBe('indexeddb');
      expect(result.warning).toBeNull();
    });

    it('falls back only when the user chooses it', async () => {
      const { factory } = slowIdb();
      let choose = () => {};
      const picked = selectEngine({
        indexedDB: factory,
        localStorage: new FakeStorage(),
        stallMs: 5,
        onStalled: () => new Promise((r) => (choose = r)),
      });
      const early = await Promise.race([picked, new Promise((r) => setTimeout(r, 40, 'waiting'))]);
      expect(early).toBe('waiting');
      choose();
      expect((await picked).warning).toBe('localstorage');
    });
  });
});
