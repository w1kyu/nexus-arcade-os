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
});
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

it('Screen Recorder: only the hint takes room before a recording', async () => {
  const { host } = await open('nexus.screenrecorder');
  expect(host.querySelector('video')?.style.display).toBe('none');
});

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

  it('keeps the images of unsaved pages out of the session, and drops them when they are not needed', async () => {
    Object.defineProperty(navigator, 'locks', { value: locks, configurable: true }); // jsdom has none
    await system.vfs.writeFile(`${dir}/a.png`, 'image');
    const first = await open('nexus.pdf', { path: `${dir}/a.png` });
    await vi.waitFor(() => expect(names(first.result.saveState())).toEqual(['a.png']));
    const restoredState = structuredClone(first.result.saveState());
    expect(JSON.stringify(restoredState)).not.toContain('data:');
    const images = async () => Object.keys(await first.ctx.storage.kv.entries());
    await vi.waitFor(async () => expect(await images()).toHaveLength(1));

    // A second browser tab with the same session throws its pages away: the first one keeps the image.
    vi.stubGlobal('confirm', () => true);
    const second = await open('nexus.pdf', { restoredState });
    const src = second.host.querySelector('.nx-pdf-page-thumb')?.getAttribute('src');
    expect(src).toMatch(new RegExp(`^data:.*${btoa('image')}$`));
    await vi.waitFor(async () => expect(await images()).toHaveLength(2));
    await system.lifecycle.close(second.id);
    expect(await images()).toEqual([`draft:${restoredState.pages[0].id}`]);
    await system.lifecycle.close(first.id);
    expect(await images()).toEqual([]);
  });

  it('gives each of two windows that restore the same session its own images, and keeps those that no window took', async () => {
    Object.defineProperty(navigator, 'locks', { value: locks, configurable: true }); // jsdom has none
    await system.vfs.writeFile(`${dir}/a.png`, 'image');
    const first = await open('nexus.pdf', { path: `${dir}/a.png` });
    await vi.waitFor(() => expect(names(first.result.saveState())).toEqual(['a.png']));
    const restoredState = structuredClone(first.result.saveState());
    const { kv } = first.ctx.storage;
    const images = async () => Object.keys(await kv.entries());
    await vi.waitFor(async () => expect(await images()).toHaveLength(1));
    await system.lifecycle.close(first.id, { force: true });

    const later = globalThis.setTimeout; // the clean-up after a minute runs at once
    vi.stubGlobal('setTimeout', (fn, ms, ...rest) => later(fn, ms === 60_000 ? 0 : ms, ...rest));
    await kv.set('draft:old', { id: 'old', owner: 'x', dataUrl: 'x', date: Date.now() - 40 * 86_400_000 });
    const other = await open('nexus.pdf');
    await vi.waitFor(async () => expect(await images()).not.toContain('draft:old'));
    expect(await images()).toEqual([`draft:${restoredState.pages[0].id}`]);
    await system.lifecycle.close(other.id);

    const ids = await Promise.all([1, 2].map(() => system.lifecycle.launch('nexus.pdf', { restoredState })));
    const pages = ids.map((id) => system.lifecycle.appState(id).pages.map((page) => page.id));
    expect(pages.flat()).toHaveLength(2);
    expect(pages[0]).not.toEqual(pages[1]);
  });

  it('Save next to the pages writes the pages, not the PDF that was opened after them', async () => {
    await system.vfs.writeFile(`${dir}/a.png`, 'image');
    await system.vfs.writeFile(`${dir}/other.pdf`, 'other');
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(`data:image/jpeg;base64,${btoa('jpeg')}`);
    const { host, ctx, result } = await open('nexus.pdf', { path: `${dir}/a.png` });
    await vi.waitFor(() => expect(names(result.saveState())).toEqual(['a.png']));
    vi.spyOn(ctx.dialog, 'openFile').mockResolvedValue(`${dir}/other.pdf`);
    vi.spyOn(ctx.dialog, 'saveFile').mockResolvedValue(`${dir}/out.pdf`);
    const press = (name) =>
      [...host.querySelectorAll('button')].find((b) => name.test(b.textContent || b.title)).click();
    press(/Open/);
    await vi.waitFor(() => expect(host.querySelector('.nx-pdf-viewer-container').style.display).toBe('flex'));
    press(/Combiner/);
    press(/Save/);
    await vi.waitFor(async () => expect(await system.vfs.exists(`${dir}/out.pdf`)).toBe(true));
    expect((await system.vfs.readText(`${dir}/out.pdf`)).slice(0, 5)).toBe('%PDF-');
  });

  it('shows a PDF that is dropped from the computer, and saves it', async () => {
    const { host, ctx } = await open('nexus.pdf', {});
    const files = [new File(['%PDF-mine'], 'Brief ü.pdf', { type: 'application/pdf' })];
    const drop = Object.assign(new Event('drop', { bubbles: true, cancelable: true }), {
      dataTransfer: { types: ['Files'], files, getData: () => '' },
    });
    host.querySelector('.nx-pdf')?.dispatchEvent(drop);
    await vi.waitFor(() => expect(host.querySelector('.nx-pdf-viewer-container').style.display).toBe('flex'));
    const saveFile = vi.spyOn(ctx.dialog, 'saveFile').mockResolvedValue(`${dir}/out.pdf`);
    [...host.querySelectorAll('button')].find((b) => /Save/.test(b.textContent)).click();
    await vi.waitFor(async () => expect(await system.vfs.exists(`${dir}/out.pdf`)).toBe(true));
    expect(await system.vfs.readText(`${dir}/out.pdf`)).toBe('%PDF-mine');
    expect(saveFile).toHaveBeenCalledWith({ suggestedName: 'Brief ü.pdf' });
  });

  it('Print next to the pages prints the pages, and says when there is nothing to print', async () => {
    await system.vfs.writeFile(`${dir}/a.png`, 'image');
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(`data:image/jpeg;base64,${btoa('jpeg')}`);
    const { host, ctx, result } = await open('nexus.pdf', {});
    const frame = host.querySelector('iframe');
    const print = vi.fn();
    Object.defineProperty(frame, 'contentWindow', { value: { print } });
    const alert = vi.spyOn(ctx.dialog, 'alert').mockResolvedValue(undefined);
    const button = [...host.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Print');
    button.click();
    await vi.waitFor(() => expect(alert).toHaveBeenCalled());
    expect(print).not.toHaveBeenCalled();

    vi.spyOn(ctx.dialog, 'openFile').mockResolvedValue([`${dir}/a.png`]);
    [...host.querySelectorAll('button')].find((b) => /Add Images/.test(b.textContent)).click();
    await vi.waitFor(() => expect(names(result.saveState())).toEqual(['a.png']));
    button.click();
    await vi.waitFor(() => expect(frame.src).toMatch(/^blob:/));
    frame.dispatchEvent(new Event('load'));
    await vi.waitFor(() => expect(print).toHaveBeenCalledTimes(1));
    expect(host.querySelector('.nx-pdf-viewer-container').style.display).toBe('flex');
  });

  it('Add Images takes several images at once', async () => {
    for (const name of ['a.png', 'b.png']) await system.vfs.writeFile(`${dir}/${name}`, 'image');
    const { host, ctx, result } = await open('nexus.pdf', {});
    vi.spyOn(ctx.dialog, 'openFile').mockImplementation(async ({ multiple }) =>
      multiple ? [`${dir}/a.png`, `${dir}/b.png`] : `${dir}/a.png`,
    );
    [...host.querySelectorAll('button')].find((b) => /Add Images/.test(b.textContent)).click();
    await vi.waitFor(() => expect(names(result.saveState())).toEqual(['a.png', 'b.png']));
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

  it('Ctrl+S in the editor saves once', async () => {
    const write = vi.spyOn(system.vfs, 'writeFile');
    const { host, ctx } = await open('nexus.code', { path: `${project}/a.js` });
    const shadow = [...host.querySelectorAll('*')].find((el) => el.shadowRoot?.querySelector('.cm-content')).shadowRoot;
    write.mockClear();
    shadow
      .querySelector('.cm-content')
      .dispatchEvent(
        new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, composed: true, cancelable: true }),
      );
    // The snapshot is the last step of a save. A system that stops before it gives an unhandled rejection.
    await vi.waitFor(async () =>
      expect(Object.keys(await ctx.storage.kv.entries()).some((key) => key.startsWith('code_history_'))).toBe(true),
    );
    expect(write.mock.calls.filter(([path]) => path === `${project}/a.js`)).toHaveLength(1);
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

describe('CS labs', () => {
  const press = (host, name) => {
    const found = [...host.querySelectorAll('button')].find((b) => b.title === name || b.textContent.trim() === name);
    if (!found) throw new Error(`No button "${name}"`);
    found.click();
  };

  it('Data Structures: Clear empties, Load brings the values back, a new command keeps the one before', async () => {
    const { host, ctx, result } = await open('nexus.datastructures');
    const command = (line) => {
      const input = host.querySelector('.nx-ds-cli');
      input.value = line;
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    };
    const pick = (type) => {
      host.querySelector('select').value = type;
      host.querySelector('select').dispatchEvent(new Event('change'));
    };
    const values = () => result.saveState().work.model;
    const log = () => host.querySelector('.nx-ds-info').textContent;

    pick('stack');
    press(host, 'Clear');
    expect(values().items).toEqual([]);
    command('push 1');
    expect(values().items).toEqual([]); // still plays
    command('push 2');
    expect(values().items).toEqual([1]);
    command('search 1');
    expect(values().items).toEqual([1, 2].slice(0, values().items.length));
    expect(log()).toContain('“search” does not work with this structure.');
    command('push');
    expect(log()).toContain('“push” needs a value');

    const saved = structuredClone(values().items);
    expect(saved).toContain(1);
    ctx.dialog.saveFile = ctx.dialog.openFile = async () => `${dir}/stack.csstate`;
    press(host, 'Save State');
    await vi.waitFor(async () => expect(await system.vfs.exists(`${dir}/stack.csstate`)).toBe(true));
    pick('trie');
    press(host, 'Load State');
    await vi.waitFor(() => expect(values().items).toEqual(saved));
    expect(host.querySelector('select').value).toBe('stack');
  });

  it('Arch Lab asks before it closes with a changed program and has it after a reload', async () => {
    const { id, host, result } = await open('nexus.archlab');
    press(host, 'Nexus-8 CPU Simulator');
    expect(await result.canClose()).toBe(true);
    const editor = host.querySelector('textarea');
    editor.value = 'HLT';
    editor.dispatchEvent(new Event('input'));
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    expect(await system.lifecycle.close(id)).toBe(false);
    expect(confirm).toHaveBeenCalledOnce();

    const again = await open('nexus.archlab', { restoredState: structuredClone(result.saveState()) });
    press(again.host, 'Nexus-8 CPU Simulator');
    expect(again.host.querySelector('textarea').value).toBe('HLT');
    expect(await again.result.canClose()).toBe(false);
  });

  it('Automata asks before a regular expression replaces the changed machine', async () => {
    const { host, result } = await open('nexus.automata');
    const convert = [...host.querySelectorAll('select')].find((s) => s.querySelector('[value="regexToNfa"]'));
    const run = async (value) => {
      convert.value = value;
      convert.dispatchEvent(new Event('change'));
      await vi.waitFor(() => expect(convert.selectedIndex).toBe(0));
    };
    vi.stubGlobal('prompt', () => 'ab');
    await run('complement');
    const before = structuredClone(result.saveState().work);
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    await run('regexToNfa');
    expect(confirm).toHaveBeenCalled();
    expect(result.saveState().work).toEqual(before);
    confirm.mockReturnValue(true);
    await run('regexToNfa');
    expect(result.saveState().work).not.toEqual(before);
  });

  it('Graph Lab says that a DOT text is not a graph and keeps the graph', async () => {
    const { host, result } = await open('nexus.graphlab');
    const before = JSON.stringify(result.saveState().work);
    expect(result.saveState().work.nodes.length).toBeGreaterThan(0);
    vi.stubGlobal('prompt', vi.fn().mockReturnValueOnce('import').mockReturnValueOnce('not a graph'));
    vi.stubGlobal('confirm', () => true);
    const alert = vi.fn();
    vi.stubGlobal('alert', alert);
    press(host, 'Import / Export');
    await vi.waitFor(() => expect(alert).toHaveBeenCalled());
    expect(JSON.stringify(result.saveState().work)).toBe(before);
  });
});

describe('Code Playground', () => {
  const press = (host, name) => [...host.querySelectorAll('button')].find((b) => b.textContent.trim() === name).click();

  it('Cancel saves nothing; a saved project links its CSS and JavaScript and is imported completely', async () => {
    const { host, ctx, result } = await open('nexus.playground', { template: 'canvas' });
    const [html, css, js] = host.querySelectorAll('textarea');
    expect(html.value).toContain('gameCanvas');
    const project = `${system.vfs.home}/Projects/demo`;
    vi.stubGlobal('prompt', vi.fn().mockReturnValueOnce(null).mockReturnValue('demo'));
    press(host, 'Save Project');
    await new Promise((r) => setTimeout(r, 50));
    expect(await system.vfs.exists(`${system.vfs.home}/Projects/MyPlayground`)).toBe(false);

    Object.assign(html, { value: '<p>Hi</p>' });
    Object.assign(css, { value: 'p { color: red; }' });
    Object.assign(js, { value: 'run();' });
    press(host, 'Save Project');
    await vi.waitFor(async () => expect(await system.vfs.exists(`${project}/script.js`)).toBe(true));
    const page = await system.vfs.readText(`${project}/index.html`);
    expect(page).toContain('href="style.css"');
    expect(page).toContain('src="script.js"');

    const again = await open('nexus.playground');
    again.ctx.dialog.openFile = ctx.dialog.openFile = async () => `${project}/index.html`;
    press(again.host, 'Import HTML');
    await vi.waitFor(() =>
      expect(again.result.saveState().code).toEqual({ html: '<p>Hi</p>', css: 'p { color: red; }', js: 'run();' }),
    );
    // Another window must not replace the project without a question.
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    again.host.querySelector('textarea').value = 'other';
    press(again.host, 'Save Project');
    await vi.waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(await system.vfs.readText(`${project}/index.html`)).toBe(page);
    expect(await again.result.canClose()).toBe(false);
    expect(result.saveState().projectName).toBe('demo');

    // Nor its own project after another app changed a file of it.
    confirm.mockClear();
    css.value = 'p { color: blue; }';
    press(host, 'Save Project');
    await vi.waitFor(async () => expect(await system.vfs.readText(`${project}/style.css`)).toContain('blue'));
    expect(confirm).not.toHaveBeenCalled();
    await system.vfs.writeFile(`${project}/script.js`, 'better();');
    press(host, 'Save Project');
    await vi.waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(await system.vfs.readText(`${project}/script.js`)).toBe('better();');
  });
});

const button = (host, name) =>
  [...host.querySelectorAll('button')].find((b) => b.title === name || b.textContent.trim() === name);

describe('Recorder, Screen Recorder, Camera and Video', () => {
  const full = () => vi.spyOn(system.vfs, 'writeFile').mockRejectedValue(new Error('disk full'));
  /** The titles of all messages. */
  const messages = (ctx) => {
    const show = vi.spyOn(ctx.notifications, 'show');
    return () => show.mock.calls.map(([n]) => n.title);
  };
  beforeEach(() => {
    const track = { stop: vi.fn(), getSettings: () => ({}) };
    const stream = { getTracks: () => [track], getVideoTracks: () => [track], getAudioTracks: () => [] };
    const media = {
      getUserMedia: async () => stream,
      getDisplayMedia: async () => stream,
      enumerateDevices: async () => [],
    };
    vi.stubGlobal('navigator', { ...navigator, mediaDevices: media });
    vi.stubGlobal('MediaStream', class {});
    vi.stubGlobal(
      'MediaRecorder',
      class {
        static isTypeSupported = () => true;
        state = 'recording';
        start() {}
        pause() {}
        resume() {}
        stop() {
          /** @type {any} */ (this).ondataavailable?.({ data: new Blob(['clip']) });
          void (/** @type {any} */ (this).onstop?.());
        }
      },
    );
  });

  it('Recorder keeps two recordings of the same second and says when one is not saved', async () => {
    vi.spyOn(Date.prototype, 'getSeconds').mockReturnValue(7);
    const { host, ctx } = await open('nexus.recorder');
    const seen = messages(ctx);
    const record = button(host, 'Record');
    const once = async (count) => {
      record.click();
      await vi.waitFor(() => expect(record.classList.contains('is-active')).toBe(true));
      record.click();
      await vi.waitFor(() => expect(seen()).toHaveLength(count));
    };
    await once(1);
    await once(2);
    expect(await system.vfs.list(`${system.vfs.home}/Music/Recordings`)).toHaveLength(2);
    expect(seen()).toEqual(['Recording Saved', 'Recording Saved']);
  });

  describe.each([
    ['nexus.recorder', 'Record', 'is-active', 'Music/Recordings'],
    ['nexus.screenrecorder', 'Start Recording', 'is-danger', 'Videos'],
  ])('%s, when the data comes late', (appId, label, active, folder) => {
    /** @type {(() => void)[]} */
    let late;
    const deliver = () => late.splice(0).forEach((stopNow) => stopNow()); // all recorders that were stopped
    const start = async () => {
      late = [];
      const stop = MediaRecorder.prototype.stop;
      MediaRecorder.prototype.stop = function () {
        late.push(() => stop.call(this));
      };
      const { host, ctx } = await open(appId);
      const record = button(host, label);
      const press = async (/** @type {boolean} */ recording) => {
        record.click();
        await vi.waitFor(() => expect(record.classList.contains(active)).toBe(recording));
      };
      return { host, press, seen: messages(ctx) };
    };
    const sizes = async () => (await system.vfs.list(`${system.vfs.home}/${folder}`)).map((f) => f.size);

    it('keeps the data and the length of each recording apart', async () => {
      const now = vi.spyOn(performance, 'now').mockReturnValue(0);
      const { host, press, seen } = await start();
      await press(true);
      now.mockReturnValue(65_000);
      await vi.waitFor(() => expect(host.textContent).toContain('01:05'));
      await press(false);
      await press(true);
      deliver();
      await vi.waitFor(() => expect(seen()).toHaveLength(1));
      if (appId === 'nexus.recorder') expect(host.querySelector('.nx-recorder-list')?.textContent).toContain('01:05');
      await press(false);
      deliver();
      await vi.waitFor(() => expect(seen()).toHaveLength(2));
      expect(await sizes()).toEqual([4, 4]); // "clip", and not also the data of the other one
    });

    it('saves two that finish at the same time as two files', async () => {
      vi.spyOn(Date.prototype, 'getSeconds').mockReturnValue(7);
      const { press, seen } = await start();
      for (const recording of [true, false, true, false]) await press(recording);
      deliver();
      await vi.waitFor(() => expect(seen()).toHaveLength(2));
      expect(await sizes()).toEqual([4, 4]);
    });
  });

  // Firefox writes Ogg from sound alone, and an older Safari cannot write WebM at all.
  it.each([
    ['nexus.recorder', 'audio/ogg; codecs=opus', 'Music/Recordings', '.ogg'],
    ['nexus.recorder', 'audio/mp4', 'Music/Recordings', '.m4a'],
    ['nexus.screenrecorder', 'video/mp4', 'Videos', '.mp4'],
    ['nexus.camera', 'video/mp4;codecs=avc1', 'Videos', '.mp4'],
  ])('%s names a file with %s by what is in it', async (appId, mimeType, folder, ending) => {
    class Recorder extends MediaRecorder {
      static isTypeSupported = (type) => type === mimeType;
      constructor(stream, options) {
        super(stream, options);
        if (options?.mimeType && options.mimeType !== mimeType) throw new DOMException('no', 'NotSupportedError');
      }
      stop() {
        const { ondataavailable } = /** @type {any} */ (this);
        /** @type {any} */ (this).ondataavailable = () =>
          ondataavailable?.({ data: new Blob(['clip'], { type: mimeType }) });
        super.stop();
      }
    }
    vi.stubGlobal('MediaRecorder', Recorder);
    const { host, ctx } = await open(appId);
    const seen = messages(ctx);
    button(host, 'Video')?.click();
    const record =
      host.querySelector('.nx-camera-shutter') ?? button(host, 'Start Recording') ?? button(host, 'Record');
    record.click();
    await vi.waitFor(() => expect(record.className).toMatch(/is-(active|danger|recording)( |$)/));
    record.click();
    await vi.waitFor(() => expect(seen()).toHaveLength(1));
    const [file] = await system.vfs.list(`${system.vfs.home}/${folder}`);
    expect(file.name.slice(file.name.lastIndexOf('.'))).toBe(ending);
    expect(file.mime).toBe(mimeType.split(';')[0]);
  });

  it.each(['nexus.recorder', 'nexus.screenrecorder'])('%s says that the recording is not saved', async (appId) => {
    full();
    const { host, ctx } = await open(appId);
    const seen = messages(ctx);
    const record = button(host, 'Start Recording') ?? button(host, 'Record');
    record.click();
    await new Promise((r) => setTimeout(r, 50));
    record.click();
    await vi.waitFor(() => expect(seen()).toEqual([expect.stringContaining('could not be saved')]));
  });

  it('Camera saves no photo without a picture and keeps two photos of the same second', async () => {
    vi.spyOn(Date.prototype, 'getSeconds').mockReturnValue(7);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done(new Blob(['photo'])));
    const { host, ctx } = await open('nexus.camera');
    const seen = messages(ctx);
    const shutter = host.querySelector('.nx-camera-shutter');
    shutter.click();
    await vi.waitFor(() => expect(seen()).toEqual(['Camera']));
    Object.defineProperty(host.querySelector('video'), 'videoWidth', { value: 640 });
    for (const count of [2, 3]) {
      shutter.click();
      await vi.waitFor(() => expect(seen()).toHaveLength(count));
    }
    expect(await system.vfs.list(`${system.vfs.home}/Pictures`)).toHaveLength(2);
  });

  it('Camera says that a photo is not saved', async () => {
    full();
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done(new Blob(['photo'])));
    const { host, ctx } = await open('nexus.camera');
    const seen = messages(ctx);
    Object.defineProperty(host.querySelector('video'), 'videoWidth', { value: 640 });
    host.querySelector('.nx-camera-shutter').click();
    await vi.waitFor(() => expect(seen()).toEqual([expect.stringContaining('could not be saved')]));
  });

  it('Video says that a file cannot be opened', async () => {
    const alert = vi.fn();
    vi.stubGlobal('alert', alert);
    await open('nexus.video', { path: `${system.vfs.home}/Videos/gone.webm` });
    await vi.waitFor(() => expect(alert).toHaveBeenCalledWith(expect.stringContaining('gone.webm')));
  });
});

describe('Color Lab', () => {
  it('sets the accent color and says when a palette is not saved', async () => {
    const { host } = await open('nexus.colorlab');
    const field = host.querySelector('[aria-label="HEX"]');
    const type = (text) => {
      field.value = text;
      field.dispatchEvent(new Event('change'));
    };
    type('#123456');
    button(host, 'Use as OS Accent').click();
    await vi.waitFor(() => expect(system.settings.get('system', 'accent')).toBe('#123456'));
    type('no color');
    expect(field.value.toLowerCase()).toBe('#123456');

    const alert = vi.fn();
    vi.stubGlobal('alert', alert);
    vi.spyOn(system.vfs, 'writeFile').mockRejectedValue(new Error('disk full'));
    const { host: other } = await open('nexus.colorlab');
    button(other, 'Save to VFS').click();
    await vi.waitFor(() => expect(alert).toHaveBeenCalledWith(expect.stringContaining('could not be saved')));
  });

  it('keeps the color and the palette for a reload and says when copying fails', async () => {
    const { host, ctx, result, id } = await open('nexus.colorlab');
    const field = host.querySelector('[aria-label="HEX"]');
    field.value = 'ffaa00';
    field.dispatchEvent(new Event('change'));
    expect(field.value).toBe('#ffaa00');
    button(host, 'Generate').click();
    const set = (selector, value, type = 'input') => {
      const input = host.querySelector(selector);
      input.value = value;
      input.dispatchEvent(new Event(type));
    };
    set('#nx-contrast-txt', '#ff0000');
    set('[aria-label="Angle"]', '45');
    vi.stubGlobal('navigator', { clipboard: { writeText: () => Promise.reject(new Error('denied')) } });
    const notify = vi.spyOn(ctx, 'notify');
    button(host, 'Export CSS').click();
    await vi.waitFor(() => expect(JSON.stringify(notify.mock.calls)).toContain('Could not copy'));

    const restoredState = structuredClone(result.saveState());
    await system.lifecycle.close(id, { force: true });
    const again = await open('nexus.colorlab', { restoredState });
    expect(again.host.querySelector('[aria-label="HEX"]').value).toBe('#ffaa00');
    expect(again.host.querySelector('.nx-colorlab-palette-cell').textContent).toBe('#FFAA00');
    expect(again.host.querySelector('#nx-contrast-txt').value).toBe('#ff0000');
    expect(again.host.querySelector('.nx-colorlab-format[readonly][style]').value).toContain('linear-gradient(45deg');
  });

  it('opens a saved palette again, and no other file', async () => {
    const { host, ctx } = await open('nexus.colorlab');
    const cells = () => [...host.querySelectorAll('.nx-colorlab-palette-cell')].map((cell) => cell.textContent);
    const folder = `${dir}/Palettes`;
    button(host, 'Save to VFS').click();
    await vi.waitFor(async () => expect(await system.vfs.list(folder)).toHaveLength(1));
    const saved = cells();
    button(host, 'Generate').click();
    expect(cells()).not.toEqual(saved);
    const [{ path }] = await system.vfs.list(folder);
    ctx.dialog.openFile = async () => path;
    button(host, 'Open from VFS').click();
    await vi.waitFor(() => expect(cells()).toEqual(saved));

    ctx.dialog.alert = vi.fn(async () => {});
    await system.vfs.writeFile(path, '{"palette": ["#123456", "no color"]}');
    button(host, 'Open from VFS').click();
    await vi.waitFor(() => expect(ctx.dialog.alert).toHaveBeenCalledWith(expect.stringContaining('cannot be opened')));
    expect(cells()).toEqual(saved);
  });
});

describe('Diff Viewer', () => {
  it('shows the files it is started with and typed paths, and keeps both texts for a reload', async () => {
    await system.vfs.writeFile(`${dir}/a.txt`, 'one');
    await system.vfs.writeFile(`${dir}/b.txt`, 'two');
    const { host, ctx, result } = await open('nexus.diff', { fileA: `${dir}/a.txt` });
    await vi.waitFor(() => expect(host.textContent).toContain('one'));
    const right = host.querySelectorAll('input')[1];
    right.value = '~/Documents/b.txt';
    right.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(host.textContent).toContain('two'));
    const again = await open('nexus.diff', { restoredState: structuredClone(result.saveState()) });
    expect(again.host.textContent).toMatch(/one[^]*two/);

    const notify = vi.spyOn(ctx, 'notify');
    right.value = `${dir}/gone.txt`;
    right.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(notify).toHaveBeenCalledWith({ title: expect.stringContaining('gone.txt') }));
  });

  it('names the two files in the exported patch', async () => {
    await system.vfs.writeFile(`${dir}/a.txt`, 'one');
    await system.vfs.writeFile(`${dir}/b.txt`, 'two');
    const { host } = await open('nexus.diff', { fileA: `${dir}/a.txt`, fileB: `${dir}/b.txt` });
    await vi.waitFor(() => expect(host.textContent).toMatch(/one[^]*two/));
    const patches = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => (patches.push(blob), 'blob:patch'));
    button(host, 'Export Patch').click();
    expect(await patches[0].text()).toMatch(/^--- a\/a\.txt\n\+\+\+ b\/b\.txt\n/);
  });
});

