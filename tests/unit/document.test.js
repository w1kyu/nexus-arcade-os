import { expect, it, vi } from 'vitest';
import { followFile } from '../../src/ui/document.js';

/** A document window whose file changes: `slow` is the text that takes until `finish()` to open. */
function open(slow) {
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
          .catch(() => false),
    },
  );
  const write = (text) => {
    disk = text;
    return changed({ type: 'modified', path: '/a.txt' });
  };
  const move = (to) => changed({ type: 'moved', path: to, oldPath: path });
  return { shown, removed, write, move, finish, path: () => path };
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
