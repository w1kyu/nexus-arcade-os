import { describe, expect, it, vi } from 'vitest';
import {
  crumbs,
  displayName,
  formatSize,
  History,
  isSpecialPlace,
  previewKind,
  rangeBetween,
  resolveInput,
  sortItems,
  typeAhead,
} from '../../src/apps/files/model.js';
import * as ops from '../../src/apps/files/ops.js';
import { createEventBus } from '../../src/kernel/bus.js';
import { createClipboard } from '../../src/services/clipboard/clipboard.js';
import { createIdbEngine } from '../../src/services/storage/engine-idb.js';
import { importEntries } from '../../src/services/vfs/transfer.js';
import { createVfs, VFS_STORE_SCHEMA } from '../../src/services/vfs/vfs.js';

const item = (name, type = 'file', extra = {}) => ({
  path: `/d/${name}`,
  name,
  type,
  mime: '',
  size: 0,
  modified: 0,
  created: 0,
  tags: [],
  ...extra,
});

describe('files model', () => {
  it('sorts folders first, naturally, by any column in both directions', () => {
    const items = [
      item('file 10.txt', 'file', { size: 5, modified: 3 }),
      item('b', 'folder'),
      item('file 2.md', 'file', { size: 50, modified: 1 }),
      item('a', 'folder'),
    ];
    const names = (list) => list.map((i) => i.name);
    expect(names(sortItems(items, { key: 'name' }))).toEqual(['a', 'b', 'file 2.md', 'file 10.txt']);
    expect(names(sortItems(items, { key: 'name', desc: true }))).toEqual(['b', 'a', 'file 10.txt', 'file 2.md']);
    expect(names(sortItems(items, { key: 'size', desc: true })).slice(2)).toEqual(['file 2.md', 'file 10.txt']);
    expect(names(sortItems(items, { key: 'modified' })).slice(2)).toEqual(['file 2.md', 'file 10.txt']);
    expect(names(sortItems(items, { key: 'type' })).slice(2)).toEqual(['file 2.md', 'file 10.txt']);
  });

  it('shows trashed items under their original name', () => {
    expect(displayName(item('abc-notes.md', 'file', { trash: { at: 1, originalPath: '/h/notes.md' } }))).toBe(
      'notes.md',
    );
  });

  it('builds breadcrumbs relative to home, root and trash', () => {
    expect(crumbs('/home/ada/Documents/x', '/home/ada').map((c) => c.path)).toEqual([
      '/home/ada',
      '/home/ada/Documents',
      '/home/ada/Documents/x',
    ]);
    expect(crumbs('/system/a', '/home/ada').map((c) => c.name)).toEqual(['/', 'system', 'a']);
    expect(crumbs('/', '/home/ada')).toEqual([{ name: '/', path: '/' }]);
    expect(crumbs('/.trash', '/home/ada')[0]).toMatchObject({ trash: true });
  });

  it('takes only "recent:" and tags for special places, not a folder with ":" in its name', () => {
    expect(['recent:', 'tag:work', '/home/ada/Uni: Mathe', '/home/ada/tag:x'].map(isSpecialPlace)).toEqual([
      true,
      true,
      false,
      false,
    ]);
  });

  it('resolves typed paths', () => {
    expect(resolveInput('~/Music', '/x', '/home/ada')).toBe('/home/ada/Music');
    expect(resolveInput('../b/./c', '/home/ada/a', '/home/ada')).toBe('/home/ada/b/c');
    expect(resolveInput('a\\b', '/', '/home/ada')).toBe('/a/b');
    expect(resolveInput('/../..', '/x', '/h')).toBe('/');
    expect(resolveInput('  ', '/x', '/h')).toBe('/x');
  });

  it('keeps back/forward history and rewrites renamed folders', () => {
    const h = new History('/a');
    h.push('/a/b');
    h.push('/a/b/c');
    expect(h.back()).toBe('/a/b');
    expect(h.canForward).toBe(true);
    h.push('/z');
    expect(h.canForward).toBe(false);
    h.rewrite('/a', '/q');
    expect(h.stack).toEqual(['/q', '/q/b', '/z']);
  });

  it('selects ranges and finds type-ahead matches', () => {
    expect(rangeBetween(['a', 'b', 'c', 'd'], 'c', 'a')).toEqual(['a', 'b', 'c']);
    const names = ['Apple', 'banana', 'Berry', 'cherry'];
    expect(typeAhead(names, 'b', 0)).toBe(1);
    expect(typeAhead(names, 'be', 0)).toBe(2);
    expect(typeAhead(names, 'bb', 1)).toBe(2); // repeated letter cycles
    expect(typeAhead(names, 'bb', 2)).toBe(1);
    expect(typeAhead(names, 'x', 0)).toBe(-1);
  });

  it('formats sizes and picks previews', () => {
    const n = (v, o) => new Intl.NumberFormat('en', o).format(v);
    expect(formatSize(0, n)).toBe('0 B');
    expect(formatSize(1536, n)).toBe('1.5 KB');
    expect(formatSize(5 * 1024 ** 3, n)).toBe('5 GB');
    expect(previewKind({ mime: 'text/markdown', name: 'a.md', size: 1 })).toBe('markdown');
    expect(previewKind({ mime: 'application/json', name: 'a.json', size: 1 })).toBe('text');
    expect(previewKind({ mime: 'text/plain', name: 'big.log', size: 9e6 })).toBe('none');
    expect(previewKind({ mime: 'image/png', name: 'a.png', size: 1 })).toBe('image');
    expect(previewKind({ mime: 'application/pdf', name: 'a.pdf', size: 1 })).toBe('pdf');
    expect(previewKind({ mime: 'application/octet-stream', name: 'a.bin', size: 1 })).toBe('none');
  });
});

