// @vitest-environment jsdom
// Phase 1 "done when": a test app can be registered, launched in a bare container, crash
// safely, store data, read/write VFS files, be found by search, and survive
// backup → wipe → restore. This boots the whole system (all services) in jsdom.
import { afterEach, describe, expect, it, vi } from 'vitest';
import testApp from '../../src/dev/test-app/manifest.js';
import { startSystem } from '../../src/kernel/system.js';
import { mainThreadBackend } from '../../src/services/search/backend.js';
import { profileDbName } from '../../src/services/profiles/profiles.js';
import { KV_STORE_SCHEMA } from '../../src/services/storage/collections.js';
import { createIdbEngine } from '../../src/services/storage/engine-idb.js';
import { createBareHost } from '../../src/shell/bare-host.js';

/** @type {Awaited<ReturnType<typeof startSystem>>[]} */
const running = [];
afterEach(async () => {
  for (const s of running.splice(0)) await s.stop();
  document.body.innerHTML = '';
});

async function boot({
  engine = createIdbEngine(),
  manifests = [testApp],
  languages = ['en'],
  whenLeader = (fn) => fn(),
} = {}) {
  const root = document.createElement('div');
  document.body.append(root);
  /** @type {any} */
  let system;
  const host = createBareHost({ root, system: () => system });
  system = await startSystem({
    edition: 'web',
    version: '0.1.0-test',
    dev: false,
    manifests,
    host,
    engine,
    whenLeader,
    searchBackend: mainThreadBackend(),
    languages,
    AudioContextImpl: null,
  });
  running.push(system);
  return { system, root, engine };
}

const { waitFor } = vi;
const click = (root, action) => root.querySelector(`[data-action="${action}"]`).click();
const text = (root, testid) => root.querySelector(`[data-testid="${testid}"]`)?.textContent;

