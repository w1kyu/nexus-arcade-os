// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { createDrafts } from '../../src/ui/drafts.js';

it('reports a draft that cannot be removed, for example when the storage closes, and does not throw', async () => {
  const error = new Error('Database is closed');
  const kv = { delete: () => Promise.reject(error) };
  const log = { warn: vi.fn() };
  await createDrafts(/** @type {any} */ ({ storage: { kv }, log, signal: new AbortController().signal })).drop('a');
  expect(log.warn).toHaveBeenCalledWith(expect.any(String), error);
});
