import { describe, expect, it } from 'vitest';
import { createEventBus } from '../../src/kernel/bus.js';
import { createSyncFolder, isSyncFolderSupported, scanDirectoryHandle } from '../../src/services/backup/sync-folder.js';
import { createIdbEngine } from '../../src/services/storage/engine-idb.js';
import { META_STORE_SCHEMA } from '../../src/services/storage/migrations.js';
import { createVfs, VFS_STORE_SCHEMA } from '../../src/services/vfs/vfs.js';

/** @param {string} name @param {{ foldCase?: boolean }} [options] foldCase: "A" and "a" are one name, as on macOS */
function makeMockDir(name = 'SyncMirror', { foldCase = false } = {}) {
  const missing = (n) => new DOMException(`Missing ${n}`, 'NotFoundError');
  const wrongKind = (n) => new DOMException(`Wrong kind: ${n}`, 'TypeMismatchError');

  function makeFileEntry(fileName, content, lastModified = 1000) {
    let data = typeof content === 'string' ? new TextEncoder().encode(content) : new Uint8Array(content);
    let mtime = lastModified;
    return {
      kind: 'file',
      name: fileName,
      setData(bytes, newMtime = Date.now()) {
        data = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : new Uint8Array(bytes);
        mtime = newMtime;
      },
      async getFile() {
        const snapshot = data;
        return {
          name: fileName,
          size: snapshot.byteLength,
          lastModified: mtime,
          async arrayBuffer() {
            return snapshot.buffer.slice(snapshot.byteOffset, snapshot.byteOffset + snapshot.byteLength);
          },
          async text() {
            return new TextDecoder().decode(snapshot);
          },
        };
      },
      async createWritable() {
        const chunks = [];
        return {
          async abort() {},
          async write(chunk) {
            chunks.push(typeof chunk === 'string' ? new TextEncoder().encode(chunk) : new Uint8Array(chunk));
          },
          async close() {
            const total = chunks.reduce((s, c) => s + c.byteLength, 0);
            const merged = new Uint8Array(total);
            let off = 0;
            for (const c of chunks) {
              merged.set(c, off);
              off += c.byteLength;
            }
            data = merged;
            mtime = Math.max(mtime + 1, Date.now());
          },
        };
      },
    };
  }

  function makeDirEntry(dirName) {
    const children = new Map();
    const spelling = (n) => (foldCase && [...children.keys()].find((k) => k.toLowerCase() === n.toLowerCase())) || n;
    return {
      kind: 'directory',
      name: dirName,
      children,
      async *entries() {
        for (const [k, v] of children.entries()) {
          yield [k, v];
        }
      },
      async getDirectoryHandle(subName, { create = false } = {}) {
        const existing = children.get(spelling(subName));
        if (existing) {
          if (existing.kind !== 'directory') throw wrongKind(subName);
          return existing;
        }
        if (!create) throw missing(subName);
        const sub = makeDirEntry(subName);
        children.set(subName, sub);
        return sub;
      },
      async getFileHandle(fileName, { create = false } = {}) {
        const existing = children.get(spelling(fileName));
        if (existing) {
          if (existing.kind !== 'file') throw wrongKind(fileName);
          return existing;
        }
        if (!create) throw missing(fileName);
        const fh = makeFileEntry(fileName, new Uint8Array(0), 1000);
        children.set(fileName, fh);
        return fh;
      },
      // Same contract as FileSystemDirectoryHandle.removeEntry: NotFoundError when missing.
      async removeEntry(entryName) {
        if (!children.delete(spelling(entryName))) throw missing(entryName);
      },
      _putFile(fileName, content, mtime) {
        const fh = makeFileEntry(fileName, content, mtime);
        children.set(fileName, fh);
        return fh;
      },
    };
  }

  return makeDirEntry(name);
}

async function setupVfs(name) {
  const engine = createIdbEngine();
  const db = await engine.open(name, { ...META_STORE_SCHEMA, ...VFS_STORE_SCHEMA });
  const bus = createEventBus();
  const vfs = createVfs({ db, bus, user: 'ada' });
  await vfs.init();
  return vfs;
}

