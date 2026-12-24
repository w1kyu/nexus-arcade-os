// @vitest-environment jsdom
// Each command and terminal command that a manifest declares needs a handler, and what a terminal
// command prints must reach the Terminal.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { builtInApps } from '../../src/apps/index.js';
import { builtins } from '../../src/apps/terminal/commands/index.js';
import { resolvePath } from '../../src/ui/paths.js';
import { appI18n } from '../helpers/i18n.js';

const load = (/** @type {string} */ app) => import(`../../src/apps/${app}/index.js`);

/** Runs a terminal command of an app with the IO object that the Terminal passes. */
async function run(app, name, args = [], files = {}, locale, tty = false) {
  let out = '';
  let err = '';
  const execute = vi.fn();
  const ctx = {
    i18n: locale ? await appI18n(app, locale) : { locale: 'en', t: (key) => key },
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
    tty,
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

it('no terminal command of an app has the name of a built-in one, which would always run instead', () => {
  const names = builtInApps.flatMap(({ terminal = [] }) => terminal.map((c) => c.name));
  // `calc` does the same in both.
  expect(names.filter((name) => name !== 'calc' && name in builtins)).toEqual([]);
});

it('every command that a help page names for the Terminal exists', async () => {
  const known = new Set([
    ...Object.keys(builtins),
    ...builtInApps.flatMap((a) => (a.terminal ?? []).map((c) => c.name)),
  ]);
  const named = [];
  for (const { id, help } of builtInApps) {
    const lines = (await help()).default.split('\n').filter((line) => line.includes('Terminal'));
    // Code that starts with a letter is a command; `-d` is an option and `.nexusrc` a file.
    for (const [, name] of lines.join('\n').matchAll(/`([a-z][\w-]*)[^`]*`/g)) named.push(`${id} $ ${name}`);
  }
  expect(named).toContain('nexus.sorting $ sorting');
  expect(named.filter((entry) => !known.has(entry.split(' $ ')[1]))).toEqual([]);
}, 60_000);

describe('terminal commands', () => {
  it.each([
    ['cslab', 'cslab', ['list'], 'nexus.sorting'],
    ['devtools', 'uuid', [], '-'],
    ['colorlab', 'color', ['#ff0000'], '255'],
    ['turing', 'turing', ['binaryIncrement'], ''],
    ['sorting', 'sorting', ['merge', '5', '2', '9'], 'cli.result'],
  ])('%s prints its result', async (app, name, args, expected) => {
    const { status, out } = await run(app, name, args);
    expect(status).toBe(0);
    expect(out.trim()).not.toBe('');
    expect(out).toContain(expected);
  });

  it('the output follows the language', async () => {
    const { out } = await run('turing', 'turing', ['binaryIncrement', '1011'], {}, 'de');
    expect(out).toContain('Turingmaschine „Binäre Inkrementierung“ läuft');
    expect(out).toContain('Ergebnis: Angehalten im akzeptierenden Zustand');
  });

  it('diff compares files of the current folder', async () => {
    const files = { '/home/ada/Documents/a.txt': 'same\nold', '/home/ada/Documents/b.txt': 'same\nnew' };
    const { status, out } = await run('diff', 'diff', ['a.txt', 'b.txt'], files);
    expect(status).toBe(1); // different, so that `diff a b && echo same` is right
    expect(out).toBe(' same\n-old\n+new\n'); // no colour codes in a file or a pipe
    expect((await run('diff', 'diff', ['a.txt', 'a.txt'], files)).status).toBe(0);
    expect((await run('diff', 'diff', ['a.txt', 'b.txt'], files, undefined, true)).out).toContain('\x1b[31m-old');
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
    expect([status, out]).toEqual([0, 'terminal.launching\n']);
    expect(execute).toHaveBeenCalledWith(`${app}.open`);
  });

  // Every name that the usage text promises runs, and another name is refused: nothing else runs instead.
  it.each([
    ['turing', 'turing', []],
    ['automata', 'automata', []],
    ['graphlab', 'graph', []],
    ['pathfinding', 'pathfind', []],
    ['datastructures', 'ds', []],
    ['circuits', 'circuits', ['preset']],
    ['archlab', 'archlab', ['cpu']],
  ])('%s runs what was typed', async (app, name, before) => {
    const { default: manifest } = await import(`../../src/apps/${app}/manifest.js`);
    const { usage } = manifest.terminal.find((c) => c.name === name);
    const list = usage.slice(usage.indexOf(before[0] ?? name)).match(/[[<]([\w|]+)/);
    const names = /** @type {RegExpMatchArray} */ (list)[1].split('|');
    const titles = new Set();
    for (const typed of names) {
      const { status, out } = await run(app, name, [...before, typed], {}, 'en');
      expect([typed, status]).toEqual([typed, 0]);
      titles.add(out.split('\n')[0]);
    }
    expect(titles.size).toBe(names.length);
    const { status, out, err } = await run(app, name, [...before, 'nothing']);
    expect([status, out]).toEqual([1, '']);
    expect(err).toContain(names[0]);
  });

  it.each([
    ['converter', 'convert', ['1,5', 'km', 'to', 'm']],
    ['converter', 'convert', ['10x', 'km', 'to', 'm']],
    ['devtools', 'uuid', ['-v9']],
    ['sorting', 'sorting', ['quikc', '3', '1']],
    ['sorting', 'sorting', ['merge', '3', 'x', '1']],
    ['cslab', 'cslab', ['open', 'nothing']],
  ])('%s: %s refuses %j', async (app, name, args) => {
    const { status, out } = await run(app, name, args);
    expect([status, out]).toEqual([1, '']);
  });

  it.each(['code', 'photos'])('%s says so when the path does not exist', async (app) => {
    const { status, out, err, execute } = await run(app, app, ['nothing.txt']);
    expect([status, out]).toEqual([1, '']);
    expect(err).toContain('notFound');
    expect(execute).not.toHaveBeenCalled();
  });
});

describe('curl', () => {
  /** @type {import('vitest').Mock} */
  let fetch;
  beforeEach(() => vi.stubGlobal('fetch', (fetch = vi.fn(async () => new Response('answer')))));
  afterEach(() => vi.unstubAllGlobals());
  const url = 'https://api.example.com/items';
  /** Runs curl and gives back what was sent. */
  const sent = async (/** @type {string[]} */ ...args) => {
    fetch.mockClear();
    expect(await run('httpclient', 'curl', args)).toMatchObject({ status: 0, out: 'answer\n', err: '' });
    expect(fetch).toHaveBeenCalledTimes(1);
    const [to, { method, headers, body }] = fetch.mock.calls[0];
    expect(to).toBe(url);
    return { method, headers, body };
  };
  const form = { 'content-type': 'application/x-www-form-urlencoded' };

  it('sends the method, the headers and the data', async () => {
    expect(await sent(url)).toEqual({ method: 'GET', headers: {} });
    expect(await sent('-X', 'delete', url)).toEqual({ method: 'DELETE', headers: {} });
    expect(await sent('-XPUT', url)).toEqual({ method: 'PUT', headers: {} });
    expect(await sent(url, '-d', 'a=1', '--data', 'b=2')).toEqual({ method: 'POST', headers: form, body: 'a=1&b=2' });
    expect(await sent('-X', 'PATCH', '-H', 'Content-Type: application/json', '-H', 'X-Id:7', '-d', '{}', url)).toEqual({
      method: 'PATCH',
      headers: { 'content-type': 'application/json', 'x-id': '7' },
      body: '{}',
    });
    expect(await sent('--request', 'PUT', '--header', 'Accept: text/plain', '-d-1', url)).toEqual({
      method: 'PUT',
      headers: { ...form, accept: 'text/plain' },
      body: '-1',
    });
  });

  it.each([
    [['--compressed', url], 'terminal.unknownOption'],
    [['-sX', 'POST', url], 'terminal.unknownOption'],
    [[url, '-d'], 'terminal.missingValue'],
    [['-H', 'no colon', url], 'terminal.badHeader'],
    [['-X', 'GET', '-d', 'a=1', url], 'terminal.noBody'],
    [['-d', '@data.json', url], 'terminal.noFile'],
    [[url, url], 'terminal.oneUrl'],
    [['-X', 'POST'], 'terminal.noUrl'],
    [['example.com'], 'error.url'],
    [['/index.html'], 'error.url'],
  ])('refuses %j and sends nothing', async (args, message) => {
    const { status, out, err } = await run('httpclient', 'curl', args);
    expect(status).toBe(1);
    expect(out).toBe('');
    expect(err).toContain(message);
    expect(fetch).not.toHaveBeenCalled();
  });
});