describe('files operations with undo', () => {
  async function setup() {
    const db = await createIdbEngine().open('profile', VFS_STORE_SCHEMA);
    const vfs = createVfs({ db, bus: createEventBus(), user: 'ada' });
    await vfs.init();
    await vfs.writeFile('/home/ada/Documents/a.txt', 'A');
    await vfs.mkdir('/home/ada/Documents/dir');
    await vfs.writeFile('/home/ada/Documents/dir/b.txt', 'B');
    return vfs;
  }
  const D = '/home/ada/Documents';

  it('creates and undoes', async () => {
    const vfs = await setup();
    const { path, undo } = await ops.createNew(vfs, D, 'New folder', 'folder');
    const second = await ops.createNew(vfs, D, 'New folder', 'folder');
    expect([path, second.path]).toEqual([`${D}/New folder`, `${D}/New folder (2)`]);
    expect(await undo.run()).toBeUndefined(); // no failures: Files says that it is undone
    expect(await vfs.exists(path)).toBe(false);
  });

  it('undo of a new item or a copy keeps what was written into it since (in the trash)', async () => {
    const vfs = await setup();
    const created = await ops.createNew(vfs, D, 'New file.txt', 'file');
    await vfs.writeFile(created.path, 'an hour of work');
    const copied = await ops.transfer(vfs, [`${D}/a.txt`], D, 'copy');
    await vfs.writeFile(copied.paths[0], 'edited copy');
    await created.undo.run();
    await copied.undo.run();
    expect(await vfs.exists(created.path)).toBe(false);
    const kept = await Promise.all((await vfs.listTrash()).map((n) => vfs.readText(n.path)));
    expect(kept.sort()).toEqual(['an hour of work', 'edited copy']);
  });

  it('renames and undoes', async () => {
    const vfs = await setup();
    const { path, undo } = await ops.rename(vfs, `${D}/a.txt`, 'c.txt');
    expect(path).toBe(`${D}/c.txt`);
    await undo.run();
    expect(await vfs.readText(`${D}/a.txt`)).toBe('A');
    expect((await ops.rename(vfs, `${D}/a.txt`, 'a.txt')).undo).toBeNull();
  });

  it('copies (with unique names) and moves, and undoes both', async () => {
    const vfs = await setup();
    const copy = await ops.transfer(vfs, [`${D}/a.txt`, `${D}/dir`], D, 'copy');
    expect(copy.paths).toEqual([`${D}/a (2).txt`, `${D}/dir (2)`]);
    expect(await vfs.readText(`${D}/dir (2)/b.txt`)).toBe('B');
    await copy.undo.run();
    expect(await vfs.exists(`${D}/dir (2)`)).toBe(false);

    const move = await ops.transfer(vfs, [`${D}/a.txt`, `${D}/dir`], '/home/ada/Desktop', 'move');
    expect(await vfs.exists('/home/ada/Desktop/dir/b.txt')).toBe(true);
    await move.undo.run();
    expect(await vfs.readText(`${D}/dir/b.txt`)).toBe('B');

    expect((await ops.transfer(vfs, [`${D}/a.txt`], D, 'move')).undo).toBeNull();
    const bad = await ops.transfer(vfs, [`${D}/dir`], `${D}/dir`, 'move');
    expect(bad.failed).toHaveLength(1);
  });

  it('puts the number after the whole name of a folder: "v1.2" has no extension', async () => {
    const vfs = await setup();
    const path = `${D}/v1.2`;
    await ops.createNew(vfs, D, 'v1.2', 'folder');
    expect((await ops.createNew(vfs, D, 'v1.2', 'folder')).path).toBe(`${path} (2)`);
    expect((await ops.transfer(vfs, [path], D, 'copy')).paths).toEqual([`${path} (3)`]);
    const [file] = await importEntries(vfs, [{ relativePath: 'v1.2/x.txt', file: new File(['x'], 'x.txt') }], D);
    expect(file).toBe(`${path} (4)/x.txt`);
    const trashed = await vfs.trash(path);
    await vfs.mkdir(path);
    expect((await vfs.restore(trashed.path)).path).toBe(`${path} (5)`);
  });

  it('undoes the other items when one cannot be undone', async () => {
    const vfs = await setup();
    const files = [`${D}/a.txt`, `${D}/dir`];
    const trash = await ops.trash(vfs, files);
    await vfs.deletePermanently((await vfs.listTrash()).find((n) => n.name.endsWith('a.txt')).path);
    expect((await trash.undo.run()).map((f) => f.path)).toEqual([expect.stringContaining('a.txt')]);
    expect(await vfs.exists(`${D}/dir/b.txt`)).toBe(true);

    await vfs.writeFile(files[0], 'A');
    const move = await ops.transfer(vfs, files, '/home/ada/Desktop', 'move');
    await vfs.deletePermanently('/home/ada/Desktop/dir'); // undone first
    expect(await move.undo.run()).toHaveLength(1);
    expect(await vfs.exists(files[0])).toBe(true);

    const copy = await ops.transfer(vfs, [files[0], files[0]], D, 'copy');
    await vfs.deletePermanently(copy.paths[1]);
    expect(await copy.undo.run()).toHaveLength(1);
    expect(await vfs.exists(copy.paths[0])).toBe(false);

    await vfs.mkdir(files[1]);
    await ops.trash(vfs, files);
    const back = await ops.restore(
      vfs,
      (await vfs.listTrash()).map((n) => n.path),
    );
    await vfs.deletePermanently(back.paths[0]);
    expect(await back.undo.run()).toHaveLength(1);
    expect(await vfs.exists(back.paths[1])).toBe(false);
  });

  it('pastes a cut item whose folder was renamed, but does not take it out of the trash', async () => {
    const db = await createIdbEngine().open('profile', VFS_STORE_SCHEMA);
    const bus = createEventBus();
    const vfs = createVfs({ db, bus, user: 'ada' });
    await vfs.init();
    const store = { get: async () => undefined, set: async () => {} };
    const clip = createClipboard({ store, bus, api: undefined, document: undefined });
    await vfs.writeFile(`${D}/dir/b.txt`, 'B', { createParents: true });
    clip.setFiles([`${D}/dir/b.txt`], { cut: true });
    const changed = vi.fn();
    bus.on('clipboard:files-changed', changed);
    await ops.rename(vfs, `${D}/dir`, 'new');
    await ops.rename(vfs, `${D}/new/b.txt`, 'c.txt');
    expect(clip.files()).toEqual({ paths: [`${D}/new/c.txt`], cut: true });
    expect(changed).toHaveBeenCalledTimes(2);
    const { failed } = await ops.transfer(vfs, clip.files().paths, D, 'move');
    expect(failed).toEqual([]);
    expect(await vfs.readText(`${D}/c.txt`)).toBe('B');
    await vfs.move(`${D}/c.txt`, '/.trash/c.txt');
    expect(clip.files().paths).toEqual([`${D}/c.txt`]);
  });

  it('trashes, restores and deletes for good', async () => {
    const vfs = await setup();
    const t = await ops.trash(vfs, [`${D}/a.txt`, `${D}/dir`, '/home/ada/Documents']);
    expect(t.failed.map((f) => f.path)).toEqual(['/home/ada/Documents']); // protected folder
    await t.undo.run();
    expect(await vfs.exists(`${D}/dir/b.txt`)).toBe(true);

    await ops.trash(vfs, [`${D}/a.txt`]);
    const [trashed] = await vfs.listTrash();
    const r = await ops.restore(vfs, [trashed.path]);
    expect(r.paths).toEqual([`${D}/a.txt`]);

    await ops.deleteForever(vfs, [`${D}/a.txt`]);
    expect(await vfs.exists(`${D}/a.txt`)).toBe(false);
  });

  it('takes a folder and an item inside it (search results) as one', async () => {
    const vfs = await setup();
    const both = [`${D}/dir`, `${D}/dir/b.txt`];
    const move = await ops.transfer(vfs, both, '/home/ada/Desktop', 'move');
    expect(move.failed).toEqual([]);
    await move.undo.run();
    const trash = await ops.trash(vfs, both);
    expect(trash.failed).toEqual([]);
    await trash.undo.run();
    expect((await ops.deleteForever(vfs, both)).failed).toEqual([]);
  });
});
