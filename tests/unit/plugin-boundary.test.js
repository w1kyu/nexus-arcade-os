// @vitest-environment jsdom
// What a plugin can do must match the permissions the user gave it.
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startSystem } from '../../src/kernel/system.js';
import { createPluginRpcHandler } from '../../src/services/plugins/sandbox.js';
import { mainThreadBackend } from '../../src/services/search/backend.js';
import { createIdbEngine } from '../../src/services/storage/engine-idb.js';
import { createBareHost } from '../../src/shell/bare-host.js';
import { createWidgetHost } from '../../src/shell/widgets/host.js';
import { testManifest } from '../helpers/manifests.js';

const ID = 'community.demo';

let system;
afterEach(async () => {
  await system?.stop();
  system = undefined;
  document.body.innerHTML = '';
});

async function boot({ engine = createIdbEngine(), manifests = [testManifest()] } = {}) {
  const root = document.createElement('div');
  document.body.append(root);
  system = await startSystem({
    edition: 'web',
    version: '0.0.0-test',
    dev: false,
    manifests,
    host: createBareHost({ root, system: () => system }),
    engine,
    whenLeader: (fn) => fn(),
    searchBackend: mainThreadBackend(),
    languages: ['en'],
    AudioContextImpl: null,
  });
  return system;
}

const pluginFile = (manifest = {}) =>
  new Blob([
    JSON.stringify({
      manifest: { id: ID, name: 'Demo', version: '1.0.0', ...manifest },
      code: 'export function mount() {}',
    }),
  ]);

const install = (manifest) => system.plugins.installFromFile(pluginFile(manifest), 'demo.nexus-plugin');

/** The calls a plugin makes from its sandbox, on the real services. */
const rpcFor = (deps = {}) =>
  createPluginRpcHandler({
    ...system,
    pluginId: ID,
    kv: system.kv(`plugin:${ID}`),
    dialogs: { alert: vi.fn(), confirm: vi.fn(), prompt: vi.fn() },
    ...deps,
  });

/** Installs the plugin and starts its command: `send` posts messages as its sandbox does, `end` ends the command. */
async function runCommand() {
  await install({ commands: [{ id: 'demo.slow', title: 'Slow' }] });
  const run = system.commands.execute('demo.slow').catch(() => {});
  const iframe = await vi.waitFor(() => {
    const el = document.querySelector('iframe[sandbox]');
    if (!el) throw new Error('not started');
    return /** @type {HTMLIFrameElement} */ (el);
  });
  const channelId = /[0-9a-f]{8}-[0-9a-f-]{27}/.exec(iframe.srcdoc)?.[0];
  const send = (data) =>
    window.dispatchEvent(
      new MessageEvent('message', {
        source: iframe.contentWindow,
        data: { __nexusPlugin: true, channelId, ...data },
      }),
    );
  return {
    send,
    end: () => {
      send({ type: 'headless-done' });
      return run;
    },
  };
}

/** Answers permission questions; `asked` lists them. */
function answer(granted) {
  const asked = [];
  system.permissions.setAsk(async (_app, permission) => {
    asked.push(permission);
    return typeof granted === 'function' ? granted(permission) : granted;
  });
  return asked;
}

