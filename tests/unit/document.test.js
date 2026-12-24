import { expect, it, vi } from 'vitest';
import { followFile } from '../../src/ui/document.js';

/**
 * A document window whose file changes: `slow` is the text that takes until `finish()` to open; with `slides`
 * the reload goes on after the path is set.
 */
function open(slow, slides = false) {
  let disk = 'one';
  let path = '/a.txt';
  let changed;
  let finish;
  const waiting = new Promise((resolve) => (finish = resolve));
  const shown = [];
  const removed = vi.fn();
  const fs = {
    watch: (_path, fn) => (changed = fn),
    readFile: async () => new Blob([disk]),
  };
  const file = followFile(
    { fs },
    {
      path: () => path,
      isDirty: () => removed.mock.calls.length > 0,
      askReplace: String,
      moved: (to) => (path = to),
      removed,
      reload: (from) =>
        file
          .read(from, async (text) => {
            if (text === slow) await waiting;
            if (text === 'broken') throw new Error('Not a document');
            shown.push(text);
            path = from; // as the apps do
          })
          .then(() => slides && new Promise((r) => setTimeout(r, 60)))
          .then(() => true)
          .catch(() => false),
    },
  );
  const write = (text) => {
    disk = text;
    return changed({ type: 'modified', path: '/a.txt' });
  };
  const move = (to, oldPath = path) => changed({ type: 'moved', path: to, oldPath });
  const remove = () => changed({ type: 'deleted', path });
  return { shown, removed, write, move, remove, finish, path: () => path, startNew: () => (path = null) };
}

it.each([
  ['two', 'does not replace the newer version of the file'],
  ['broken', 'does not stop the newer one when it fails'],
])('a slow reload (%s) %s', async (slow) => {
  const { shown, removed, write, finish } = open(slow);
  const first = write(slow);
  await new Promise((r) => setTimeout(r, 20));
  const second = write('three');
  await new Promise((r) => setTimeout(r, 20));
  finish();
  await Promise.all([first, second]);
  expect(shown.at(-1)).toBe('three');
  expect(removed).not.toHaveBeenCalled();
});

it('shows the newest version also when the file moves during a slow reload', async () => {
  const { shown, write, move, finish, path } = open('two');
  const first = write('two');
  await new Promise((r) => setTimeout(r, 20));
  const second = write('three');
  move('/b.txt');
  finish();
  await Promise.all([first, second]);
  expect(shown.at(-1)).toBe('three');
  expect(path()).toBe('/b.txt');
});

it.each([
  ['deleted', ['/a.txt']],
  ['moved twice and deleted', ['/b.txt', '/c.txt']],
])('a file that is %s during a slow reload counts as unsaved', async (_name, places) => {
  const { removed, write, move, remove, finish, path } = open('two');
  const reload = write('two');
  await new Promise((r) => setTimeout(r, 20));
  for (const place of places) if (place !== path()) move(place);
  remove();
  removed.mockClear(); // the end of a reload makes the document a saved one
  finish();
  await reload;
  expect(path()).toBe(places.at(-1));
  expect(removed).toHaveBeenCalled();
});

it('follows a second move after the app has set the old path again', async () => {
  const { shown, write, move, finish, path } = open('two', true);
  const reload = write('two');
  await new Promise((r) => setTimeout(r, 20));
  move('/b.txt');
  finish();
  await vi.waitFor(() => expect(shown).toContain('two'), { interval: 1 });
  move('/c.txt', '/b.txt');
  await reload;
  expect(path()).toBe('/c.txt');
});

it('a new document started at the end of a slow reload does not get the place of the old one', async () => {
  const { shown, write, move, finish, path, startNew } = open('two', true);
  const reload = write('two');
  await new Promise((r) => setTimeout(r, 20));
  finish();
  await vi.waitFor(() => expect(shown).toContain('two'), { interval: 1 });
  startNew();
  move('/b.txt', '/a.txt');
  await reload;
  expect(path()).toBe(null);
});

it('shows the newest version also when the file is deleted while it is read', async () => {
  let changed;
  let disk = 'one';
  let text = 'one';
  let dirty = false;
  let finish = () => {};
  /** @type {Promise<void> | null} */
  let slow = null;
  const fs = {
    watch: (_path, fn) => (changed = fn),
    readFile: async () => {
      const blob = new Blob([disk]);
      await slow;
      return blob;
    },
  };
  const file = followFile(
    { fs },
    {
      path: () => '/a.txt',
      isDirty: () => dirty,
      askReplace: String,
      moved: vi.fn(),
      removed: () => (dirty = true),
      reload: async (path) => {
        slow = new Promise((resolve) => (finish = resolve));
        text = await file.read(path);
        dirty = false;
      },
    },
  );
  await file.read('/a.txt');
  disk = 'two';
  const change = changed({ type: 'modified', path: '/a.txt' });
  await vi.waitFor(() => expect(slow).toBeTruthy());
  await changed({ type: 'deleted', path: '/a.txt' });
  finish();
  await change;
  expect([text, dirty]).toEqual(['two', true]); // in no file now: unsaved
});

it('text typed while the new version is read stays, and the next save asks', async () => {
  let changed;
  let disk = 'one';
  let text;
  let dirty = false;
  let finish = () => {};
  /** @type {Promise<void> | null} */
  let slow = null;
  const reloaded = vi.fn();
  const removed = vi.fn();
  const confirm = vi.fn(async () => false);
  const fs = {
    watch: (_path, fn) => (changed = fn),
    exists: async () => true,
    readFile: async () => (await slow, new Blob([disk])),
  };
  const file = followFile(
    { fs, dialog: { confirm } },
    {
      path: () => '/a.txt',
      isDirty: () => dirty,
      askReplace: String,
      moved: vi.fn(),
      removed,
      reload: async (path) => {
        slow = new Promise((resolve) => (finish = resolve));
        text = await file.read(path);
        reloaded();
      },
    },
  );
  await file.read('/a.txt');
  disk = 'two';
  const change = changed({ type: 'modified', path: '/a.txt' });
  await vi.waitFor(() => expect(slow).toBeTruthy());
  [text, dirty] = ['one and typed', true];
  finish();
  await change;
  expect(text).toBe('one and typed');
  expect(reloaded).not.toHaveBeenCalled();
  expect(removed).not.toHaveBeenCalled();
  expect(await file.mayWrite('/a.txt')).toBe(false);
  expect(confirm).toHaveBeenCalled();
});
