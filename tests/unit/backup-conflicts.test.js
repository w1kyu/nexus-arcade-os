import { describe, expect, it } from 'vitest';
import { createEventBus } from '../../src/kernel/bus.js';
import { createBackup } from '../../src/services/backup/backup.js';
import { JOBS_STORE_SCHEMA } from '../../src/services/scheduler/scheduler.js';
import { SETTINGS_STORE_SCHEMA } from '../../src/services/settings/settings.js';
import { appStoreSchema, createAppStorage } from '../../src/services/storage/app-storage.js';
import { KV_STORE_SCHEMA } from '../../src/services/storage/collections.js';
import { createIdbEngine } from '../../src/services/storage/engine-idb.js';
import { META_STORE_SCHEMA } from '../../src/services/storage/migrations.js';
import { QUARANTINE_STORE_SCHEMA } from '../../src/services/storage/quarantine.js';
import { createVfs, VFS_STORE_SCHEMA } from '../../src/services/vfs/vfs.js';

const notesManifest = {
  id: 'nexus.notes',
  storage: { version: 1, collections: { notes: {} } },
};
const schema = {
  ...META_STORE_SCHEMA,
  ...KV_STORE_SCHEMA,
  ...QUARANTINE_STORE_SCHEMA,
  ...SETTINGS_STORE_SCHEMA,
  ...VFS_STORE_SCHEMA,
  ...JOBS_STORE_SCHEMA,
  ...appStoreSchema(notesManifest),
};

async function makeProfile(engine, name) {
  const db = await engine.open(name, schema);
  const bus = createEventBus();
  const vfs = createVfs({ db, bus, user: 'ada' });
  await vfs.init();
  const storage = createAppStorage({ db, bus, manifest: notesManifest });
  const backup = createBackup({
    db,
    profile: () => ({ name: 'Ada', username: 'ada', accent: '#3ef0ff' }),
    nexusVersion: '1.0.0',
  });
  return { db, vfs, storage, backup };
}

describe('backup merge conflict detection & resolution', () => {
  it('inspectMerge identifies VFS path conflicts and record conflicts before restore', async () => {
    const engine = createIdbEngine();
    const src = await makeProfile(engine, 'src-db');
    await src.vfs.writeFile('/home/ada/Documents/shared.md', 'incoming version');
    await src.vfs.writeFile('/home/ada/Documents/only-src.md', 'new file');
    await src.storage.collection('notes').put({ id: 'n1', title: 'Incoming' });
    const { blob } = await src.backup.export();

    const dst = await makeProfile(engine, 'dst-db');
    await dst.vfs.writeFile('/home/ada/Documents/shared.md', 'local version');
    await dst.storage.collection('notes').put({ id: 'n1', title: 'Local' });

    const report = await dst.backup.inspectMerge(blob);
    expect(report.totalConflicts).toBeGreaterThan(0);
    expect(report.vfsConflicts.some((c) => c.path === '/home/ada/Documents/shared.md')).toBe(true);
    expect(report.recordConflicts).toBeGreaterThan(0);

    // Merge keeping existing
    await dst.backup.restore(blob, { mode: 'merge', conflictStrategy: 'keep' });
    expect(await dst.vfs.readText('/home/ada/Documents/shared.md')).toBe('local version');
    expect(await dst.vfs.readText('/home/ada/Documents/only-src.md')).toBe('new file');
    expect((await dst.storage.collection('notes').get('n1'))?.title).toBe('Local');

    // Merge overwriting conflicts
    await dst.backup.restore(blob, { mode: 'merge', conflictStrategy: 'overwrite' });
    expect(await dst.vfs.readText('/home/ada/Documents/shared.md')).toBe('incoming version');
    expect((await dst.storage.collection('notes').get('n1'))?.title).toBe('Incoming');
  });

  // Two profiles create their default folders with different ids. Nodes point at their parent
  // by id, so a merged node must point at the local folder, or no listing shows it.
  it.each(['keep', 'overwrite'])('merged files show up in folder listings (%s)', async (conflictStrategy) => {
    const engine = createIdbEngine();
    const src = await makeProfile(engine, `src-list-${conflictStrategy}`);
    await src.vfs.writeFile('/home/ada/Documents/shared.md', 'incoming version');
    await src.vfs.writeFile('/home/ada/Documents/only-src.md', 'new file');
    await src.vfs.writeFile('/home/ada/Documents/Deep/nested.md', 'deep', { createParents: true });
    const { blob } = await src.backup.export();

    const dst = await makeProfile(engine, `dst-list-${conflictStrategy}`);
    await dst.vfs.writeFile('/home/ada/Documents/shared.md', 'local version');
    await dst.vfs.writeFile('/home/ada/Documents/only-dst.md', 'mine');

    await dst.backup.restore(blob, { mode: 'merge', conflictStrategy });
    const names = (await dst.vfs.list('/home/ada/Documents')).map((n) => n.name).sort();
    expect(names).toEqual(['Deep', 'only-dst.md', 'only-src.md', 'shared.md']);
    expect((await dst.vfs.list('/home/ada/Documents/Deep')).map((n) => n.name)).toEqual(['nested.md']);
    expect(await dst.vfs.readText('/home/ada/Documents/only-src.md')).toBe('new file');
    expect(await dst.vfs.readText('/home/ada/Documents/only-dst.md')).toBe('mine');
    expect(await dst.vfs.readText('/home/ada/Documents/shared.md')).toBe(
      conflictStrategy === 'keep' ? 'local version' : 'incoming version',
    );
    expect((await dst.vfs.list('/home/ada')).map((n) => n.name)).toContain('Documents');
  });

  it('merging a backup of the same profile restores a deleted file in place', async () => {
    const engine = createIdbEngine();
    const p = await makeProfile(engine, 'same-profile');
    await p.vfs.writeFile('/home/ada/Documents/a.md', 'a');
    await p.vfs.writeFile('/home/ada/Documents/b.md', 'b');
    const { blob } = await p.backup.export();
    await p.vfs.trash('/home/ada/Documents/a.md');
    await p.vfs.rename('/home/ada/Documents/b.md', 'b2.md');

    await p.backup.restore(blob, { mode: 'merge', conflictStrategy: 'keep' });
    const names = (await p.vfs.list('/home/ada/Documents')).map((n) => n.name).sort();
    expect(names).toEqual(['a.md', 'b.md', 'b2.md']);
    expect(await p.vfs.readText('/home/ada/Documents/b2.md')).toBe('b');
    expect(await p.vfs.readText('/home/ada/Documents/b.md')).toBe('b');
  });
});
