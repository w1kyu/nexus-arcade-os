// @vitest-environment jsdom
// Each command and terminal command that a manifest declares needs a handler, and what a terminal
// command prints must reach the Terminal.
import { describe, expect, it, vi } from 'vitest';
import { resolvePath } from '../../src/ui/paths.js';

const APPS = [
  ...['paint', 'present', 'pdf', 'video', 'recorder', 'screenrecorder', 'camera', 'colorlab', 'code', 'devtools'],
  ...['diff', 'httpclient', 'playground', 'cslab', 'datastructures', 'sorting', 'pathfinding', 'automata', 'turing'],
  ...['circuits', 'archlab', 'graphlab', 'hexword', 'appcenter', 'monitor', 'settings', 'snippets'],
];

const load = (/** @type {string} */ app) => import(`../../src/apps/${app}/index.js`);

/** Runs a terminal command of an app with the IO object that the Terminal passes. */
async function run(app, name, args = [], files = {}) {
  let out = '';
  let err = '';
  const execute = vi.fn();
  const ctx = {
    commands: { execute },
    fs: {
      home: '/home/ada',
      async readFile(path) {
        if (!(path in files)) throw new Error('No such file');
        return files[path];
      },
    },
  };
  const io = {
    args,
    stdin: '',
    cwd: '/home/ada/Documents',
    env: {},
    out: (text) => (out += text),
    err: (text) => (err += text),
    signal: new AbortController().signal,
  };
  const status = await (await load(app)).terminal[name](ctx, io);
  return { status, out, err, execute };
}

describe('declared commands', () => {
  it.each(APPS)('%s has a handler for each of them', async (app) => {
    const { default: manifest } = await import(`../../src/apps/${app}/manifest.js`);
    const { commands = {}, terminal = {} } = await load(app);
    const missing = [
      ...(manifest.commands ?? []).filter((c) => !commands[c.id]).map((c) => c.id),
      ...(manifest.terminal ?? []).filter((c) => !terminal[c.name]).map((c) => `$ ${c.name}`),
    ];
    expect(missing).toEqual([]);
  });
});

describe('terminal commands', () => {
  it.each([
    ['cslab', 'cslab', ['list'], 'nexus.sorting'],
    ['devtools', 'uuid', [], '-'],
    ['colorlab', 'color', ['#ff0000'], '255'],
    ['turing', 'turing', ['binaryIncrement'], ''],
  ])('%s prints its result', async (app, name, args, expected) => {
    const { status, out } = await run(app, name, args);
    expect(status).toBe(0);
    expect(out.trim()).not.toBe('');
    expect(out).toContain(expected);
  });

  it('diff compares files of the current folder', async () => {
    const files = { '/home/ada/Documents/a.txt': 'same\nold', '/home/ada/Documents/b.txt': 'same\nnew' };
    const { status, out } = await run('diff', 'diff', ['a.txt', 'b.txt'], files);
    expect(status).toBe(0);
    expect(out).toContain('-old');
    expect(out).toContain('+new');
  });

  it.each(['paint', 'present', 'video'])('%s opens the file that was typed', async (app) => {
    const { execute } = await run(app, app, ['~/x.file']);
    const path = resolvePath('~/x.file', '/', '/home/ada');
    expect(execute).toHaveBeenCalledWith('shell.launchApp', { appId: `nexus.${app}`, args: { path } });
  });
});