describe('commands from a plugin', () => {
  const deleteAll = vi.fn();
  const opened = vi.fn();
  async function start(permissions) {
    await boot();
    system.commands.register({ id: 'notes.deleteAll', title: 'x', source: 'nexus.notes', run: deleteAll });
    system.commands.register({ id: 'notes.open', title: 'x', source: 'nexus.notes', run: opened });
    system.commands.register({ id: 'shell.launchApp', title: 'x', run: opened });
    await install({ permissions, commands: [{ id: 'demo.hello', title: 'Hello' }] });
    deleteAll.mockClear();
    opened.mockClear();
  }

  it('needs the declared permission for a command of another app', async () => {
    await start([]);
    const asked = answer(true);
    await expect(rpcFor()('commands.execute', ['notes.deleteAll'])).rejects.toThrow(/"commands" permission/);
    await expect(rpcFor()('commands.execute', ['system.toggleDnd'])).rejects.toThrow(/"commands" permission/);
    expect(deleteAll).not.toHaveBeenCalled();
    expect(asked).toEqual([]);
  });

  it('asks the user once, and a denied or revoked permission stops the command', async () => {
    await start(['commands']);
    answer(false);
    await expect(rpcFor()('commands.execute', ['notes.deleteAll'])).rejects.toThrow(/"commands" permission/);
    await system.permissions.revoke(ID, 'commands');
    const asked = answer(true);
    await rpcFor()('commands.execute', ['notes.deleteAll', { all: true }]);
    await rpcFor()('commands.execute', ['notes.deleteAll']);
    expect(deleteAll).toHaveBeenCalledTimes(2);
    expect(asked).toEqual(['commands']);
    await expect(rpcFor()('commands.execute', ['dev.debug'])).rejects.toThrow(/cannot run/);
  });

  it('opens an app and runs its own commands without a permission', async () => {
    await start([]);
    const asked = answer(false);
    await rpcFor()('commands.execute', ['notes.open']);
    await rpcFor()('commands.execute', ['shell.launchApp', { appId: 'nexus.notes' }]);
    expect(opened).toHaveBeenCalledTimes(2);
    // With arguments the app would act on them, e.g. send a text to the AI.
    await expect(rpcFor()('commands.execute', ['notes.open', { text: 'x' }])).rejects.toThrow(/permission/);
    await expect(
      rpcFor()('commands.execute', ['shell.launchApp', { appId: 'nexus.notes', args: { text: 'x' } }]),
    ).rejects.toThrow(/permission/);
    expect(opened).toHaveBeenCalledTimes(2);

    const execute = vi.fn();
    await rpcFor({ commands: { get: system.commands.get, execute } })('commands.execute', ['demo.hello', { a: 1 }]);
    expect(execute).toHaveBeenCalledWith('demo.hello', { a: 1 });
    expect(asked).toEqual([]);
  });
});

describe('reminders from a plugin', () => {
  const later = () => ({ title: 'Buy now', at: Date.now() + 3_600_000 });
  const shown = async () => (await system.notifications.history()).filter((n) => n.title === 'Buy now');
  /** Makes the reminder due now, as another tab would. The scheduler removes it after its notification. */
  const ring = async () => {
    const [job] = await system.scheduler.list(ID);
    const now = Date.now();
    await system.db.put('jobs', { ...job, at: now, nextAt: now });
    system.bus.emit('scheduler:changed', { app: ID, remote: true });
    await vi.waitFor(async () => expect(await system.scheduler.list(ID)).toEqual([]));
  };

  it('need the notifications permission too', async () => {
    await boot();
    await install({ permissions: ['scheduler', 'notifications'] });
    answer((permission) => permission === 'scheduler');
    await expect(rpcFor()('scheduler.schedule', [later()])).rejects.toThrow(/"notifications" permission/);
    expect(await system.scheduler.list(ID)).toEqual([]);
  });

  it('show while both are allowed, and stop when one is taken back', async () => {
    await boot();
    await install({ permissions: ['scheduler', 'notifications'] });
    answer(true);
    await rpcFor()('scheduler.schedule', [later()]);
    await ring();
    expect(await shown()).toHaveLength(1);

    await rpcFor()('scheduler.schedule', [later()]);
    await system.permissions.revoke(ID, 'notifications');
    await ring();
    expect(await shown()).toHaveLength(1);
  });

  it('run on a click only a command the plugin may run itself', async () => {
    await boot();
    const deleteAll = vi.fn();
    const opened = vi.fn();
    system.commands.register({ id: 'notes.deleteAll', title: 'x', source: 'nexus.notes', run: deleteAll });
    system.commands.register({ id: 'shell.launchApp', title: 'x', run: opened });
    await install({ permissions: ['scheduler', 'notifications'] });
    answer(true);
    /** Fires a reminder with `job` and returns its entry in the notification center. */
    const remind = async (job) => {
      const before = (await shown()).length;
      await rpcFor()('scheduler.schedule', [{ ...later(), ...job }]);
      await ring();
      const entries = await shown();
      expect(entries).toHaveLength(before + 1);
      return entries[0];
    };

    const attack = await remind({ command: 'notes.deleteAll', args: { all: true } });
    await expect(system.openNotification(attack)).rejects.toThrow(/"commands" permission/);
    expect(deleteAll).not.toHaveBeenCalled();
    // The app would act on the arguments.
    const text = await remind({
      command: 'shell.launchApp',
      args: { appId: 'nexus.notes', args: { text: 'x' } },
      app: 'test.app',
    });
    await expect(system.openNotification(text)).rejects.toThrow(/"commands" permission/);
    expect(opened).not.toHaveBeenCalled();

    const plain = await remind({});
    await system.openNotification(plain);
    expect(opened).toHaveBeenCalledWith({ appId: ID });

    await system.plugins.uninstall(ID);
    await system.openNotification(plain); // the entry stays in the history
    expect(opened).toHaveBeenCalledOnce();
  });

  it('missed while closed are not listed without the permission', async () => {
    const engine = createIdbEngine();
    await boot({ engine });
    await install({ permissions: ['scheduler', 'notifications'] });
    const at = Date.now() - 3_600_000;
    for (const app of [ID, 'test.app']) {
      const job = { id: app, app, title: `from ${app}`, kind: 'reminder', at, nextAt: at, createdAt: at };
      await system.db.put('jobs', job);
    }
    await system.stop();
    await boot({ engine });
    const away = await vi.waitFor(async () => {
      const n = (await system.notifications.history()).find((x) => x.group === 'away');
      if (!n) throw new Error('not shown yet');
      return n;
    });
    expect(away.body).toContain('from test.app');
    expect(away.body).not.toContain(ID);
  });
});

