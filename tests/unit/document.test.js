import { describe, expect, it, vi } from 'vitest';
import { createEventBus } from '../../src/kernel/bus.js';
import { createIdbEngine } from '../../src/services/storage/engine-idb.js';
import { createVfs, VFS_STORE_SCHEMA } from '../../src/services/vfs/vfs.js';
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
    stat: async () => ({ modified: 1 }),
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

describe('two windows save the same file at the same moment', () => {
  /** Two windows with the same file and their own unsaved text. */
  async function two(/** @type {boolean} */ answer) {
    const db = await createIdbEngine().open('profile', VFS_STORE_SCHEMA);
    const fs = createVfs({ db, bus: createEventBus(), user: 'ada' });
    await fs.init();
    const path = '/home/ada/a.txt';
    await fs.writeFile(path, 'old');
    const confirm = vi.fn(async () => answer);
    const windows = await Promise.all(
      ['first', 'second'].map(async (text) => {
        const win = { text, dirty: true };
        const file = followFile(/** @type {any} */ ({ fs, dialog: { confirm } }), {
          path: () => path,
          isDirty: () => win.dirty,
          askReplace: String,
          moved: () => {},
          removed: () => {},
          reload: (from) => file.read(from, async (stored) => void (win.text = stored)).then(() => true),
        });
        await file.read(path, async () => {});
        const save = async () => {
          if (!(await file.mayWrite(path))) return;
          win.dirty = false; // as the apps do, so that typing during the write counts as unsaved
          await file.write(path, win.text).catch((error) => {
            win.dirty = true;
            throw error;
          });
        };
        return { win, save };
      }),
    );
    const results = await Promise.allSettled(windows.map(({ save }) => save()));
    await new Promise((r) => setTimeout(r, 50));
    return { stored: await fs.readText(path), confirm, results, windows: windows.map(({ win }) => win) };
  }

  it('the second one asks, and "no" keeps its text as unsaved', async () => {
    const { stored, confirm, results, windows } = await two(false);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(windows.map((w) => w.text)).toEqual(['first', 'second']);
    expect(windows.find((w) => !w.dirty)?.text).toBe(stored);
  });

  it('"yes" replaces the other version, and both windows show it', async () => {
    const { stored, confirm, results, windows } = await two(true);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(results.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled']);
    expect(windows.map((w) => w.text)).toEqual([stored, stored]);
  });
});

it('a file deleted right before the save is written again without a question', async () => {
  const confirm = vi.fn();
  const fs = {
    watch: () => {},
    exists: async () => true, // deleted after this answer
    stat: async () => null,
    readFile: async () => new Blob(['old']),
  };
  const file = followFile(
    { fs, dialog: { confirm } },
    { path: () => '/a.txt', isDirty: () => true, askReplace: String, moved() {}, removed() {}, reload() {} },
  );
  await file.read('/a.txt');
  expect(await file.mayWrite('/a.txt')).toBe(true);
  expect(confirm).not.toHaveBeenCalled();
});

it('asks once when the other window saves while the question is prepared', async () => {
  let node = { text: 'old', modified: 1 };
  const fs = {
    watch: () => {},
    exists: async () => true,
    stat: vi.fn(async () => ({ modified: node.modified })),
    readFile: async () => new Blob([node.text]),
    writeFile: async (_path, text, { ifModified }) => {
      if (ifModified !== node.modified) throw Object.assign(new Error('Changed'), { code: 'ECHANGED' });
      node = { text, modified: node.modified + 1 };
    },
  };
  const confirm = vi.fn(async () => true);
  const file = followFile(
    { fs, dialog: { confirm } },
    { path: () => '/a.txt', isDirty: () => true, askReplace: String, moved() {}, removed() {}, reload() {} },
  );
  await file.read('/a.txt');
  fs.stat.mockImplementationOnce(async () => {
    const { modified } = node;
    node = { text: 'theirs', modified: 2 }; // after the time, before the content is read
    return { modified };
  });
  expect(await file.mayWrite('/a.txt')).toBe(true);
  await file.write('/a.txt', 'mine');
  expect(confirm).toHaveBeenCalledTimes(1);
  expect(node.text).toBe('mine');
});
