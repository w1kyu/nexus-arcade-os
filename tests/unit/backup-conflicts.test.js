import { describe, expect, it } from 'vitest';
import { createEventBus } from '../../src/kernel/bus.js';
import { repairBestScores } from '../../src/services/achievements/repair-best-scores.js';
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
const vaultManifest = { id: 'nexus.vault', storage: { version: 1, collections: { config: {}, credentials: {} } } };
const schema = {
  ...META_STORE_SCHEMA,
  ...KV_STORE_SCHEMA,
  ...QUARANTINE_STORE_SCHEMA,
  ...SETTINGS_STORE_SCHEMA,
  ...VFS_STORE_SCHEMA,
  ...JOBS_STORE_SCHEMA,
  ...appStoreSchema(notesManifest),
  ...appStoreSchema(vaultManifest),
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
  it.each(/** @type {any[]} */ ([{ mode: 'replace' }, { mode: 'merge', conflictStrategy: 'overwrite' }]))(
    '%o: best scores from before their repair are repaired again',
    async (options) => {
      const engine = createIdbEngine();
      const old = await makeProfile(engine, `old-${options.mode}`);
      const here = await makeProfile(engine, `here-${options.mode}`);
      const stats = (bestScore) => ({ scope: 'system:xp', key: 'stats', value: { 'nexus.snake': { bestScore } } });
      const scores = { scope: 'nexus.snake', key: 'highscores_classic', value: [{ score: 300 }, { score: 100 }] };
      const best = async () => (await here.db.get('kv', ['system:xp', 'stats'])).value['nexus.snake'].bestScore;
      for (const record of [stats(400), scores]) await old.db.put('kv', record);
      await here.db.put('kv', stats(50));
      await repairBestScores(here.db);
      await here.backup.restore((await old.backup.export()).blob, options);
      await repairBestScores(here.db); // the next start
      expect(await best()).toBe(300);

      // A backup from after the repair is right as it is.
      await old.db.put('kv', stats(777));
      await old.db.put('kv', { scope: 'system:xp', key: 'bestScoreRepaired', value: true });
      await here.backup.restore((await old.backup.export()).blob, options);
      await repairBestScores(here.db);
      expect(await best()).toBe(777);
    },
  );

  it('overwrite: what is encrypted with another password here stays readable', async () => {
    const engine = createIdbEngine();
    const vault = async (name, password) => {
      const p = await makeProfile(engine, name);
      const put = (store, record) => p.db.put(`app:nexus.vault/${store}`, record);
      await put('config', { id: 'master', passwordHash: { salt: password } });
      await put('credentials', { id: 'both', title: name, encryptedPayload: { data: password } });
      await put('credentials', { id: name, title: name, encryptedPayload: { data: password } });
      return p;
    };
    const { blob } = await (await vault('vault-a', 'A')).backup.export();
    const other = await vault('vault-b', 'B');
    await other.backup.restore(blob, { mode: 'merge', conflictStrategy: 'overwrite' });
    expect(await other.db.get('app:nexus.vault/config', 'master')).toMatchObject({ passwordHash: { salt: 'B' } });
    const records = await other.db.getAll('app:nexus.vault/credentials');
    expect(records.map((r) => [r.id, r.title])).toEqual([
      ['both', 'vault-b'],
      ['vault-a', 'vault-a'],
      ['vault-b', 'vault-b'],
    ]);
    // The same password: a normal overwrite.
    const same = await makeProfile(engine, 'vault-c');
    await same.backup.restore(blob, { mode: 'replace' });
    await same.db.put('app:nexus.vault/credentials', { id: 'both', title: 'old', encryptedPayload: { data: 'A' } });
    await same.backup.restore(blob, { mode: 'merge', conflictStrategy: 'overwrite' });
    expect(await same.db.get('app:nexus.vault/credentials', 'both')).toMatchObject({ title: 'vault-a' });
  });

  it('overwrite: a backup without API keys does not replace the ones here', async () => {
    const engine = createIdbEngine();
    const withKey = async (name, apiKey) => {
      const p = await makeProfile(engine, name);
      const put = (key, value) => p.db.put('kv', { scope: 'system:ai', key, value });
      await put('device_key', apiKey);
      await put('profiles_config', { profiles: [{ id: 'x', apiKey }] });
      return p;
    };
    const source = await withKey('keys-a', 'A');
    const target = await withKey('keys-b', 'B');
    const key = async () =>
      (await target.db.get('kv', ['system:ai', 'profiles_config'])).value.profiles[0].apiKey +
      (await target.db.get('kv', ['system:ai', 'device_key'])).value;
    const merge = async (password) => {
      const { blob } = await source.backup.export({ password });
      await target.backup.restore(blob, { mode: 'merge', conflictStrategy: 'overwrite', password });
    };
    await merge();
    expect(await key()).toBe('BB');
    await merge('pw');
    expect(await key()).toBe('AA');
  });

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
