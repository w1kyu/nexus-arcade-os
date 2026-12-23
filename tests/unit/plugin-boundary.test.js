// @vitest-environment jsdom
// What a plugin can do must match the permissions the user gave it.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startSystem } from '../../src/kernel/system.js';
import { createPluginRpcHandler } from '../../src/services/plugins/sandbox.js';
import { mainThreadBackend } from '../../src/services/search/backend.js';
import { createIdbEngine } from '../../src/services/storage/engine-idb.js';
import { createBareHost } from '../../src/shell/bare-host.js';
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
