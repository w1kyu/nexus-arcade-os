import { inflateSync, strFromU8, strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { createEventBus } from '../../src/kernel/bus.js';
import { createLogger } from '../../src/kernel/logger.js';
import { createAi } from '../../src/services/ai/ai.js';
import { BACKUP_FORMAT, createBackup, InvalidBackupError, USERNAME_KEY } from '../../src/services/backup/backup.js';
import { unzip } from '../../src/services/backup/unzip.js';
import { WrongPasswordError } from '../../src/services/crypto.js';
import { JOBS_STORE_SCHEMA } from '../../src/services/scheduler/scheduler.js';
import { createSettings, SETTINGS_STORE_SCHEMA } from '../../src/services/settings/settings.js';
import { SYSTEM_SETTINGS } from '../../src/services/settings/system-settings.js';
import { appStoreSchema, createAppStorage } from '../../src/services/storage/app-storage.js';
import { createKeyValue, KV_STORE_SCHEMA } from '../../src/services/storage/collections.js';
import { createIdbEngine } from '../../src/services/storage/engine-idb.js';
import { META_STORE_SCHEMA } from '../../src/services/storage/migrations.js';
import { QUARANTINE_STORE_SCHEMA } from '../../src/services/storage/quarantine.js';
import { createVfs, VFS_STORE_SCHEMA } from '../../src/services/vfs/vfs.js';

const notesManifest = {
  id: 'nexus.notes',
  storage: { version: 1, collections: { notes: { indexes: { tags: { keyPath: 'tags', multiEntry: true } } } } },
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
const FAST = { iterations: 1000 };
const profile = () => ({ name: 'Ada', username: 'ada', accent: '#3ef0ff' });

async function openProfile(engine, name = 'nexus-profile-p1', username = 'ada') {
  const db = await engine.open(name, schema);
  const bus = createEventBus();
  const vfs = createVfs({ db, bus, user: username });
  const settings = createSettings({ db, bus, log: createLogger().child('s') });
  settings.register('system', SYSTEM_SETTINGS);
  await settings.load();
  const backup = createBackup({
    db,
    profile: () => ({ ...profile(), username }),
    nexusVersion: '0.1.0',
    cryptoOptions: FAST,
    now: () => new Date('2026-10-15T12:00:00Z'),
  });
  return { db, bus, vfs, settings, backup };
}

async function populate({ db, bus, vfs, settings }) {
  await vfs.init();
  await vfs.writeFile('/home/ada/Documents/notes.md', '# Grüße\nmilk, eggs', { tags: ['home'] });
  await vfs.writeFile('/home/ada/Pictures/pixel.png', new Uint8Array([137, 80, 78, 71, 0, 255]), { mime: 'image/png' });
  await vfs.trash('/home/ada/Pictures/pixel.png');
  const storage = createAppStorage({ db, bus, manifest: notesManifest });
  await storage
    .collection('notes')
    .put({ id: 'n1', title: 'Hello', tags: ['a', 'b'], when: new Date(Date.UTC(2026, 0, 1)) });
  await storage.kv.set('lastOpened', { id: 'n1', scroll: 120.5 });
  await settings.set('system', 'theme', 'matrix');
  await db.put('jobs', {
    id: 'j1',
    app: 'nexus.tasks',
    title: 'Call',
    at: 5,
    nextAt: 10,
    kind: 'reminder',
    createdAt: 1,
  });
  await db.put('meta', { id: 'schema:nexus.notes', version: 1 });
}

/** Every store as comparable data (Blobs → bytes). */
async function dump(db) {
  const out = {};
  for (const store of db.storeNames().sort()) {
    const rows = [];
    await db.iterate(store, undefined, (value, _k, key) => void rows.push([key, value]));
    for (const row of rows) {
      if (row[1] instanceof Blob) row[1] = { blob: [...new Uint8Array(await row[1].arrayBuffer())], type: row[1].type };
    }
    out[store] = rows;
  }
  return out;
}

/** What a 'replace' leaves: the data of the backup and the user name its home folder belongs to. */
const withUsername = (data, value = 'ada') => {
  const [scope, key] = USERNAME_KEY;
  return { ...data, kv: [...data.kv, [[scope, key], { scope, key, value }]] };
};

describe('backup', () => {
  it('is one moment in time: a change during the export is not half in it', async () => {
    const engine = createIdbEngine();
    const { db, backup } = await openProfile(engine, 'nexus-profile-moment');
    await db.put('meta', { id: 'pair', n: 1 });
    await db.put('kv', { scope: 'x', key: 'pair', n: 1 });
    let change;
    const { blob } = await backup.export({
      // After the first store the user changes both records.
      onProgress: () =>
        (change ??= db.transaction(['meta', 'kv'], 'readwrite', async (tx) => {
          await tx.put('meta', { id: 'pair', n: 2 });
          await tx.put('kv', { scope: 'x', key: 'pair', n: 2 });
        })),
    });
    await change;
    const target = await openProfile(engine, 'nexus-profile-moment-2');
    await target.backup.restore(blob, { mode: 'replace' });
    const restored = [(await target.db.get('meta', 'pair')).n, (await target.db.get('kv', ['x', 'pair'])).n];
    expect(restored).toEqual([1, 1]);
  });

  it('round-trips a whole profile: backup → wipe → restore → identical data', async () => {
    const engine = createIdbEngine();
    const original = await openProfile(engine);
    await populate(original);
    const before = await dump(original.db);

    const { blob, filename, manifest } = await original.backup.export();
    expect(filename).toBe('nexus-ada-2026-10-15.nexus-backup');
    expect(manifest).toMatchObject({ format: BACKUP_FORMAT, formatVersion: 1, nexusVersion: '0.1.0', blobs: 1 });
    expect(manifest.stores['vfs-nodes']).toBeGreaterThan(10);
    expect(manifest.stores.quarantine).toBeUndefined();
    expect(manifest.includesLog).toBeUndefined();

    original.db.close();
    await engine.deleteDatabase('nexus-profile-p1');
    const fresh = await openProfile(engine);
    expect((await dump(fresh.db))['vfs-nodes']).toEqual([]);

    const result = await fresh.backup.restore(blob, { mode: 'replace' });
    expect(result.skipped).toBe(0);
    expect(result.unknownStores).toEqual([]);
    expect(await dump(fresh.db)).toEqual(withUsername(before));

    // The restored data is usable through the services.
    expect(await fresh.vfs.readFile('/home/ada/Documents/notes.md')).toBe('# Grüße\nmilk, eggs');
    const [trashed] = await fresh.vfs.listTrash();
    expect((await fresh.vfs.restore(trashed.path)).path).toBe('/home/ada/Pictures/pixel.png');
  });

  it('encrypts with a password and refuses wrong passwords', async () => {
    const engine = createIdbEngine();
    const p = await openProfile(engine);
    await populate(p);
    const before = await dump(p.db);
    const { blob } = await p.backup.export({ password: 'correct horse' });
    expect(await blob.text()).not.toContain('Grüße');

    expect(await p.backup.inspect(blob)).toMatchObject({ encrypted: true, needsPassword: true, manifest: null });
    await expect(p.backup.inspect(blob, 'wrong')).rejects.toBeInstanceOf(WrongPasswordError);
    const preview = await p.backup.inspect(blob, 'correct horse');
    expect(preview.manifest.profile.name).toBe('Ada');
    await expect(p.backup.restore(blob, { mode: 'replace' })).rejects.toThrow(/encrypted/);

    await p.vfs.writeFile('/home/ada/Desktop/after-backup.txt', 'x');
    await p.backup.restore(blob, { mode: 'replace', password: 'correct horse' });
    expect(await dump(p.db)).toEqual(withUsername(before));
  });

  it('notices a changed byte in a backup without a password, and changes nothing', async () => {
    const engine = createIdbEngine();
    const p = await openProfile(engine);
    await populate(p);
    const before = await dump(p.db);
    const bytes = new Uint8Array(await (await p.backup.export()).blob.arrayBuffer());
    // The picture is stored as it is: change its first byte.
    const at = bytes.findIndex((_, i) => [137, 80, 78, 71, 0, 255].every((b, n) => bytes[i + n] === b));
    expect(at).toBeGreaterThan(0);
    bytes[at] ^= 1;
    const broken = new Blob([bytes]);
    await expect(p.backup.inspect(broken)).rejects.toMatchObject({ name: 'InvalidBackupError', code: 'damaged' });
    await expect(p.backup.restore(broken, { mode: 'replace' })).rejects.toBeInstanceOf(InvalidBackupError);
    expect(await dump(p.db)).toEqual(before);
  });

  it('reads more files than the entry count of a zip can hold', () => {
    const count = 65_600;
    const zip = zipSync(Object.fromEntries(Array.from({ length: count }, (_, i) => [`blobs/${i}`, strToU8(`${i}`)])));
    const files = unzip(zip, (data) => inflateSync(data));
    expect(Object.keys(files)).toHaveLength(count);
    expect(strFromU8(files['blobs/65599'])).toBe('65599');
  });

  it('merge: moves the paths of another user name to the home folder here', async () => {
    const engine = createIdbEngine();
    const source = await openProfile(engine, 'source');
    await populate(source);
    await source.vfs.writeFile('/home/ada/Documents/link.txt', '/home/ada/Documents/notes.md');
    const put = (key, value) => source.db.put('kv', { scope: 'nexus.edit', key, value });
    await put('/home/ada/a.txt', { '/home/ada/a.txt': ['/home/ada', '/home/adam/b.txt', 'see /home/ada/a.txt'] });
    await put('wallpaper', 'image:/home/ada/Pictures/sea.png');
    await put('odd', new Map([['/home/ada/x', new Date(5)]]));
    const { blob } = await source.backup.export();

    const target = await openProfile(engine, 'target', 'bob');
    await target.vfs.init();
    await target.vfs.writeFile('/home/bob/Documents/link.txt', 'mine');
    const { vfsConflicts } = await target.backup.inspectMerge(blob);
    expect(vfsConflicts.map((c) => c.path)).toEqual(['/home/bob/Documents/link.txt']);
    await target.backup.restore(blob, { mode: 'merge', conflictStrategy: 'overwrite' });

    expect(await target.vfs.readFile('/home/bob/Documents/notes.md')).toBe('# Grüße\nmilk, eggs');
    // The text of a file stays as it is.
    expect(await target.vfs.readFile('/home/bob/Documents/link.txt')).toBe('/home/ada/Documents/notes.md');
    expect(await target.vfs.exists('/home/ada')).toBe(false);
    expect((await target.vfs.stat('/home/bob')).name).toBe('bob');
    const [trashed] = await target.vfs.listTrash();
    expect((await target.vfs.restore(trashed.path)).path).toBe('/home/bob/Pictures/pixel.png');
    const kv = createKeyValue({ db: target.db, scope: 'nexus.edit', bus: target.bus });
    expect(await kv.entries()).toEqual({
      '/home/bob/a.txt': { '/home/bob/a.txt': ['/home/bob', '/home/adam/b.txt', 'see /home/ada/a.txt'] },
      wallpaper: 'image:/home/bob/Pictures/sea.png',
      odd: new Map([['/home/bob/x', new Date(5)]]),
    });
  });

  it('merge: this profile keeps its own user name', async () => {
    const engine = createIdbEngine();
    const source = await openProfile(engine, 'source');
    await populate(source);
    const [scope, key] = USERNAME_KEY;
    await source.db.put('kv', { scope, key, value: 'ada' });
    const { blob } = await source.backup.export();
    const target = await openProfile(engine, 'target', 'bob');
    await target.vfs.init();
    await target.backup.restore(blob, { mode: 'merge' });
    expect(await target.db.get('kv', USERNAME_KEY)).toBeUndefined();
  });

  it.each(/** @type {const} */ (['replace', 'merge']))('%s: a failure half way changes nothing', async (mode) => {
    const engine = createIdbEngine();
    const source = await openProfile(engine, 'source');
    await populate(source);
    const { blob } = await source.backup.export();
    const target = await openProfile(engine, 'target');
    await target.vfs.init();
    await target.vfs.writeFile('/home/ada/Desktop/mine.txt', 'keep me');
    const before = await dump(target.db);
    const full = (ops) => ({
      ...ops,
      put: async (store, ...rest) => {
        if (store === 'settings') throw new DOMException('Disk full', 'QuotaExceededError');
        return ops.put(store, ...rest);
      },
    });
    const { db } = target;
    const backup = createBackup({
      db: { ...full(db), transaction: (stores, m, fn) => db.transaction(stores, m, (tx) => fn(full(tx))) },
      profile,
      nexusVersion: '0.1.0',
    });
    await expect(backup.restore(blob, { mode })).rejects.toMatchObject({ name: 'QuotaExceededError' });
    expect(await dump(db)).toEqual(before);
  });

  it('merges, skipping records that would clash', async () => {
    const engine = createIdbEngine();
    const source = await openProfile(engine, 'source');
    await populate(source);
    const { blob } = await source.backup.export();

    const target = await openProfile(engine, 'target');
    await target.vfs.init(); // same default folders, different node ids → path clashes
    await target.vfs.writeFile('/home/ada/Desktop/mine.txt', 'keep me');
    const result = await target.backup.restore(blob, { mode: 'merge' });
    expect(result.skipped).toBeGreaterThan(0);
    expect(result.restored['app:nexus.notes/notes']).toBe(1);
    expect(await target.vfs.readFile('/home/ada/Desktop/mine.txt')).toBe('keep me');
    expect(target.settings).toBeDefined();
  });

  it.each(/** @type {const} */ (['keep', 'overwrite']))(
    'merge (%s): a folder that meets a local file is skipped with everything in it',
    async (conflictStrategy) => {
      const engine = createIdbEngine();
      const source = await openProfile(engine, 'source');
      await source.vfs.init();
      await source.vfs.mkdir('/home/ada/Documents/work');
      await source.vfs.mkdir('/home/ada/Documents/work/deep');
      await source.vfs.writeFile('/home/ada/Documents/work/a.txt', 'a');
      await source.vfs.writeFile('/home/ada/Documents/work/deep/b.txt', 'b');
      await source.vfs.writeFile('/home/ada/Documents/ok.txt', 'ok');
      const { blob } = await source.backup.export();

      const target = await openProfile(engine, 'target');
      await target.vfs.init();
      const baseline = await target.backup.restore(blob, { mode: 'merge', conflictStrategy: 'keep' });
      const fresh = await openProfile(engine, 'fresh');
      await fresh.vfs.init();
      await fresh.vfs.writeFile('/home/ada/Documents/work', 'my local file');
      const result = await fresh.backup.restore(blob, { mode: 'merge', conflictStrategy });

      expect(await fresh.vfs.readFile('/home/ada/Documents/work')).toBe('my local file');
      expect(await fresh.vfs.readFile('/home/ada/Documents/ok.txt')).toBe('ok');
      const { 'vfs-nodes': nodes, 'vfs-content': content } = await dump(fresh.db);
      expect(nodes.filter(([, n]) => n.path.startsWith('/home/ada/Documents/work/'))).toEqual([]);
      const ids = new Set(nodes.map(([, n]) => n.id));
      expect(content.filter(([key]) => !ids.has(key))).toEqual([]);
      // work, work/deep, a.txt and b.txt: four more than a merge without the clash.
      if (conflictStrategy === 'keep') expect(result.skipped).toBe(baseline.skipped + 4);
    },
  );

  it('merge: a node whose parent is a file in the backup is skipped', async () => {
    const engine = createIdbEngine();
    const source = await openProfile(engine, 'source');
    await source.vfs.init();
    await source.vfs.writeFile('/home/ada/Documents/work', 'a file');
    const file = await source.vfs.stat('/home/ada/Documents/work');
    // What a merge before the fix above left behind.
    await source.db.put('vfs-nodes', {
      ...file,
      id: 'lost',
      parent: file.id,
      name: 'a.txt',
      path: `${file.path}/a.txt`,
    });
    await source.db.put('vfs-content', 'lost text', 'lost');
    const { blob } = await source.backup.export();
    const target = await openProfile(engine, 'target');
    await target.vfs.init();
    await target.backup.restore(blob, { mode: 'merge' });
    expect(await target.vfs.readFile('/home/ada/Documents/work')).toBe('a file');
    const { 'vfs-nodes': nodes, 'vfs-content': content } = await dump(target.db);
    expect(nodes.filter(([, n]) => n.path.endsWith('/a.txt'))).toEqual([]);
    expect(content.filter(([key]) => key === 'lost')).toEqual([]);
  });

  it('merge: a file that meets a local folder is skipped and the folder keeps its files', async () => {
    const engine = createIdbEngine();
    const source = await openProfile(engine, 'source');
    await source.vfs.init();
    await source.vfs.writeFile('/home/ada/Documents/work', 'a file here');
    const { blob } = await source.backup.export();
    const target = await openProfile(engine, 'target');
    await target.vfs.init();
    await target.vfs.mkdir('/home/ada/Documents/work');
    await target.vfs.writeFile('/home/ada/Documents/work/mine.txt', 'mine');
    await target.backup.restore(blob, { mode: 'merge', conflictStrategy: 'overwrite' });
    expect((await target.vfs.list('/home/ada/Documents/work')).map((n) => n.name)).toEqual(['mine.txt']);
    expect(await target.vfs.readFile('/home/ada/Documents/work/mine.txt')).toBe('mine');
  });

  it('holds the AI API keys only with a password', async () => {
    const engine = createIdbEngine();
    const { db, bus, backup } = await openProfile(engine);
    const store = createKeyValue({ db, scope: 'system:ai', bus });
    const ai = createAi({ bus, store });
    await ai.load();
    await ai.saveProfile({ id: 'mine', name: 'Mine', type: 'openai', baseUrl: 'http://ai', rawApiKey: 'sk-secret' });
    const restored = async (options) => {
      const target = await openProfile(engine, `target-${options.password}`);
      await target.backup.restore((await backup.export(options)).blob, { mode: 'replace', ...options });
      return createKeyValue({ db: target.db, scope: 'system:ai', bus: target.bus }).entries();
    };
    const open = await restored({});
    expect(open.device_key).toBeUndefined();
    expect(open.profiles_config.profiles.at(-1)).toMatchObject({ id: 'mine', baseUrl: 'http://ai', apiKey: '' });
    const locked = await restored({ password: 'pw' });
    expect(locked).toEqual(await store.entries());
  });

  it('reports stores this version does not know', async () => {
    const engine = createIdbEngine();
    const newer = await engine.open('newer', { ...schema, 'app:future.app/items': { keyPath: 'id' } });
    await newer.put('app:future.app/items', { id: 'x' });
    const backup = createBackup({ db: newer, profile, nexusVersion: '9.0.0' });
    const { blob } = await backup.export();
    const current = await openProfile(engine, 'current');
    expect((await current.backup.inspect(blob)).unknownStores).toEqual(['app:future.app/items']);
    const result = await current.backup.restore(blob, { mode: 'replace' });
    expect(result.unknownStores).toEqual(['app:future.app/items']);
  });

  it('rejects files that are not backups', async () => {
    const { backup } = await openProfile(createIdbEngine());
    await expect(backup.inspect(new Blob(['hello']))).rejects.toBeInstanceOf(InvalidBackupError);
    await expect(backup.inspect(new Blob(['{"format":"other"}']))).rejects.toBeInstanceOf(InvalidBackupError);
    const { zipSync, strToU8 } = await import('fflate');
    const future = zipSync({
      'nexus-backup.json': strToU8(JSON.stringify({ format: BACKUP_FORMAT, formatVersion: 99, stores: {} })),
    });
    await expect(backup.inspect(new Blob([future]))).rejects.toThrow(/newer Nexus/);
  });
});
