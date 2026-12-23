// Vitest setup: an in-memory IndexedDB, fresh for every test, and patient waits.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, vi } from 'vitest';

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

// `vi.waitFor` ends as soon as its condition holds. Its default limit of 1 s is too short for a busy computer.
const { waitFor } = vi;
vi.waitFor = (callback, options) =>
  waitFor(callback, { timeout: 10_000, ...(typeof options === 'number' ? { timeout: options } : options) });