describe('sync-folder service', () => {
  it('detects browser support honestly', () => {
    expect(isSyncFolderSupported({})).toBe(false);
    expect(isSyncFolderSupported({ showDirectoryPicker: () => {} })).toBe(true);
  });

  it('pushes VFS files, pulls disk files, and skips hidden sync metadata', async () => {
    const vfs = await setupVfs('sync-push-pull');
    await vfs.writeFile('/home/ada/Documents/note.md', 'hello from vfs');

    const rootDir = makeMockDir('NexusMirror');
    const docsDir = await rootDir.getDirectoryHandle('Documents', { create: true });
    docsDir._putFile('from-disk.txt', 'hello from disk', 5000);
    rootDir._putFile('.DS_Store', 'junk', 100);

    const syncer = createSyncFolder({
      vfs,
      pickDirectory: async () => rootDir,
    });
    expect(syncer.supported).toBe(true);
    await syncer.chooseFolder();
    expect(syncer.connected).toBe(true);
    expect(syncer.folderName).toBe('NexusMirror');

    const summary = await syncer.sync();
    expect(summary.pushed).toBeGreaterThanOrEqual(1);
    expect(summary.pulled).toBe(1);
    expect(summary.conflicts).toEqual([]);

    expect(await vfs.readText('/home/ada/Documents/from-disk.txt')).toBe('hello from disk');
    const mirroredFh = await docsDir.getFileHandle('note.md');
    expect(await (await mirroredFh.getFile()).text()).toBe('hello from vfs');

    const scanned = await scanDirectoryHandle(rootDir);
    expect(scanned.has('.nexus-sync-state.json')).toBe(false);
    expect(scanned.has('.DS_Store')).toBe(false);
    expect(scanned.has('Documents/note.md')).toBe(true);

    // Second sync without changes is a no-op
    const second = await syncer.sync();
    expect(second.pushed).toBe(0);
    expect(second.pulled).toBe(0);
    expect(second.conflicts).toEqual([]);

    syncer.disconnect();
    expect(syncer.connected).toBe(false);
    expect(syncer.folderName).toBe(null);
  });

  it('detects two-way conflicts and resolves with skip, keep-local, keep-remote, and newest', async () => {
    const vfs = await setupVfs('sync-conflicts');
    await vfs.writeFile('/home/ada/Documents/clash.txt', 'v1');
    const rootDir = makeMockDir('ConflictMirror');

    const syncer = createSyncFolder({ vfs, pickDirectory: async () => rootDir });
    await syncer.chooseFolder();
    await syncer.sync();

    // Modify both sides with divergent timestamps & sizes
    await new Promise((r) => setTimeout(r, 15));
    await vfs.writeFile('/home/ada/Documents/clash.txt', 'local-longer-content');
    const docsDir = await rootDir.getDirectoryHandle('Documents');
    const fh = await docsDir.getFileHandle('clash.txt');
    fh.setData('remote-diff', 100); // older remote mtime than local Date.now()

    const skipRes = await syncer.sync({ conflictStrategy: 'skip' });
    expect(skipRes.conflicts).toHaveLength(1);
    expect(skipRes.conflicts[0].path).toBe('/home/ada/Documents/clash.txt');

    // Newest prefers VFS because local mtime > 100
    const newestRes = await syncer.sync({ conflictStrategy: 'newest' });
    expect(newestRes.pushed).toBe(1);
    expect(await (await fh.getFile()).text()).toBe('local-longer-content');

    // Diverge again and test keep-remote
    await vfs.writeFile('/home/ada/Documents/clash.txt', 'local-override');
    fh.setData('remote-wins', Date.now() + 5000);
    const keepRemoteRes = await syncer.sync({ conflictStrategy: 'keep-remote' });
    expect(keepRemoteRes.pulled).toBe(1);
    expect(await vfs.readText('/home/ada/Documents/clash.txt')).toBe('remote-wins');

    // Diverge again and test keep-local
    await vfs.writeFile('/home/ada/Documents/clash.txt', 'local-wins');
    fh.setData('remote-loses', Date.now() + 10000);
    const keepLocalRes = await syncer.sync({ conflictStrategy: 'keep-local' });
    expect(keepLocalRes.pushed).toBe(1);
    expect(await (await fh.getFile()).text()).toBe('local-wins');
  });

  it('a file deleted on one side is deleted on the other, not copied back', async () => {
    const vfs = await setupVfs('sync-deletes');
    await vfs.writeFile('/home/ada/Documents/gone-on-disk.txt', 'a');
    await vfs.writeFile('/home/ada/Documents/gone-in-vfs.txt', 'b');
    const rootDir = makeMockDir('DeleteMirror');
    const syncer = createSyncFolder({ vfs, pickDirectory: async () => rootDir });
    await syncer.chooseFolder();
    await syncer.sync();
    const docsDir = await rootDir.getDirectoryHandle('Documents');

    await docsDir.removeEntry('gone-on-disk.txt');
    await vfs.trash('/home/ada/Documents/gone-in-vfs.txt');
    const summary = await syncer.sync();

    expect(summary.pushed).toBe(0);
    expect(summary.pulled).toBe(0);
    expect(summary.deleted).toBe(2);
    expect(await vfs.exists('/home/ada/Documents/gone-on-disk.txt')).toBe(false);
    expect((await vfs.listTrash()).map((e) => e.trash?.originalPath).sort()).toEqual([
      '/home/ada/Documents/gone-in-vfs.txt',
      '/home/ada/Documents/gone-on-disk.txt',
    ]);
    expect(docsDir.children.has('gone-in-vfs.txt')).toBe(false);
    // The deletions stick: the next sync does not bring either file back.
    const again = await syncer.sync();
    expect([again.pushed, again.pulled, again.deleted]).toEqual([0, 0, 0]);
  });

  it('another profile syncing the same folder pulls its files instead of deleting them', async () => {
    const first = await setupVfs('sync-owner-a');
    await first.writeFile('/home/ada/Documents/keep.txt', 'only copy');
    const rootDir = makeMockDir('SharedMirror');
    await createSyncFolder({ vfs: first, pickDirectory: async () => rootDir }).sync({ dirHandle: rootDir });

    // A fresh profile (or a new browser) has none of the files the folder's sync state lists.
    const second = await setupVfs('sync-owner-b');
    const summary = await createSyncFolder({ vfs: second, pickDirectory: async () => rootDir }).sync({
      dirHandle: rootDir,
    });
    expect(summary.deleted).toBe(0);
    expect(summary.pulled).toBe(1);
    expect((await rootDir.getDirectoryHandle('Documents')).children.has('keep.txt')).toBe(true);
    expect(await second.readText('/home/ada/Documents/keep.txt')).toBe('only copy');
  });

  it("another profile's different file at the same path is a conflict, not an overwrite", async () => {
    const first = await setupVfs('sync-clash-a');
    await first.writeFile('/home/ada/Documents/plan.txt', 'first profile');
    const rootDir = makeMockDir('ClashMirror');
    await createSyncFolder({ vfs: first }).sync({ dirHandle: rootDir });

    const second = await setupVfs('sync-clash-b');
    await new Promise((r) => setTimeout(r, 5));
    await second.writeFile('/home/ada/Documents/plan.txt', 'second profile, longer');
    const summary = await createSyncFolder({ vfs: second }).sync({ dirHandle: rootDir, conflictStrategy: 'skip' });
    expect(summary.conflicts.map((c) => c.path)).toEqual(['/home/ada/Documents/plan.txt']);
    expect(summary.pushed).toBe(0);
    const disk = await (await rootDir.getDirectoryHandle('Documents')).getFileHandle('plan.txt');
    expect(await (await disk.getFile()).text()).toBe('first profile');
  });

  it('leaves top-level dotfiles on disk alone (the VFS side skips them too)', async () => {
    const vfs = await setupVfs('sync-dotfiles');
    const rootDir = makeMockDir('DotMirror');
    rootDir._putFile('.gitignore', 'node_modules', 100);
    (await rootDir.getDirectoryHandle('.git', { create: true }))._putFile('config', '[core]', 100);
    expect([...(await scanDirectoryHandle(rootDir)).keys()]).toEqual([]);
    const syncer = createSyncFolder({ vfs });
    await syncer.sync({ dirHandle: rootDir });
    const again = await syncer.sync({ dirHandle: rootDir });
    expect(again.deleted).toBe(0);
    expect(rootDir.children.has('.gitignore')).toBe(true);
  });

  it('an edit wins over a delete on the other side', async () => {
    const vfs = await setupVfs('sync-edit-vs-delete');
    await vfs.writeFile('/home/ada/Documents/edited.txt', 'v1');
    const rootDir = makeMockDir('EditMirror');
    const syncer = createSyncFolder({ vfs, pickDirectory: async () => rootDir });
    await syncer.chooseFolder();
    await syncer.sync();

    await new Promise((r) => setTimeout(r, 5));
    await vfs.writeFile('/home/ada/Documents/edited.txt', 'v2, edited');
    await (await rootDir.getDirectoryHandle('Documents')).removeEntry('edited.txt');
    const summary = await syncer.sync();
    expect(summary.pushed).toBe(1);
    expect(summary.deleted).toBe(0);
    expect(await vfs.readText('/home/ada/Documents/edited.txt')).toBe('v2, edited');
  });

  const denied = async () => {
    throw new DOMException('Not allowed', 'NotAllowedError');
  };
  const counts = (s) => [s.pushed, s.pulled, s.deleted, s.failed.map((f) => f.path)];
  const textOf = async (dir, file) => (await (await dir.getFileHandle(file)).getFile()).text();

  it('a file that cannot be read does not stop the others, and is not taken for deleted', async () => {
    const vfs = await setupVfs('sync-unreadable');
    await vfs.writeFile('/home/ada/Documents/bad.txt', 'bad');
    await vfs.writeFile('/home/ada/Documents/sub/in.txt', 'in', { createParents: true });
    const rootDir = makeMockDir('BadMirror');
    const syncer = createSyncFolder({ vfs });
    await syncer.sync({ dirHandle: rootDir });

    const docs = await rootDir.getDirectoryHandle('Documents');
    const sub = await docs.getDirectoryHandle('sub');
    const [bad, { getFile }, { entries }] = [
      docs.children.get('bad.txt'),
      { ...docs.children.get('bad.txt') },
      { ...sub },
    ];
    bad.getFile = denied;
    sub.entries = async function* () {
      yield* await denied();
    };
    docs._putFile('good.txt', 'good', 5000);
    const summary = await syncer.sync({ dirHandle: rootDir });
    expect(counts(summary)).toEqual([0, 1, 0, ['/home/ada/Documents/bad.txt', '/home/ada/Documents/sub']]);
    expect(summary.failed[0].error).toBe('Not allowed');
    expect(await vfs.readText('/home/ada/Documents/good.txt')).toBe('good');
    expect(await vfs.readText('/home/ada/Documents/bad.txt')).toBe('bad');
    expect(await vfs.readText('/home/ada/Documents/sub/in.txt')).toBe('in');

    // Readable again: nothing has changed.
    Object.assign(bad, { getFile });
    Object.assign(sub, { entries });
    expect(counts(await syncer.sync({ dirHandle: rootDir }))).toEqual([0, 0, 0, []]);
  });

  it('a file that cannot be written leaves no empty file behind', async () => {
    const vfs = await setupVfs('sync-unwritable');
    await vfs.writeFile('/home/ada/Documents/a.txt', 'a');
    await vfs.writeFile('/home/ada/Documents/b.txt', 'b');
    const rootDir = makeMockDir('FullMirror');
    const docs = await rootDir.getDirectoryHandle('Documents', { create: true });
    const { getFileHandle } = docs;
    docs.getFileHandle = async (file, options) => {
      const handle = await getFileHandle(file, options);
      if (file === 'a.txt') handle.createWritable = denied;
      return handle;
    };
    const syncer = createSyncFolder({ vfs });
    expect(counts(await syncer.sync({ dirHandle: rootDir }))).toEqual([1, 0, 0, ['/home/ada/Documents/a.txt']]);
    expect([...docs.children.keys()]).toEqual(['b.txt']);

    docs.getFileHandle = getFileHandle;
    const again = await syncer.sync({ dirHandle: rootDir, conflictStrategy: 'newest' });
    expect(counts(again)).toEqual([1, 0, 0, []]);
    expect(await textOf(docs, 'a.txt')).toBe('a');
  });

  it('two names that differ only in case do not overwrite each other on a disk that ignores case', async () => {
    const vfs = await setupVfs('sync-case');
    await vfs.writeFile('/home/ada/Documents/Note.md', 'upper');
    await vfs.writeFile('/home/ada/Documents/note.md', 'lower case');
    const rootDir = makeMockDir('CaseMirror', { foldCase: true });
    const syncer = createSyncFolder({ vfs });
    for (const pushed of [1, 0]) {
      const summary = await syncer.sync({ dirHandle: rootDir, conflictStrategy: 'newest' });
      expect([summary.pushed, summary.pulled, summary.deleted, summary.failed.length]).toEqual([pushed, 0, 0, 1]);
      expect(summary.failed[0].error).toBeNull();
    }
    expect(await vfs.readText('/home/ada/Documents/Note.md')).toBe('upper');
    expect(await vfs.readText('/home/ada/Documents/note.md')).toBe('lower case');

    // A disk that knows the difference gets both.
    const other = makeMockDir('OtherMirror');
    expect(counts(await syncer.sync({ dirHandle: other }))).toEqual([2, 0, 0, []]);
  });

  it('a file renamed only in case stays on a disk that ignores case', async () => {
    const vfs = await setupVfs('sync-case-rename');
    await vfs.writeFile('/home/ada/Documents/note.md', 'text');
    const rootDir = makeMockDir('RenameMirror', { foldCase: true });
    const syncer = createSyncFolder({ vfs });
    await syncer.sync({ dirHandle: rootDir });
    await vfs.move('/home/ada/Documents/note.md', '/home/ada/Documents/Note.md');
    for (let i = 0; i < 2; i++) expect((await syncer.sync({ dirHandle: rootDir })).deleted).toBe(0);
    const docs = await rootDir.getDirectoryHandle('Documents');
    expect(await textOf(docs, 'note.md')).toBe('text');

    // A change on the disk goes into the renamed file.
    docs.children.get('note.md').setData('from disk', Date.now() + 5000);
    expect((await syncer.sync({ dirHandle: rootDir })).pulled).toBe(1);
    expect(await vfs.readText('/home/ada/Documents/Note.md')).toBe('from disk');
    expect(await vfs.exists('/home/ada/Documents/note.md')).toBe(false);
  });
});