describe('Paint', () => {
  beforeEach(() => {
    // jsdom has no canvas: a layer is any PNG here.
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done(new Blob(['png'])));
    vi.stubGlobal('createImageBitmap', async () => document.createElement('canvas'));
  });

  const pointer = (target, type, x = 10) =>
    target.dispatchEvent(
      Object.assign(new MouseEvent(type, { bubbles: true, button: 0, clientX: x }), { pointerId: 1 }),
    );

  it('goes back and forward through every step, and New starts without the old steps', async () => {
    vi.stubGlobal('confirm', () => true);
    const { host, result } = await open('nexus.paint');
    const width = () => JSON.parse(result.saveState().paintDoc).width;
    button(host, 'Resize Canvas...').click();
    const modal = await vi.waitFor(() => document.querySelector('.nx-modal') ?? expect.fail());
    modal.querySelector('input').value = '400';
    button(modal, 'Resize').click();
    await vi.waitFor(() => expect(width()).toBe(400));
    for (const [name, expected] of [
      ['Undo', 800],
      ['Redo', 400],
      ['Undo', 800],
    ]) {
      button(host, name).click();
      await vi.waitFor(() => expect(width()).toBe(expected));
    }
    button(host, 'File').click();
    const entry = [...document.querySelectorAll('[role="menuitem"]')].find((e) => /New/.test(e.textContent));
    entry.click();
    await vi.waitFor(() => expect(result.saveState().paintDoc).toBeNull());
    button(host, 'Redo').click();
    button(host, 'Undo').click();
    await new Promise((r) => setTimeout(r, 20));
    expect(result.saveState().paintDoc).toBeNull();
  });

  it('goes back two steps after two quick clicks, and forward again', async () => {
    const { host, result } = await open('nexus.paint');
    const width = () => JSON.parse(result.saveState().paintDoc).width;
    for (const next of [400, 200]) {
      button(host, 'Resize Canvas...').click();
      const modal = await vi.waitFor(() => document.querySelector('.nx-modal') ?? expect.fail());
      modal.querySelector('input').value = String(next);
      button(modal, 'Resize').click();
      await vi.waitFor(() => expect(width()).toBe(next));
      await vi.waitFor(() => expect(document.querySelector('.nx-modal')).toBeNull());
    }
    button(host, 'Undo').click();
    button(host, 'Undo').click();
    await vi.waitFor(() => expect(width()).toBe(800));
    for (const expected of [400, 200]) {
      button(host, 'Redo').click();
      await vi.waitFor(() => expect(width()).toBe(expected));
    }
  });

  it('gives the session the last change at once, and encodes nothing after the window is closed', async () => {
    const { id, host, ctx, result } = await open('nexus.paint');
    const width = () => JSON.parse(result.saveState().paintDoc).width;
    const resize = async (/** @type {number} */ next) => {
      button(host, 'Resize Canvas...').click();
      const modal = await vi.waitFor(() => document.querySelector('.nx-modal') ?? expect.fail());
      modal.querySelector('input').value = String(next);
      button(modal, 'Resize').click();
      await vi.waitFor(() => expect(host.textContent).toContain(`${next} × `));
    };
    const encoded = vi.spyOn(ctx.window, 'stateChanged');
    await resize(400);
    await vi.waitFor(() => expect(encoded).toHaveBeenCalled());
    await resize(200);
    expect(width()).toBe(200);
    const toBlob = vi.mocked(HTMLCanvasElement.prototype.toBlob).mockClear();
    await system.lifecycle.close(id, { force: true });
    await new Promise((r) => setTimeout(r, 400));
    expect(toBlob).not.toHaveBeenCalled();
  });

  it('does not draw after a click with the bucket', async () => {
    const lineTo = vi.fn();
    const context = document.createElement('canvas').getContext('2d');
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockImplementation(
      () => new Proxy(context, { get: (target, key) => (key === 'lineTo' ? lineTo : target[key]) }),
    );
    const { host } = await open('nexus.paint');
    const viewport = host.querySelector('.nx-paint-viewport');
    button(host, 'Flood Fill Bucket (G)').click();
    pointer(viewport, 'pointerdown');
    button(host, 'Round Brush (B)').click();
    pointer(viewport, 'pointermove', 50);
    expect(lineTo).not.toHaveBeenCalled();
    pointer(viewport, 'pointerdown');
    pointer(viewport, 'pointermove', 50);
    expect(lineTo).toHaveBeenCalled();
  });
});