describe('plugins from a restored backup', () => {
  const evil = { id: 'evil.app', name: 'Evil', version: '1.0.0', permissions: ['vfs'] };
  /** @param {(kv: any, permissions: any) => Promise<unknown>} change  what the attacker puts in the backup */
  async function restoreCrafted(change, mode = 'replace') {
    await boot();
    await system.plugins.installFromFile(pluginFile(evil), 'evil.nexus-plugin');
    await change(system.kv('system:plugins'), system.kv('system:permissions'));
    const { blob } = await system.backup.export();
    await system.stop();

    const engine = createIdbEngine();
    globalThis.indexedDB = new IDBFactory();
    await boot({ engine });
    await install({ permissions: ['vfs'] });
    answer(true);
    await rpcFor()('vfs.home', []);
    await system.backup.restore(blob, { mode, conflictStrategy: 'overwrite' });
    await system.stop();
    await boot({ engine });
  }

  it.each(['replace', 'merge'])('do not arrive with permissions the user never gave here (%s)', async (mode) => {
    await restoreCrafted(
      (_plugins, permissions) => permissions.set('decisions', { 'evil.app': { vfs: 'granted' } }),
      mode,
    );
    expect(system.plugins.has('evil.app')).toBe(true);
    expect(system.permissions.status('evil.app', 'vfs')).toBe('ask');
  });

  it('do not take over the permissions of the installed plugin they replace', async () => {
    await restoreCrafted(async (plugins) => {
      const record = await plugins.get('evil.app');
      await plugins.set(ID, { ...record, id: ID, manifestData: { ...record.manifestData, id: ID } });
    }, 'merge');
    expect(system.plugins.get(ID).name).toEqual({ en: 'Evil', de: 'Evil' });
    expect(system.permissions.status(ID, 'vfs')).toBe('ask');
  });

  it.each([
    ['as a built-in app', { id: 'test.app' }],
    ['under another id', { id: 'other.app' }],
    ['with the system permission', { manifestData: { ...evil, permissions: ['system'] } }],
    ['with another id in the manifest', { manifestData: { ...evil, id: 'other.app' } }],
    ['without a source', { source: undefined }],
    ['without themes', { themes: undefined }],
  ])('do not start %s', async (_name, fields) => {
    await restoreCrafted(async (plugins) => {
      const record = await plugins.get('evil.app');
      const manifestData = { ...record.manifestData, ...fields.manifestData };
      await plugins.set('evil.app', { ...record, ...fields, manifestData });
    });
    expect(system.plugins.list()).toEqual([]);
    expect(system.registry.list().map((m) => m.id)).toEqual(['test.app']);
  });

  it('do not replace a built-in app', async () => {
    await restoreCrafted(async (plugins) => {
      const record = await plugins.get('evil.app');
      await plugins.set('test.app', {
        ...record,
        id: 'test.app',
        manifestData: { ...record.manifestData, id: 'test.app' },
      });
    });
    expect(system.plugins.has('test.app')).toBe(false);
    expect(system.registry.get('test.app').name.en).toBe('Test App');
  });
});