describe('system boot', () => {
  it('starts with a default profile, home folders, theme and language', async () => {
    const { system } = await boot({ languages: ['de-DE'] });
    expect(system.profile).toMatchObject({ name: 'Benutzer', username: 'benutzer' });
    expect(await system.vfs.exists('/home/benutzer/Documents')).toBe(true);
    expect(system.registry.has('nexus.dev.test')).toBe(true);
    expect(document.documentElement.dataset.theme).toBe('nexus-hud');
    expect(document.documentElement.lang).toBe('de');
    expect(system.engine.kind).toBe('indexeddb');
    expect(system.logger.entries().some((e) => e.message.startsWith('Ready:'))).toBe(true);
  });

  it('reopens the same profile on the next start', async () => {
    const engine = createIdbEngine();
    const first = await boot({ engine });
    const id = first.system.profile.id;
    await first.system.stop();
    running.length = 0;
    const second = await boot({ engine });
    expect(second.system.profile.id).toBe(id);
    // The log survived the restart.
    expect(second.system.logger.entries().filter((e) => e.message.startsWith('Ready:')).length).toBe(2);
  });

  it('fires the reminders of every open profile, not only of the tab that came first', async () => {
    /** Two tabs share the browser's locks: a second request for a held name waits. */
    const held = new Set();
    vi.stubGlobal('navigator', {
      languages: ['en'],
      locks: {
        request(/** @type {string} */ name, /** @type {() => void} */ fn) {
          if (!held.has(name)) fn();
          held.add(name);
        },
      },
    });
    try {
      const one = await boot({ whenLeader: null });
      const other = await one.system.profiles.create({ name: 'Other' });
      await one.system.systemDb.put('system-kv', other.id, 'lastProfile');
      const two = await boot({ whenLeader: null });
      expect(two.system.profile.id).not.toBe(one.system.profile.id);
      await waitFor(() => expect([one, two].map((t) => t.system.scheduler.isLeader)).toEqual([true, true]));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('two tabs at the first start share one new profile', async () => {
    const engine = createIdbEngine();
    const [one, two] = await Promise.all([boot({ engine }), boot({ engine })]);
    expect(two.system.profile.id).toBe(one.system.profile.id);
    expect(await one.system.profiles.list()).toHaveLength(1);
  });

  it('keeps the log of each profile apart, and deletes it with the profile', async () => {
    const engine = createIdbEngine();
    const { system: one } = await boot({ engine });
    one.logger.log('info', 'test', 'secret of one');
    const other = await one.profiles.create({ name: 'Other' });
    await one.systemDb.put('system-kv', other.id, 'lastProfile');
    await one.logger.flush();
    const { system: two } = await boot({ engine });
    expect(two.profile.id).toBe(other.id);
    expect(two.logger.entries().map((e) => e.message)).not.toContain('secret of one');
    expect(JSON.stringify(await two.systemDb.get('log', one.profile.id))).toContain('secret of one');
    await two.profiles.remove(one.profile.id);
    await waitFor(async () => expect(await two.systemDb.get('log', one.profile.id)).toBeUndefined());
  });

  it('a tab that still has a deleted profile open does not bring its log back', async () => {
    const engine = createIdbEngine();
    const { system: one } = await boot({ engine });
    const other = await one.profiles.create({ name: 'Other' });
    await one.systemDb.put('system-kv', other.id, 'lastProfile');
    const { system: two } = await boot({ engine });
    await two.profiles.remove(one.profile.id);
    one.logger.log('info', 'test', 'secret of one');
    await one.logger.flush();
    expect(await two.systemDb.get('log', one.profile.id)).toBeUndefined();
  });

  it('the log that all profiles shared before goes to a profile that is alone, and to no other', async () => {
    const engine = createIdbEngine();
    const { system: one } = await boot({ engine });
    await one.systemDb.put('log', [{ level: 'info', source: 'test', message: 'old entry', t: 1 }], 'entries');
    const { system: alone } = await boot({ engine });
    expect(alone.logger.entries().map((e) => e.message)).toContain('old entry');
    const other = await one.profiles.create({ name: 'Other' });
    await one.systemDb.put('system-kv', other.id, 'lastProfile');
    const { system: shared } = await boot({ engine });
    expect(shared.profile.id).toBe(other.id);
    expect(shared.logger.entries().map((e) => e.message)).not.toContain('old entry');
  });

  it('a profile card carries the dock and the widgets, and an empty list keeps the layout', async () => {
    const engine = createIdbEngine();
    const { system } = await boot({ engine });
    const { profileCard } = system.systemApi('nexus.settings');
    const widget = { id: 'w', key: 'nexus.dev.test/w', x: 0, y: 0, w: 2, h: 2, workspace: 0, config: {} };
    const session = system.kv('system:shell');
    await session.set('session', { version: 1, pinned: ['nexus.dev.test'], widgets: [widget], recentApps: ['a'] });
    const card = await profileCard.exportCard();
    expect(card).toMatchObject({ dock: ['nexus.dev.test'], widgets: [widget] });

    await session.set('session', { version: 1, pinned: [], recentApps: ['a'] });
    expect(await profileCard.importCard({ ...card, dock: [...card.dock, 'not.installed'] })).toMatchObject({
      layoutChanged: true,
    });
    const applied = { version: 1, pinned: ['nexus.dev.test'], widgets: [widget], recentApps: ['a'] };
    expect(await session.get('session')).toEqual(applied);
    expect(await profileCard.importCard({ ...card, dock: [], widgets: [] })).toMatchObject({ layoutChanged: false });
    expect(await session.get('session')).toEqual(applied);
  });

  it('two tabs do not undo the changes of each other', async () => {
    const engine = createIdbEngine();
    const { system: one } = await boot({ engine });
    const { system: two } = await boot({ engine });
    const provider = { type: 'openai', baseUrl: 'http://localhost:1', enabled: false };
    await one.ai.saveProfile({ ...provider, id: 'mine', name: 'Mine', rawApiKey: 'k' });
    await one.notifications.mute('nexus.dev.test', true);
    await waitFor(() => expect(two.notifications.isMuted('nexus.dev.test')).toBe(true));
    await waitFor(async () => expect(await two.ai.getProfile('mine')).toBeTruthy());

    one.registry.setEnabled('nexus.dev.test', false);
    await waitFor(() => expect(two.registry.isEnabled('nexus.dev.test')).toBe(false));

    await two.ai.saveProfile({ ...provider, id: 'other', name: 'Other' });
    await two.notifications.mute('nexus.other', true);
    const { system: later } = await boot({ engine });
    expect(await later.ai.getProfile('mine')).toMatchObject({ apiKey: 'k' });
    expect(await later.ai.getProfile('other')).toBeTruthy();
    expect(later.notifications.isMuted('nexus.dev.test')).toBe(true);
  });
});

describe('the test app', () => {
  it('gives its own search results once it is turned on again', async () => {
    const engine = createIdbEngine();
    const app = { ...testApp, search: async () => ({ default: async () => [{ title: 'Own result', run() {} }] }) };
    const { system: first } = await boot({ engine, manifests: [app] });
    first.registry.setEnabled(app.id, false);
    const db = await engine.open(profileDbName(first.profile.id), KV_STORE_SCHEMA);
    await waitFor(async () => expect((await db.get('kv', ['system:apps', 'hidden']))?.value).toEqual([app.id]));

    const { system } = await boot({ engine, manifests: [app] });
    const found = async () => (await system.search.query('own')).map((r) => r.title);
    expect(await found()).not.toContain('Own result');
    system.registry.setEnabled(app.id, true);
    expect(await found()).toContain('Own result');
    system.registry.setEnabled(app.id, false);
    expect(await found()).not.toContain('Own result');
  });

  it('launches in a bare container, stores data, writes files and is found by search', async () => {
    const { system, root } = await boot();
    const id = await system.lifecycle.launch('nexus.dev.test');
    await waitFor(() => expect(text(root, 'devtest-title')).toBe('Kernel test app — Hello'));
    expect(text(root, 'devtest-count')).toBe('No items yet');

    click(root, 'add');
    await waitFor(() => expect(text(root, 'devtest-count')).toBe('1 item'));
    const path = '/home/user/Documents/kernel-test-1.nexustest';
    expect(await system.vfs.readFile(path)).toBe('Item 1');
    // The app shows the item before it unlocks the achievement.
    await waitFor(() => expect(system.achievements.level().xp).toBe(25));

    // Found by search: its file (indexed by name), its provider result, and the app itself.
    await waitFor(async () => {
      expect((await system.search.query('kernel-test-1')).map((r) => r.id)).toContain(`file:${path}`);
    });
    expect((await system.search.query('item 1')).map((r) => [r.title, r.app])).toContainEqual([
      'Item 1',
      'nexus.dev.test',
    ]);
    expect((await system.search.query('kernel test')).map((r) => r.id)).toContain('app:nexus.dev.test');

    // Commands declared in the manifest run the module's handler (headless ctx).
    expect(await system.commands.execute('devtest.ping')).toBe('pong');
    // Intents: the app handles its own file type.
    expect(system.intents.openersFor(path).map((m) => m.id)).toEqual(['nexus.dev.test']);

    await system.lifecycle.close(id);
    expect(root.querySelector('[data-instance]')).toBeNull();
  });

  it('crashes safely, shows the crash view, logs a report, and restarts', async () => {
    const { system, root } = await boot();
    await system.lifecycle.launch('nexus.dev.test');
    await waitFor(() => expect(text(root, 'devtest-title')).toBeTruthy());
    click(root, 'crash');
    const alert = root.querySelector('[role="alert"]');
    expect(alert.textContent).toContain('Kernel Test stopped working');
    expect(alert.querySelector('pre').textContent).toContain('Deliberate crash from the kernel test app');
    expect(system.lifecycle.list()[0].state).toBe('crashed');
    expect(system.logger.entries({ minLevel: 'error' }).some((e) => e.source === 'app:nexus.dev.test')).toBe(true);

    alert.querySelector('[data-action="restart"]').click();
    await waitFor(() => expect(text(root, 'devtest-title')).toBe('Kernel test app — Hello'));
    await waitFor(() =>
      expect(system.lifecycle.list().map((i) => [i.id, i.state])).toEqual([['nexus.dev.test#2', 'running']]),
    );

    // Async errors in guarded handlers crash too, and the OS keeps running.
    click(root, 'crash-async');
    await waitFor(() => expect(system.lifecycle.list()[0].state).toBe('crashed'));
    expect(await system.vfs.exists('/home/user')).toBe(true);
  });

  it('follows language switches live', async () => {
    const { system, root } = await boot();
    await system.lifecycle.launch('nexus.dev.test');
    await waitFor(() => expect(text(root, 'devtest-count')).toBe('No items yet'));
    await system.settings.set('system', 'language', 'de');
    await waitFor(() => expect(text(root, 'devtest-count')).toBe('Noch keine Einträge'));
    expect(document.documentElement.lang).toBe('de');
  });

  it('survives backup → wipe → restore', async () => {
    const engine = createIdbEngine();
    const first = await boot({ engine });
    await first.system.lifecycle.launch('nexus.dev.test');
    await waitFor(() => expect(text(first.root, 'devtest-count')).toBe('No items yet'));
    click(first.root, 'add');
    await waitFor(() => expect(text(first.root, 'devtest-count')).toBe('1 item'));
    await waitFor(() => expect(first.system.achievements.level().xp).toBe(25));
    const { blob } = await first.system.backup.export({ password: 'pw' });
    const profileId = first.system.profile.id;
    await first.system.stop();
    running.length = 0;

    await engine.deleteDatabase(profileDbName(profileId));
    const wiped = await boot({ engine });
    expect(wiped.system.profile.id).toBe(profileId);
    expect(await wiped.system.vfs.exists('/home/user/Documents/kernel-test-1.nexustest')).toBe(false);
    await wiped.system.backup.restore(blob, { mode: 'replace', password: 'pw' });
    await wiped.system.stop();
    running.length = 0;

    // "Reload": boot again, migrations run on the restored data.
    const restored = await boot({ engine });
    expect(restored.system.migrationResults).toEqual([
      expect.objectContaining({ scope: 'nexus.dev.test', status: 'ok' }),
    ]);
    expect(await restored.system.vfs.readFile('/home/user/Documents/kernel-test-1.nexustest')).toBe('Item 1');
    await restored.system.lifecycle.launch('nexus.dev.test');
    await waitFor(() => expect(text(restored.root, 'devtest-count')).toBe('1 item'));
    expect(restored.system.achievements.level().xp).toBe(25);
  }, 30_000);

  it('a backup of a profile with another user name brings its home folder with it', async () => {
    const engine = createIdbEngine();
    const first = await boot({ engine });
    await first.system.vfs.writeFile('/home/user/Documents/a.txt', 'A');
    const { blob } = await first.system.backup.export();
    await first.system.stop();
    for (const name of await engine.databases()) await engine.deleteDatabase(name);
    const second = await boot({ engine, languages: ['de-DE'] });
    expect(second.system.vfs.home).toBe('/home/benutzer');
    await second.system.backup.restore(blob, { mode: 'replace' });
    await second.system.systemDb.put('profiles', { ...second.system.profile, demo: true });
    await second.system.stop();
    running.length = 0;

    const { system } = await boot({ engine, languages: ['de-DE'] });
    expect(system.vfs.home).toBe('/home/user');
    expect(await system.vfs.readFile('/home/user/Documents/a.txt')).toBe('A');
    expect(await system.vfs.exists('/home/benutzer')).toBe(false);
    expect(system.systemApi('nexus.settings').info().profile.username).toBe('user');
    const again = await system.backup.export();
    expect(again.manifest.profile.username).toBe('user');
    // The demo files are only for a new demo profile.
    expect(await system.kv('system:profile-meta').get('isDemo')).toBeUndefined();
  });

  it('saves nothing of the old data after a restore that replaces everything', async () => {
    const { system } = await boot();
    const { backup } = system.systemApi('nexus.settings');
    await system.kv('t').set('who', 'backup');
    const { blob } = await system.backup.export();
    await system.kv('t').set('who', 'old');

    // A restore that fails lets the writes go on.
    const failed = expect(backup.restore(new Blob(['x']), { mode: 'replace' })).rejects.toThrow();
    const during = system.kv('t').set('during', 1);
    await failed;
    await during;
    expect(await system.kv('t').get('during')).toBe(1);

    await backup.restore(blob, { mode: 'replace' });
    const late = vi.fn();
    void system.kv('t').set('who', 'old').then(late);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(await system.kv('t').get('who')).toBe('backup');
    expect(late).not.toHaveBeenCalled();
    expect(await system.kv('nexus.settings').get('restored')).toMatchObject({ skipped: 0 });
  });

  it('a restore stays a success when only the note about it for Settings cannot be saved', async () => {
    const idb = createIdbEngine();
    const open = async (/** @type {Parameters<typeof idb.open>} */ ...args) => {
      const db = await idb.open(...args);
      const put = async (/** @type {any[]} */ ...args) => {
        if (args[1]?.key === 'restored') throw new DOMException('full', 'QuotaExceededError');
        return /** @type {any} */ (db).put(...args);
      };
      return { ...db, put };
    };
    const { system } = await boot({ engine: /** @type {any} */ ({ ...idb, open }) });
    await system.kv('t').set('who', 'backup');
    const { blob } = await system.backup.export();
    const { backup } = system.systemApi('nexus.settings');
    await expect(backup.restore(blob, { mode: 'replace' })).resolves.toMatchObject({ skipped: 0 });
    void system.kv('t').set('who', 'old');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(await system.kv('t').get('who')).toBe('backup');
  });

  it('“Clear caches” keeps the files of this version and of the one that open tabs may still run', async () => {
    const names = new Set(['workbox-precache-v2', 'nexus-previous-version', 'old-runtime']);
    vi.stubGlobal('caches', { keys: async () => [...names], delete: async (name) => names.delete(name) });
    const { system } = await boot();
    const { storage } = system.systemApi('nexus.settings');
    expect(await storage.clearCaches().finally(() => vi.unstubAllGlobals())).toBe(1);
    expect([...names]).toEqual(['workbox-precache-v2', 'nexus-previous-version']);
  });

  it('does not restore while another tab has the profile open', async () => {
    const { system } = await boot();
    const { blob } = await system.backup.export();
    await system.kv('t').set('who', 'here');
    const lock = { name: `nexus-scheduler:${profileDbName(system.profile.id)}` };
    vi.stubGlobal('navigator', { locks: { query: async () => ({ held: [lock], pending: [lock] }) } });
    const restore = system.systemApi('nexus.settings').backup.restore(blob, { mode: 'replace' });
    await expect(restore.finally(() => vi.unstubAllGlobals())).rejects.toMatchObject({ name: 'OtherTabError' });
    expect(await system.kv('t').get('who')).toBe('here');
  });

  it('opens data from a newer version read-only, with a notice', async () => {
    const engine = createIdbEngine();
    const first = await boot({ engine });
    const db = await engine.open(profileDbName(first.system.profile.id), { meta: { keyPath: 'id' } });
    await db.put('meta', { id: 'schema:nexus.dev.test', version: 9 });
    await first.system.stop();
    running.length = 0;

    const second = await boot({ engine });
    expect(second.system.migrationResults[0]).toMatchObject({ status: 'newer', version: 9 });
    const history = await second.system.notifications.history();
    expect(history.map((h) => h.title)).toContain('Kernel Test has data from a newer Nexus');
    await second.system.lifecycle.launch('nexus.dev.test');
    await waitFor(() => expect(text(second.root, 'devtest-count')).toBe('No items yet'));
    click(second.root, 'add');
    await waitFor(() => expect(second.system.lifecycle.list()[0].state).toBe('crashed'));
    expect(second.root.querySelector('[role="alert"] pre').textContent).toMatch(/read-only/);
  });
});
