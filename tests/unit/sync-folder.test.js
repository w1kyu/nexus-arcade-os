import { describe, expect, it } from 'vitest';
import { createEventBus } from '../../src/kernel/bus.js';
import { createSyncFolder, isSyncFolderSupported, scanDirectoryHandle } from '../../src/services/backup/sync-folder.js';
import { createIdbEngine } from '../../src/services/storage/engine-idb.js';
import { META_STORE_SCHEMA } from '../../src/services/storage/migrations.js';
import { createVfs, VFS_STORE_SCHEMA } from '../../src/services/vfs/vfs.js';

function makeMockDir(name = 'SyncMirror') {
  const entriesMap = new Map();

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
    const children = dirName === name ? entriesMap : new Map();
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
        const existing = children.get(subName);
        if (existing) {
          if (existing.kind !== 'directory') throw new Error('Not a directory');
          return existing;
        }
        if (!create) throw new Error(`Missing directory ${subName}`);
        const sub = makeDirEntry(subName);
        children.set(subName, sub);
        return sub;
      },
      async getFileHandle(fileName, { create = false } = {}) {
        const existing = children.get(fileName);
        if (existing) {
          if (existing.kind !== 'file') throw new Error('Not a file');
          return existing;
        }
        if (!create) throw new Error(`Missing file ${fileName}`);
        const fh = makeFileEntry(fileName, new Uint8Array(0), 1000);
        children.set(fileName, fh);
        return fh;
      },
      // Same contract as FileSystemDirectoryHandle.removeEntry: NotFoundError when missing.
      async removeEntry(entryName) {
        if (!children.delete(entryName)) throw new DOMException(`Missing ${entryName}`, 'NotFoundError');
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
});
