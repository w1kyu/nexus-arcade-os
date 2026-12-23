// @vitest-environment jsdom
// Each command and terminal command that a manifest declares needs a handler, and what a terminal
// command prints must reach the Terminal.
import { describe, expect, it, vi } from 'vitest';
import { builtInApps } from '../../src/apps/index.js';
import { resolvePath } from '../../src/ui/paths.js';

const load = (/** @type {string} */ app) => import(`../../src/apps/${app}/index.js`);

/** Runs a terminal command of an app with the IO object that the Terminal passes. */
async function run(app, name, args = [], files = {}) {
  let out = '';
  let err = '';
  const execute = vi.fn();
  const ctx = {
    i18n: { t: (key) => key },
    commands: { execute },
    fs: {
      home: '/home/ada',
      exists: async (path) => path in files,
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

it('every command that a manifest declares has a handler', async () => {
  const missing = [];
  for (const { id, commands = [], terminal = [], load } of builtInApps) {
    if (!commands.length && !terminal.length) continue;
    const app = await load();
    for (const c of commands) if (typeof app.commands?.[c.id] !== 'function') missing.push(c.id);
    for (const c of terminal) if (typeof app.terminal?.[c.name] !== 'function') missing.push(`${id} $ ${c.name}`);
  }
  expect(missing).toEqual([]);
}, 60_000);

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

  it.each([
    ...['paint', 'present', 'video', 'beatlab', 'mindmap', 'photos'],
    ...['pixelart', 'sheets', 'synth', 'whiteboard', 'write'],
  ])('%s opens the file that was typed', async (app) => {
    const { execute } = await run(app, app, ['~/x.file'], { '/home/ada/x.file': '' });
    const path = resolvePath('~/x.file', '/', '/home/ada');
    expect(execute).toHaveBeenCalledWith('shell.launchApp', { appId: `nexus.${app}`, args: { path } });
  });

  it.each([
    ...['arcade', 'blockfall', 'breakout', 'drifter', 'memory', 'minesweeper'],
    ...['pong', 'reaction', 'snake', 'sudoku', '2048'],
  ])('%s starts the game', async (app) => {
    const { status, out, execute } = await run(app, app === '2048' ? 'play2048' : app);
    expect([status, out]).toEqual([0, expect.stringMatching(/^Launching .+\n$/)]);
    expect(execute).toHaveBeenCalledWith(`${app}.open`);
  });

  it.each(['code', 'photos'])('%s says so when the path does not exist', async (app) => {
    const { status, out, err, execute } = await run(app, app, ['nothing.txt']);
    expect([status, out]).toEqual([1, '']);
    expect(err).toContain('notFound');
    expect(execute).not.toHaveBeenCalled();
  });
});
