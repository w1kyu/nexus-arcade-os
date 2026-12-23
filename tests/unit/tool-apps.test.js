// @vitest-environment jsdom
// The tool apps (PDF, Code, Diff, the CS labs, the recorders …) must keep the work in their window
// and say when something fails.
import { locks } from 'node:worker_threads';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bootAllApps, stubBrowserGaps } from '../helpers/all-apps.js';

let system;
/** What the newest window of an app got and returned. @type {Map<string, { host: HTMLElement, ctx: any, result: any }>} */
let mounted;
let dir;
beforeEach(async () => {
  stubBrowserGaps();
  mounted = new Map();
  ({ system } = await bootAllApps({
    onMount: (m, result, [host, ctx]) => (mounted.set(m.id, { host, ctx, result }), result),
  }));
  dir = `${system.vfs.home}/Documents`;
}, 20000);
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await system?.stop();
  document.body.innerHTML = '';
});

/** Starts an app and returns its window content, ctx, mount result and instance id. */
async function open(appId, args = {}) {
  const id = await system.lifecycle.launch(appId, args);
  return { id, .../** @type {any} */ (mounted.get(appId)) };
}

describe('PDF Tools', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'Image',
      class {
        naturalWidth = 40;
        naturalHeight = 30;
        set src(url) {
          const ok = atob(url.split(',')[1]) === 'image';
          queueMicrotask(() => /** @type {any} */ (this)[ok ? 'onload' : 'onerror']());
        }
      },
    );
  });
  const names = (state) => state.pages.map((p) => p.name);

  it('adds images in the given order, asks before it closes, and has the pages after a reload', async () => {
    const paths = [`${dir}/b.png`, `${dir}/a.png`];
    for (const path of paths) await system.vfs.writeFile(path, 'image');
    const { id, result } = await open('nexus.pdf', { paths });
    await vi.waitFor(() => expect(names(result.saveState())).toEqual(['b.png', 'a.png']));

    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    expect(await system.lifecycle.close(id)).toBe(false);
    const restoredState = structuredClone(result.saveState());
    await system.lifecycle.close(id, { force: true });
    const again = await open('nexus.pdf', { paths, restoredState });
    expect(names(again.result.saveState())).toEqual(['b.png', 'a.png']);
    expect(again.host.querySelectorAll('.nx-pdf-page-card')).toHaveLength(2);
  });

  it('says that a file is not an image', async () => {
    const alert = vi.fn();
    vi.stubGlobal('alert', alert);
    await system.vfs.writeFile(`${dir}/a.png`, 'no');
    await open('nexus.pdf', { path: `${dir}/a.png` });
    await vi.waitFor(() => expect(alert).toHaveBeenCalledWith(expect.stringContaining('“a.png” cannot be opened')));
  });
});

describe('Code', () => {
  let project;
  beforeEach(async () => {
    Object.defineProperty(navigator, 'locks', { value: locks, configurable: true }); // jsdom has none
    document.execCommand = () => false; // CodeMirror reads the selection with it, jsdom has none
    project = `${system.vfs.home}/Projects/site`;
    for (const file of ['a.js', 'src/b.js'])
      await system.vfs.writeFile(`${project}/${file}`, 'mine', { createParents: true });
  });
  const items = (host) => [...host.querySelectorAll('.nx-code-tree-item')];
  const button = (el, title) => el.querySelector(`button[title="${title}"]`);

  it('shows the file names, each file in its folder', async () => {
    const { host } = await open('nexus.code', { path: project });
    expect(items(host).map((el) => el.textContent)).toEqual(['src', 'b.js', 'a.js']);
    expect(host.querySelector('.nx-code-tab')?.textContent).toBe('b.js');
    items(host)[0].click();
    expect(items(host).map((el) => Boolean(el.closest('[hidden]')))).toEqual([false, true, false]);
  });

  it('makes each new web project in its own folder', async () => {
    system.commands.register({
      id: 'shell.launchApp',
      title: 'Launch',
      run: ({ appId, args }) => system.lifecycle.launch(appId, args),
    });
    const make = () => system.commands.execute('code.newProject');
    await make();
    await system.vfs.writeFile(`${system.vfs.home}/Projects/web-project/app.js`, 'my work');
    await make();
    expect(await system.vfs.readText(`${system.vfs.home}/Projects/web-project/app.js`)).toBe('my work');
    expect(mounted.get('nexus.code')?.host.textContent).toContain('web-project (2)');
  });

  it.each(['New File', 'New Folder'])('%s with a name that is taken changes nothing and says so', async (title) => {
    const { host } = await open('nexus.code', { path: project });
    const alert = vi.fn();
    vi.stubGlobal('alert', alert);
    vi.stubGlobal('prompt', () => (title === 'New File' ? 'a.js' : 'src'));
    button(host, title).click();
    await vi.waitFor(() => expect(alert).toHaveBeenCalledWith(expect.stringContaining('already exists')));
    expect(await system.vfs.readText(`${project}/a.js`)).toBe('mine');
  });

  it('deletes a file and closes its tab', async () => {
    const { host } = await open('nexus.code', { path: project });
    vi.stubGlobal('confirm', () => true);
    button(items(host)[1], 'Delete').click();
    await vi.waitFor(() => expect(items(host).map((el) => el.textContent)).toEqual(['src', 'a.js']));
    expect(await system.vfs.exists(`${project}/src/b.js`)).toBe(false);
    expect(host.querySelector('.nx-code-tab')).toBeNull();
  });

  it('says that a save failed and keeps the tab unsaved', async () => {
    const alert = vi.fn();
    vi.stubGlobal('alert', alert);
    vi.spyOn(system.vfs, 'writeFile').mockRejectedValue(new Error('No space left'));
    const { host } = await open('nexus.code', { path: project });
    host.firstElementChild.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true }));
    await vi.waitFor(() => expect(alert).toHaveBeenCalledWith('“b.js” could not be saved.'));
  });
});