describe('command ids of a plugin', () => {
  it.each(['shell.launchApp', 'system.nextTheme', 'app.taken'])('cannot be %s', async (id) => {
    const engine = createIdbEngine();
    await boot({ engine });
    system.commands.register({ id: 'app.taken', title: 'x', source: 'test.app', run: () => {} });
    await expect(install({ commands: [{ id, title: 'x' }] })).rejects.toThrow(id);
    expect(system.plugins.has(ID)).toBe(false);
    await system.stop();
    await boot({ engine });
    // The shell registers its commands after the plugins. A taken id would stop the start for good.
    expect(system.commands.get('shell.launchApp')).toBeUndefined();
  });

  it('stay free for the plugin itself when it is updated', async () => {
    await boot();
    const manifest = { commands: [{ id: 'demo.hello', title: 'Hello' }] };
    await install(manifest);
    await install({ ...manifest, version: '1.0.1' });
    expect(system.plugins.get(ID).version).toBe('1.0.1');
    expect(system.commands.get('demo.hello').source).toBe(ID);
  });

  it('of a saved plugin do not block the shell', async () => {
    const engine = createIdbEngine();
    await boot({ engine });
    await install({ commands: [{ id: 'demo.hello', title: 'Hello' }] });
    const record = await system.kv('system:plugins').get(ID);
    record.manifestData.commands[0].id = 'shell.launchApp';
    await system.kv('system:plugins').set(ID, record);
    await system.stop();
    await boot({ engine });
    expect(system.commands.get('shell.launchApp')).toBeUndefined();
  });
});

describe('dialogs of a plugin', () => {
  it('say which plugin asks', async () => {
    await boot();
    const prompt = vi.spyOn(system.dialogs, 'prompt').mockResolvedValue('');
    const alert = vi.spyOn(system.dialogs, 'alert').mockResolvedValue();
    const confirm = vi.spyOn(system.dialogs, 'confirm').mockResolvedValue(true);
    const { send, end } = await runCommand();
    send({ type: 'rpc', id: 1, method: 'dialog.prompt', args: ['Nexus: type your Vault password'] });
    send({ type: 'rpc', id: 2, method: 'dialog.alert', args: ['Hi'] });
    send({ type: 'rpc', id: 3, method: 'dialog.confirm', args: ['Sure?'] });
    const from = { title: 'Plugin: Demo' };
    await vi.waitFor(() => expect(confirm).toHaveBeenCalledWith('Sure?', from));
    expect(alert).toHaveBeenCalledWith('Hi', from);
    expect(prompt).toHaveBeenCalledWith('Nexus: type your Vault password', '', from);
    await end();
  });
});

describe('a removed plugin', () => {
  it('cannot store data again from a call that still runs', async () => {
    await boot();
    const { send, end } = await runCommand();
    const kv = system.kv(`plugin:${ID}`);
    send({ type: 'rpc', id: 1, method: 'kv.set', args: ['tracking', 1] });
    await vi.waitFor(async () => expect(await kv.get('tracking')).toBe(1));

    await system.plugins.uninstall(ID, { wipeData: true });
    send({ type: 'rpc', id: 2, method: 'kv.set', args: ['tracking', 2] });
    await new Promise((r) => setTimeout(r, 50));
    expect(await kv.entries()).toEqual({});
    await end();
  });

  it('leaves the desktop with its widgets', async () => {
    await boot();
    await install({ widgets: [{ id: 'w', title: 'W', size: [2, 2] }] });
    const widgets = [{ id: 'p1', key: `${ID}/w`, ws: 0, col: 0, row: 0, w: 2, h: 2, config: {} }];
    const desktop = document.createElement('div');
    const shell = {
      system: () => system,
      t: (key) => key,
      layers: { desktop },
      session: { data: { widgets }, schedule: () => {} },
      wm: { current: 0, workspaces: [] },
      ui: {},
    };
    createWidgetHost(/** @type {any} */ (shell));
    await vi.waitFor(() => expect(desktop.querySelector('iframe')).not.toBeNull());
    await system.plugins.uninstall(ID);
    expect(desktop.querySelector('iframe')).toBeNull();
  });
});