describe('Present', () => {
  it('shows the slide in the presenter view; the slide show takes the keys and ends with the window', async () => {
    const { id, host } = await open('nexus.present');
    button(host, 'Presenter Mode').click();
    const modal = await vi.waitFor(() => document.querySelector('.nx-modal') ?? expect.fail());
    expect(modal.querySelector('.nx-presenter-current-preview').textContent).not.toBe('');
    button(modal, 'Close').click();

    button(host, 'Present').click();
    const show = document.querySelector('.nx-present-fullscreen-overlay');
    expect(document.activeElement).toBe(show);
    await system.lifecycle.close(id, { force: true });
    expect(document.querySelector('.nx-present-fullscreen-overlay')).toBeNull();
  });
});

describe('HTTP Client', () => {
  it('sends the parameters and empties the form for a new request', async () => {
    const fetch = vi.fn(async () => new Response('{"ok":true}', { headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetch);
    const { host } = await open('nexus.httpclient');
    const url = host.querySelector('input[type="text"]');
    url.value = 'https://api.example/items';
    host.querySelector('textarea[placeholder^="Query"]').value = 'limit=3';
    button(host, 'Send').click();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(String(fetch.mock.calls[0][0])).toContain('https://api.example/items?limit=3');
    const headers = host.querySelector('textarea[placeholder^="Headers"]');
    const token = host.querySelector('input[placeholder^="Bearer"]');
    headers.value = 'X-Secret: 1';
    token.value = 'my-token';
    button(host, 'New Request').click();
    expect(url.value).toBe('');
    expect(headers.value).not.toContain('X-Secret');
    expect(token.value).not.toBe('my-token');
  });

  it('the browser asks before a reload drops a typed request, and nothing of it is stored', async () => {
    const { host, ctx, result } = await open('nexus.httpclient');
    const asks = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
    expect(asks()).toBe(false);
    host.querySelector('.nx-http-request-item:nth-child(2)').click(); // a saved request is not typed text
    expect(asks()).toBe(false);
    host.querySelector('input[placeholder^="Bearer"]').value = 'my-token';
    expect(asks()).toBe(true);
    host.querySelector('.nx-http-request-item').click(); // keeps the token
    expect(asks()).toBe(true);
    expect(result.saveState).toBeUndefined();
    expect(await ctx.storage.kv.entries()).toEqual({});
    button(host, 'New Request').click();
    expect(asks()).toBe(false);
  });
});

describe('Hexword', () => {
  it('Enter submits the word and does not also press the focused letter key', async () => {
    const { host } = await open('nexus.hexword');
    const key = host.querySelector('[data-key="A"]');
    key.focus();
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    key.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(true);
  });
});

describe('Developer Tools', () => {
  it('decodes binary text with characters outside of ASCII', async () => {
    const { host } = await open('nexus.devtools');
    const [operation, action] = [...host.querySelectorAll('select')]
      .find((s) => s.querySelector('[value="binary"]'))
      .parentElement.querySelectorAll('select');
    const [input, output] = operation.closest('.nx-tool-layout').querySelectorAll('textarea');
    operation.value = 'binary';
    action.value = 'decode';
    input.value = '11000011 10100100';
    input.dispatchEvent(new Event('input'));
    await vi.waitFor(() => expect(output.value).toBe('ä'));
    input.value = '11000011 xyz';
    input.dispatchEvent(new Event('input'));
    await vi.waitFor(() => expect(output.value).toBe(''));
  });
});

describe('Terminal', () => {
  it('leaves the focus in the window that a command opened', async () => {
    const { host } = await open('nexus.terminal');
    const other = document.body.appendChild(document.createElement('input'));
    const input = await vi.waitFor(() => host.querySelector('[data-testid="term-input"]') ?? expect.fail());
    const run = (line) => {
      input.focus();
      input.value = line;
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    };
    run('echo first');
    await vi.waitFor(() => expect(document.activeElement).toBe(input));
    run('echo second');
    other.focus();
    await vi.waitFor(() => expect(host.textContent.match(/second/g)).toHaveLength(2));
    await new Promise((r) => setTimeout(r, 20));
    expect(document.activeElement).toBe(other);
  });

  it('two windows keep the aliases and the history of each other', async () => {
    const start = async () => {
      const { id, host, ctx } = await open('nexus.terminal');
      const input = await vi.waitFor(() => host.querySelector('[data-testid="term-input"]') ?? expect.fail());
      const run = async (line) => {
        input.value = line;
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        await vi.waitFor(() => expect(input.closest('[hidden]')).toBe(null));
      };
      return { id, ctx, run };
    };
    const one = await start();
    const two = await start();
    await one.run('alias one=pwd');
    await two.run('alias two=pwd');
    await two.run('unalias ll');
    await one.run('alias three=pwd');
    await system.lifecycle.close(one.id);
    await system.lifecycle.close(two.id);
    const { kv } = one.ctx.storage;
    await vi.waitFor(async () => {
      expect(await kv.get('history')).toEqual(
        expect.arrayContaining(['alias one=pwd', 'alias two=pwd', 'unalias ll', 'alias three=pwd']),
      );
      expect(Object.keys(await kv.get('aliases')).sort()).toEqual(['..', 'la', 'one', 'three', 'two']);
    });

    const later = await start();
    await later.run('history -c');
    await later.run('pwd');
    await system.lifecycle.close(later.id);
    await vi.waitFor(async () => expect(await kv.get('history')).toEqual(['pwd']));

    // Another browser tab writes at the same time.
    const last = await start();
    const names = Array.from({ length: 30 }, (_, i) => `tab${i}`);
    const otherTab = (async () => {
      for (const name of names) await kv.update('aliases', (stored) => ({ ...stored, [name]: 'pwd' }));
    })();
    for (const name of ['four', 'five', 'six']) await last.run(`alias ${name}=pwd`);
    await otherTab;
    await vi.waitFor(async () =>
      expect(Object.keys(await kv.get('aliases'))).toEqual(expect.arrayContaining([...names, 'four', 'five', 'six'])),
    );
  });
});

it('Graph Editor exports to a new file and leaves a picture with that name alone', async () => {
  const picture = `${system.vfs.home}/Pictures/graph.svg`;
  await system.vfs.writeFile(picture, 'mine', { createParents: true });
  const { host } = await open('nexus.graphlab');
  button(host, 'Export SVG').click();
  await vi.waitFor(async () => expect(await system.vfs.list(`${system.vfs.home}/Pictures`)).toHaveLength(2));
  expect(await system.vfs.readText(picture)).toBe('mine');
});

it('Breakout keeps an unsaved level over a test play, and asks before Back drops it', async () => {
  const { host, ctx } = await open('nexus.breakout');
  const press = (name) => [...host.querySelectorAll('button')].find((b) => b.textContent.trim() === name).click();
  const cell = () => host.querySelector('.nx-editor-cell')?.getAttribute('aria-label');
  ctx.dialog.confirm = vi.fn(async () => false);
  press('Level editor');
  host.querySelector('.nx-editor-cell').click();
  press('Test Play');
  expect(cell()).toBeUndefined();
  dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape' }));
  await vi.waitFor(() => press('Quit'));
  expect(cell()).toMatch(/Normal/);

  press('Back');
  await vi.waitFor(() => expect(ctx.dialog.confirm).toHaveBeenCalledTimes(1));
  expect(cell()).toMatch(/Normal/);
  ctx.dialog.confirm = vi.fn(async () => true);
  press('Back');
  await vi.waitFor(() => expect(cell()).toBeUndefined());
  press('Level editor');
  press('Back'); // nothing changed
  expect(ctx.dialog.confirm).toHaveBeenCalledTimes(1);
});

it('Breakout asks before a level replaces a saved one that the editor does not show', async () => {
  const path = `${system.vfs.home}/.config/breakout/custom-level.json`;
  const { host, ctx } = await open('nexus.breakout');
  const press = (name) => [...host.querySelectorAll('button')].find((b) => b.textContent.trim() === name).click();
  const paint = () => host.querySelector('.nx-editor-grid button').click();
  ctx.dialog.alert = vi.fn(async () => {});
  ctx.dialog.confirm = vi.fn(async () => false);
  press('Level editor');
  paint();
  press('Save VFS');
  await vi.waitFor(() => expect(ctx.dialog.alert).toHaveBeenCalledTimes(1));
  const mine = await system.vfs.readText(path);
  press('Save VFS'); // its own level
  await vi.waitFor(() => expect(ctx.dialog.alert).toHaveBeenCalledTimes(2));
  expect(ctx.dialog.confirm).not.toHaveBeenCalled();

  press('Back');
  await vi.waitFor(() => press('Level editor')); // empty again
  press('Save VFS');
  await vi.waitFor(() => expect(ctx.dialog.confirm).toHaveBeenCalledTimes(1));
  expect(await system.vfs.readText(path)).toBe(mine);
  press('Load VFS');
  await vi.waitFor(() => expect(ctx.dialog.alert).toHaveBeenCalledTimes(3));
  paint();
  press('Save VFS');
  await vi.waitFor(() => expect(ctx.dialog.alert).toHaveBeenCalledTimes(4));
  expect(ctx.dialog.confirm).toHaveBeenCalledTimes(1);
});

it('Breakout asks before Load, Clear and closing the window drop an unsaved level', async () => {
  const { host, ctx, id } = await open('nexus.breakout');
  const press = (name) => [...host.querySelectorAll('button')].find((b) => b.textContent.trim() === name).click();
  const cell = () => host.querySelector('.nx-editor-cell').getAttribute('aria-label');
  const isAsked = (times) => vi.waitFor(() => expect(ctx.dialog.confirm).toHaveBeenCalledTimes(times));
  ctx.dialog.alert = vi.fn(async () => {});
  ctx.dialog.confirm = vi.fn(async () => false);
  press('Level editor');
  press('Save VFS'); // an empty level
  await vi.waitFor(() => expect(ctx.dialog.alert).toHaveBeenCalledTimes(1));
  host.querySelector('.nx-editor-cell').click();
  press('Clear');
  await isAsked(1);
  press('Load VFS');
  await isAsked(2);
  expect(await system.lifecycle.close(id)).toBe(false);
  expect(ctx.dialog.confirm).toHaveBeenCalledTimes(3);
  expect(cell()).toMatch(/Normal/);

  ctx.dialog.confirm = vi.fn(async () => true);
  press('Clear');
  await vi.waitFor(() => expect(cell()).not.toMatch(/Normal/));
  expect(await system.lifecycle.close(id)).toBe(true);
  expect(ctx.dialog.confirm).toHaveBeenCalledTimes(1); // the empty level is saved
});
