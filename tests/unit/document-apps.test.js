// @vitest-environment jsdom
// The document apps must never lose what is in a file or in an open window.
import { locks } from 'node:worker_threads';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InputManager } from '../../src/games/engine/input.js';
import { bootAllApps, stubBrowserGaps } from '../helpers/all-apps.js';
import { runNumberMemory } from '../../src/apps/reaction/tests.js';
import { createPixelDoc, serializePixelDoc } from '../../src/apps/pixelart/model.js';
import { SpreadsheetModel } from '../../src/apps/sheets/model.js';
import { SYNTH_PRESETS } from '../../src/apps/synth/presets.js';
import { formatOf, htmlToText } from '../../src/apps/write/model.js';

let system;
/** @type {Map<string, any>} */
let mounted;
/** @type {any} */
let dialog;
/** @type {any} */
let win;
let dir;
const onMount = (m, result, [, ctx]) => (({ dialog, window: win } = ctx), mounted.set(m.id, result), result);
beforeEach(async () => {
  stubBrowserGaps();
  mounted = new Map();
  ({ system } = await bootAllApps({ onMount }));
  dir = `${system.vfs.home}/Documents`;
});
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await system?.stop();
  document.body.innerHTML = '';
});

/** Opens a file the way Files does and waits until the app has mounted. */
async function openFile(appId, name, data) {
  const path = `${dir}/${name}`;
  await system.vfs.writeFile(path, data);
  await system.lifecycle.launch(appId, { intent: { action: 'open', path } });
  await vi.waitFor(() => expect(mounted.has(appId)).toBe(true));
  return path;
}

describe('opening files', () => {
  it.each([
    ['nexus.write', 'a.ndoc', { title: 'My text', content: '<p>x</p>' }, 'doc'],
    ['nexus.whiteboard', 'a.nboard', { title: 'My board', elements: [] }, 'board'],
    ['nexus.mindmap', 'a.nmap', { title: 'My map', root: { id: 'root', text: 'My map' } }, 'mapData'],
  ])('%s shows a file opened from Files, also one stored as bytes', async (appId, name, data, key) => {
    await openFile(appId, name, new Blob([JSON.stringify(data)]));
    const state = mounted.get(appId).saveState();
    expect(JSON.parse(state[key]).title).toBe(data.title);
    expect(state.path).toBe(`${dir}/${name}`);
  });

  it.each([
    ['nexus.write', 'a.ndoc'],
    ['nexus.whiteboard', 'a.nboard'],
    ['nexus.mindmap', 'a.nmap'],
    ['nexus.present', 'a.npresent'],
  ])('%s does not take a damaged file as the save target', async (appId, name) => {
    const alert = vi.fn();
    vi.stubGlobal('alert', alert);
    await openFile(appId, name, '{"title": "cut of');
    expect(mounted.get(appId).saveState().path).toBeNull();
    expect(alert).toHaveBeenCalledWith(expect.stringContaining(`“${name}” cannot be opened`));
  });

  it('Pixel Art is ready only when it shows the file: a save before that wiped it', async () => {
    const path = `${dir}/a.npixel`;
    await system.vfs.writeFile(path, serializePixelDoc(createPixelDoc('My sprite', 32, 32)));
    const read = system.vfs.readFile.bind(system.vfs);
    vi.spyOn(system.vfs, 'readFile').mockImplementation(async (...args) => {
      if (args[0] === path) await new Promise((r) => setTimeout(r, 50));
      return read(...args);
    });
    await system.lifecycle.launch('nexus.pixelart', { intent: { action: 'open', path } });
    await vi.waitFor(() => expect(mounted.has('nexus.pixelart')).toBe(true));
    expect(JSON.parse(mounted.get('nexus.pixelart').saveState().doc).title).toBe('My sprite');
  });

  // Saving such a text would destroy it.
  const latin1 = new Blob([new Uint8Array([0x47, 0x72, 0xfc, 0xdf, 0x65])]);
  it.each([
    ['nexus.write', 'old.txt'],
    ['nexus.mindmap', 'old.md'],
    ['nexus.present', 'old.md'],
  ])('%s does not open text that is not UTF-8', async (appId, name) => {
    const alert = vi.fn();
    vi.stubGlobal('alert', alert);
    await openFile(appId, name, latin1);
    expect(mounted.get(appId).saveState().path).toBeNull();
    expect(alert).toHaveBeenCalledWith(expect.stringContaining(`“${name}” cannot be opened`));
  });

  it('Sheets opens an old CSV that is not UTF-8, and says when a file is no table', async () => {
    const alert = vi.fn();
    vi.stubGlobal('alert', alert);
    await openFile('nexus.sheets', 'Größe.csv', latin1);
    const { doc, dirty } = mounted.get('nexus.sheets').saveState();
    expect([JSON.parse(doc).title, JSON.parse(doc).sheets[0].cells['0:0'].raw, dirty]).toEqual([
      'Größe',
      'Grüße',
      false,
    ]);
    mounted.delete('nexus.sheets');
    await openFile('nexus.sheets', 'photo.csv', new Blob([new Uint8Array([0x89, 0x50, 0, 0, 1])]));
    expect(alert).toHaveBeenCalledWith(expect.stringContaining('“photo.csv” cannot be opened'));
    expect(JSON.parse(mounted.get('nexus.sheets').saveState().doc).sheets).toHaveLength(1);
  });

  it('Sheets splits a .tsv only at the tabs', async () => {
    await openFile('nexus.sheets', 'a.tsv', 'Meier, Anna, Dr.\t1,5');
    const { cells } = JSON.parse(mounted.get('nexus.sheets').saveState().doc).sheets[0];
    expect([cells['0:0'].raw, cells['1:0'].raw]).toEqual(['Meier, Anna, Dr.', '1.5']);
  });

  it('Code does not open text that is not UTF-8', async () => {
    await system.vfs.mkdir(`${system.vfs.home}/Projects`).catch(() => {});
    await system.vfs.writeFile(`${system.vfs.home}/Projects/index.html`, latin1);
    await system.lifecycle.launch('nexus.code');
    await vi.waitFor(() => expect(mounted.has('nexus.code')).toBe(true));
    expect(document.querySelector('.nx-code-tab')).toBeNull();
  });

  it('Present keeps a Markdown file Markdown', async () => {
    const path = await openFile('nexus.present', 'talk.md', '# Talk');
    const text = await vi.waitFor(() => {
      const el = /** @type {HTMLTextAreaElement | null} */ (document.querySelector('.nx-present textarea'));
      if (el?.value !== '# Talk') throw new Error('not loaded');
      return el;
    });
    text.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true }));
    await new Promise((r) => setTimeout(r, 100));
    expect(await system.vfs.readText(path)).toBe('# Talk');
  });

  it('Present prints every slide, also what was typed a moment ago', async () => {
    await openFile('nexus.present', 'talk.md', '# One\n\n---\n\n# Two');
    const text = await vi.waitFor(() => {
      const el = /** @type {HTMLTextAreaElement | null} */ (document.querySelector('.nx-present textarea'));
      if (!el?.value.includes('Two')) throw new Error('not loaded');
      return el;
    });
    text.value += '\n\n---\n\n# Three';
    text.dispatchEvent(new Event('input', { bubbles: true }));
    const paper = () => [...document.querySelectorAll('body > .nx-present-print h1')].map((el) => el.textContent);
    /** @type {any[]} */
    const printed = [];
    // As a browser does it: both events come from print() itself.
    vi.stubGlobal('print', () => {
      window.dispatchEvent(new Event('beforeprint'));
      printed.push(paper());
      window.dispatchEvent(new Event('afterprint'));
    });
    const button = [...document.querySelectorAll('.nx-present button')].find((b) => b.textContent === 'Print / PDF');
    /** @type {HTMLElement} */ (button).click();
    await vi.waitFor(() => expect(printed).toEqual([['One', 'Two', 'Three']]));
    expect(paper()).toEqual([]);
  });

  it('Write keeps the format and the line breaks of text files', () => {
    expect(['a.ndoc', 'A.MD', 'a.HTM', 'a.log'].map(formatOf)).toEqual(['ndoc', 'markdown', 'html', 'text']);
    const page = document.createElement('div');
    page.innerHTML = '<p>one<br>two</p><p><br></p><ul><li>a</li><li>b</li></ul>';
    expect(htmlToText(page)).toBe('one\ntwo\n\na\nb');
  });
});

describe('Write saves an HTML file', () => {
  const head = '<head><style>p { color: red }</style><script>window.hacked = 1</script></head>';
  const page = () => /** @type {HTMLElement} */ (document.querySelector('.nx-write [contenteditable]'));
  const edit = () => {
    page().querySelector('p')?.append('!');
    page().dispatchEvent(new Event('input', { bubbles: true }));
    page().dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true }));
  };

  it('with the head and the styles it had, and runs none of its scripts', async () => {
    const path = await openFile(
      'nexus.write',
      'page.html',
      `<!DOCTYPE html>\n<html lang="de">${head}<body class="a"><p>one</p></body></html>`,
    );
    edit();
    const saved = `<!DOCTYPE html>\n<html lang="de">${head}<body class="a"><p>one!</p></body></html>`;
    await vi.waitFor(async () => expect(await system.vfs.readText(path)).toBe(saved));
    expect(/** @type {any} */ (window).hacked).toBeUndefined();
  });

  it('without adding a head to a fragment', async () => {
    const path = await openFile('nexus.write', 'part.html', '<p>one</p>');
    edit();
    await vi.waitFor(async () => expect(await system.vfs.readText(path)).toBe('<p>one!</p>'));
  });

  it('only after a question when parts of the body would be lost', async () => {
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    const html = '<p>one</p><form><input></form>';
    const path = await openFile('nexus.write', 'form.html', html);
    edit();
    await vi.waitFor(() => expect(confirm).toHaveBeenCalledOnce());
    expect(mounted.get('nexus.write').saveState().dirty).toBe(true);
    expect(await system.vfs.readText(path)).toBe(html);
    confirm.mockReturnValue(true);
    edit();
    await vi.waitFor(async () => expect(await system.vfs.readText(path)).toContain('one!!'));
  });
});

describe('unsaved work', () => {
  /** @param {string} selector @param {string} event */
  function type(selector, event, value = 'changed') {
    const el = /** @type {HTMLInputElement} */ (document.querySelector(selector));
    el.value = value;
    el.dispatchEvent(new Event(event, { bubbles: true }));
  }
  /** Changes the document in the open window of an app. */
  const change = {
    'nexus.write': () => type('.nx-write input', 'input'),
    'nexus.whiteboard': () => type('.nx-whiteboard input', 'input'),
    'nexus.mindmap': () => type('.nx-mindmap input', 'input'),
    'nexus.present': () => type('.nx-present textarea', 'input'),
    'nexus.sheets': () => type('.nx-sheets-formula', 'blur'),
    'nexus.pixelart': () => type('.nx-pixelart-timeline select', 'change', '4'),
  };

  it.each(Object.keys(change))('%s asks before it closes, and gets the work back after a reload', async (appId) => {
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    const clean = await system.lifecycle.launch(appId);
    expect(await system.lifecycle.close(clean)).toBe(true);
    expect(confirm).not.toHaveBeenCalled();

    const id = await system.lifecycle.launch(appId);
    change[appId]();
    expect(await system.lifecycle.close(id)).toBe(false);
    expect(confirm).toHaveBeenCalledOnce();
    const state = mounted.get(appId).saveState();
    expect(state.dirty).toBe(true);
    await system.lifecycle.close(id, { force: true });

    const restored = await system.lifecycle.launch(appId, { restoredState: structuredClone(state) });
    expect(JSON.stringify(mounted.get(appId).saveState())).toMatch(/changed|fps[^,]*4/);
    expect(await system.lifecycle.close(restored)).toBe(false);
    confirm.mockReturnValue(true);
    expect(await system.lifecycle.close(restored)).toBe(true);
  });

  const files = [
    ['nexus.write', 'a.ndoc', '{"title": "Old", "content": "<p>x</p>"}'],
    ['nexus.present', 'a.npresent', '{"title": "Old", "source": "# Old"}'],
    ['nexus.whiteboard', 'a.nboard', '{"title": "Old", "elements": []}'],
    ['nexus.mindmap', 'a.nmap', '{"title": "Old", "root": {"id": "root", "text": "Old"}}'],
    ['nexus.pixelart', 'a.npixel', serializePixelDoc(createPixelDoc('Old', 16, 16))],
    ['nexus.sheets', 'a.nsheet', JSON.stringify(Object.assign(new SpreadsheetModel(), { title: 'Old' }).toJSON())],
  ];
  const pressSave = () =>
    document
      .querySelector(
        '.nx-write [contenteditable], .nx-present textarea, .nx-whiteboard, .nx-mindmap, .nx-pixelart, .nx-sheets',
      )
      ?.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true }));

  it.each(files)('%s asks before a restored document replaces a newer file', async (appId, name, data) => {
    const path = await openFile(appId, name, data);
    await vi.waitFor(() => expect(JSON.stringify(mounted.get(appId).saveState())).toContain('Old'));
    change[appId]();
    const restoredState = structuredClone(mounted.get(appId).saveState());
    await system.stop();
    document.body.innerHTML = '';
    ({ system } = await bootAllApps({ onMount }));
    await system.vfs.writeFile(path, 'newer');
    await system.lifecycle.launch(appId, { restoredState });
    dialog.confirm = vi.fn(async () => false);
    pressSave();
    await vi.waitFor(() =>
      expect(dialog.confirm).toHaveBeenCalledWith(expect.stringContaining(`“${name}” was changed`)),
    );
    expect(await system.vfs.readText(path)).toBe('newer');

    await system.vfs.writeFile(path, data); // as this window knows it
    dialog.confirm.mockClear();
    win.stateChanged = vi.fn();
    pressSave();
    await vi.waitFor(() => expect(mounted.get(appId).saveState().dirty).toBe(false));
    expect(await system.vfs.readText(path)).toMatch(/changed|fps[^,]*4/);
    expect(dialog.confirm).not.toHaveBeenCalled();
    expect(win.stateChanged).toHaveBeenCalled(); // or a reload brings the unsaved copy back
  });

  it.each(files)('%s follows its file', async (appId, name, data) => {
    let path = await openFile(appId, name, data);
    const shown = () => JSON.stringify(mounted.get(appId).saveState());
    await vi.waitFor(() => expect(shown()).toContain('Old'));
    await system.vfs.writeFile(path, data.replaceAll('Old', 'New')); // another window saves
    await vi.waitFor(() => expect(shown()).toContain('New'));
    await system.vfs.move(path, (path = `${dir}/b-${name}`));
    expect(mounted.get(appId).saveState().path).toBe(path);
    expect(mounted.get(appId).saveState().dirty).toBe(false);
    await system.vfs.trash(path);
    expect(mounted.get(appId).saveState().dirty).toBe(true); // the document is in no file now
  });

  it.each(files)('%s keeps its document when the new version cannot be opened', async (appId, name, data) => {
    const path = await openFile(appId, name, data);
    const state = () => mounted.get(appId).saveState();
    await vi.waitFor(() => expect(JSON.stringify(state())).toContain('Old'));
    dialog.alert = vi.fn();
    await system.vfs.writeFile(path, '{"of": "another app"}');
    await vi.waitFor(() => expect(dialog.alert).toHaveBeenCalled());
    await vi.waitFor(() => expect(state()).toMatchObject({ path, dirty: true })); // the only copy
    dialog.confirm = vi.fn(async () => false);
    pressSave();
    await vi.waitFor(() => expect(dialog.confirm).toHaveBeenCalledWith(expect.stringContaining('was changed')));
    expect(await system.vfs.readText(path)).toBe('{"of": "another app"}');
  });

  const withOpen = files.filter(([appId]) => appId !== 'nexus.sheets'); // opens files only from Files
  it.each(withOpen)('%s still knows its file after another one could not be opened', async (appId, name, data) => {
    const path = await openFile(appId, name, data);
    await vi.waitFor(() => expect(JSON.stringify(mounted.get(appId).saveState())).toContain('Old'));
    await system.vfs.writeFile(`${dir}/damaged-${name}`, '{');
    dialog.openFile = vi.fn(async () => `${dir}/damaged-${name}`);
    dialog.alert = vi.fn();
    const open = () =>
      [...document.querySelectorAll('button, [role=menuitem]')].find((e) => /^Open/.test(e.textContent));
    if (!open()) /** @type {HTMLElement} */ (document.querySelector('[title=File]')).click();
    /** @type {HTMLElement} */ (open()).click();
    await vi.waitFor(() => expect(dialog.alert).toHaveBeenCalled());
    change[appId]();
    await system.vfs.writeFile(path, 'newer');
    dialog.confirm = vi.fn(async () => false);
    pressSave();
    await vi.waitFor(() => expect(dialog.confirm).toHaveBeenCalled());
    expect(await system.vfs.readText(path)).toBe('newer');
  });

  it.each([
    ['nexus.whiteboard', 'a.nboard', { title: 'My board', elements: [] }],
    ['nexus.mindmap', 'a.nmap', { title: 'My map', root: { id: 'root', text: 'My map' } }],
    ['nexus.write', 'a.ndoc', { title: 'My text', content: '<p>x</p>' }],
    ['nexus.pixelart', 'a.npixel', createPixelDoc('My sprite', 32, 32)],
  ])(
    '%s has unsaved work after a saved change was undone, and a new document has its own history',
    async (appId, name, data) => {
      // jsdom has none; as in a browser, the command changes the page.
      document.execCommand = vi.fn(() => !document.querySelector('.nx-write-page')?.append('!'));
      await openFile(appId, name, JSON.stringify(data));
      const press = (key, ctrlKey = false) =>
        document
          .querySelector('.nx-write [contenteditable], .nx-whiteboard, .nx-mindmap, .nx-pixelart')
          ?.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey, bubbles: true, cancelable: true }));
      const button = (label) =>
        /** @type {HTMLElement} */ ([...document.querySelectorAll('button')].find((b) => b.textContent === label));
      const dirty = () => mounted.get(appId).saveState().dirty;
      /** @type {Record<string, () => unknown>} */
      const change = {
        'nexus.pixelart': () => button('Add frame').click(),
        'nexus.whiteboard': () => {
          press('s');
          const canvas = document.querySelector('.nx-whiteboard-viewport');
          canvas?.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
        },
        'nexus.mindmap': () => press('Tab'),
        'nexus.write': () => document.querySelector('.nx-write-toolbar select')?.dispatchEvent(new Event('change')),
      };
      change[appId]();
      expect(dirty()).toBe(true);
      press('s', true);
      await vi.waitFor(() => expect(dirty()).toBe(false));
      press('z', true); // the file still has the change
      expect(dirty()).toBe(true);

      vi.stubGlobal('confirm', () => true);
      change[appId]();
      /** @type {HTMLElement | null} */ (document.querySelector('[title=File]'))?.click();
      const item = [...document.querySelectorAll('[role=menuitem]')].find((e) => e.textContent?.startsWith('New '));
      /** @type {HTMLElement} */ (item ?? button('New')).click();
      await vi.waitFor(() => expect(dirty()).toBe(false));
      press('z', true); // must not bring the document before back
      expect(dirty()).toBe(false);
    },
  );

  describe('Code', () => {
    let path;
    beforeEach(async () => {
      Object.defineProperty(navigator, 'locks', { value: locks, configurable: true }); // jsdom has none
      document.execCommand = () => false; // CodeMirror reads the selection with it, jsdom has none
      path = `${system.vfs.home}/Projects/site/index.html`;
      await system.vfs.writeFile(path, 'x', { createParents: true });
    });
    /** Opens Code. @returns {Promise<{ id: string, editor: any }>} */
    async function openCode() {
      const id = await system.lifecycle.launch('nexus.code');
      const { EditorView } = await import('@codemirror/view');
      const editor = await vi.waitFor(() => {
        const host = [...document.querySelectorAll('.nx-code-editor-host')].at(-1); // of the newest window
        const el = host?.shadowRoot?.querySelector('.cm-editor');
        const view = el && EditorView.findFromDOM(/** @type {HTMLElement} */ (el));
        if (!view) throw new Error('no editor');
        return view;
      });
      return { id, editor };
    }

    it('asks before it closes a changed file', async () => {
      const confirm = vi.fn(() => false);
      vi.stubGlobal('confirm', confirm);
      const { id, editor } = await openCode();
      editor.dispatch({ changes: { from: 0, insert: 'y' } });
      /** @type {HTMLElement} */ (document.querySelector('.nx-code-tab-close')).click();
      await vi.waitFor(() => expect(confirm).toHaveBeenCalledOnce());
      expect(document.querySelector('.nx-code-tab')).not.toBeNull();
      expect(await system.lifecycle.close(id)).toBe(false);
    });

    it('compares a file with Windows line ends without a false note, and gives its name', async () => {
      await system.vfs.writeFile(path, 'a\r\nb\r\n');
      const patches = /** @type {Blob[]} */ ([]);
      vi.spyOn(URL, 'createObjectURL').mockImplementation(
        (blob) => (patches.push(/** @type {Blob} */ (blob)), 'blob:x'),
      );
      const { editor } = await openCode();
      editor.dispatch({ changes: { from: 0, insert: 'y' } });
      /** @type {HTMLElement} */ (document.querySelector('[title="Split Editor"]')).click();
      expect(document.querySelector('.nx-diff-stats')?.textContent).toBe('+1 -1');
      /** @type {HTMLElement} */ (document.querySelector('[title="Export .patch unified diff"]')).click();
      expect(await patches[0].text()).toContain('--- a/index.html\n+++ b/index.html\n');
    });

    it('brings unsaved text back after a reload, until it is thrown away', async () => {
      const first = await openCode();
      first.editor.dispatch({ changes: { from: 0, insert: 'y' } });
      await system.lifecycle.close(first.id, { force: true });

      const second = await openCode();
      expect(second.editor.state.doc.toString()).toBe('yx');
      expect(document.querySelector('.nx-code-tab-dirty')).not.toBeNull();
      expect(await system.vfs.readText(path)).toBe('x');
      vi.stubGlobal('confirm', () => true);
      expect(await system.lifecycle.close(second.id)).toBe(true);

      expect((await openCode()).editor.state.doc.toString()).toBe('x');
    });

    it('brings the text back when its file and folder are gone, and can save it', async () => {
      const first = await openCode();
      first.editor.dispatch({ changes: { from: 0, insert: 'y' } });
      await system.lifecycle.close(first.id, { force: true });
      await system.vfs.deletePermanently(`${system.vfs.home}/Projects/site`);
      const { editor } = await openCode();
      expect(editor.state.doc.toString()).toBe('yx');
      editor.dom.dispatchEvent(
        new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, composed: true }),
      );
      await vi.waitFor(async () => expect(await system.vfs.readText(path)).toBe('yx'));
    });

    const edit = (editor, text) => editor.dispatch({ changes: { from: 0, insert: text } });
    const save = (editor) =>
      editor.dom.dispatchEvent(
        new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, composed: true }),
      );
    const dirtyTabs = () => document.querySelectorAll('.nx-code-tab-dirty').length;

    it('asks before it replaces the version of another window', async () => {
      const { editor } = await openCode();
      edit(editor, 'y');
      await system.vfs.writeFile(path, 'newer');
      dialog.confirm = vi.fn(async () => false);
      save(editor);
      await vi.waitFor(() =>
        expect(dialog.confirm).toHaveBeenCalledWith(expect.stringContaining('“index.html” was changed')),
      );
      expect(await system.vfs.readText(path)).toBe('newer');
      expect([editor.state.doc.toString(), dirtyTabs()]).toEqual(['yx', 1]);

      dialog.confirm.mockResolvedValue(true);
      save(editor);
      await vi.waitFor(async () => expect(await system.vfs.readText(path)).toBe('yx'));
      await vi.waitFor(() => expect(dirtyTabs()).toBe(0));
      edit(editor, 'z'); // its own version now
      save(editor);
      await vi.waitFor(async () => expect(await system.vfs.readText(path)).toBe('zyx'));
      expect(dialog.confirm).toHaveBeenCalledTimes(2);
    });

    it('asks at the draft of an older version only when the file has changed since', async () => {
      const draft = { path, base: 'x', text: 'yx', owner: 'gone', id: 'old' }; // earlier versions kept no mark
      for (const [disk, questions] of /** @type {const} */ ([
        ['x', 0],
        ['newer', 1],
      ])) {
        await system.vfs.writeFile(path, disk);
        await system.db.put('kv', { scope: 'nexus.code', key: 'draft:old', value: draft });
        const { id, editor } = await openCode();
        dialog.confirm = vi.fn(async () => true);
        await vi.waitFor(() => expect(editor.state.doc.toString()).toBe('yx'));
        save(editor);
        await vi.waitFor(async () => expect(await system.vfs.readText(path)).toBe('yx'));
        expect(dialog.confirm).toHaveBeenCalledTimes(questions);
        await vi.waitFor(() => expect(dirtyTabs()).toBe(0));
        await system.lifecycle.close(id);
      }
    });

    it('each tab follows its own file', async () => {
      const { editor } = await openCode();
      const project = `${system.vfs.home}/Projects/site`;
      await system.vfs.writeFile(path, 'new'); // another window saves
      await vi.waitFor(() => expect(editor.state.doc.toString()).toBe('new'));
      expect(dirtyTabs()).toBe(0);

      edit(editor, 'y');
      await system.vfs.move(project, `${project}-2`);
      await system.vfs.rename(`${project}-2/index.html`, 'page.html');
      await vi.waitFor(() => expect(document.querySelector('.nx-code-tab')?.textContent).toBe('page.html'));
      save(editor);
      await vi.waitFor(async () => expect(await system.vfs.readText(`${project}-2/page.html`)).toBe('ynew'));
      expect(await system.vfs.exists(path)).toBe(false);

      await vi.waitFor(() => expect(dirtyTabs()).toBe(0));
      await system.vfs.trash(`${project}-2`);
      await vi.waitFor(() => expect(dirtyTabs()).toBe(1)); // the text is in no file now
    });

    it('opens unsaved text from before a reload in one of two windows that start together', async () => {
      const first = await openCode();
      edit(first.editor, 'y');
      await system.lifecycle.close(first.id, { force: true });
      await Promise.all([system.lifecycle.launch('nexus.code'), system.lifecycle.launch('nexus.code')]);
      await vi.waitFor(() => expect(document.querySelectorAll('.nx-code-tab')).toHaveLength(2));
      expect(dirtyTabs()).toBe(1); // the other one shows the file
    });

    it('opens two unsaved texts of one file in two windows that start one after the other', async () => {
      const windows = [await openCode(), await openCode()];
      edit(windows[0].editor, 'A');
      edit(windows[1].editor, 'B');
      for (const { id } of windows) await system.lifecycle.close(id, { force: true });
      for (let i = 0; i < 2; i++) await system.lifecycle.launch('nexus.code');
      await vi.waitFor(() => expect(dirtyTabs()).toBe(2));
    });

    it('asks before unsaved text from before a reload replaces a newer file, also after a second reload', async () => {
      const first = await openCode();
      edit(first.editor, 'y');
      await system.lifecycle.close(first.id, { force: true });
      await system.vfs.writeFile(path, 'newer');
      const second = await openCode();
      expect(second.editor.state.doc.toString()).toBe('yx');
      await system.lifecycle.close(second.id, { force: true });

      const { editor } = await openCode();
      expect(editor.state.doc.toString()).toBe('yx');
      dialog.confirm = vi.fn(async () => false);
      save(editor);
      await vi.waitFor(() => expect(dialog.confirm).toHaveBeenCalled());
      expect(await system.vfs.readText(path)).toBe('newer');

      await system.vfs.writeFile(path, 'x'); // the version the text is based on
      dialog.confirm.mockClear();
      save(editor);
      await vi.waitFor(async () => expect(await system.vfs.readText(path)).toBe('yx'));
      expect(dialog.confirm).not.toHaveBeenCalled();
    });
  });

  it('a clean window shows the current file after a reload, not its old copy', async () => {
    const path = await openFile('nexus.write', 'a.txt', 'old');
    const restoredState = mounted.get('nexus.write').saveState();
    await system.vfs.writeFile(path, 'new');
    await system.lifecycle.launch('nexus.write', { restoredState });
    expect(mounted.get('nexus.write').saveState().doc).toContain('new');
  });

  it('Sheets saves a workbook and opens it again', async () => {
    const path = await openFile('nexus.sheets', 'a.nsheet', '');
    change['nexus.sheets']();
    document
      .querySelector('.nx-sheets')
      ?.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true }));
    await vi.waitFor(() => expect(mounted.get('nexus.sheets').saveState()).toMatchObject({ path, dirty: false }));
    await system.lifecycle.launch('nexus.sheets', { intent: { action: 'open', path } });
    expect(mounted.get('nexus.sheets').saveState().doc).toContain('changed');
  });

  it('Sheets copies a formula with Ctrl+C and Ctrl+V, and a text of another app as it is', async () => {
    const model = new SpreadsheetModel();
    model.setCell('sheet1', 0, 0, '=B1*2');
    model.setCell('sheet1', 1, 1, '21');
    await openFile('nexus.sheets', 'a.nsheet', JSON.stringify(model.toJSON()));
    const grid = Object.assign(document.querySelector('.nx-sheets-viewport'), { scrollTo: () => {} }); // jsdom has none
    const press = (key, ctrlKey = false) => grid.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey, bubbles: true })); // prettier-ignore
    const cells = () => JSON.parse(mounted.get('nexus.sheets').saveState().doc).sheets[0].cells;
    let text = '';
    vi.spyOn(system.clipboard, 'writeText').mockImplementation(async (value) => void (text = value));
    const paste = () => document.body.dispatchEvent(Object.assign(new Event('paste', { bubbles: true }), { clipboardData: { getData: () => text } })); // prettier-ignore
    grid.focus();
    press('c', true);
    press('ArrowDown');
    paste();
    await vi.waitFor(() => expect(cells()['0:1']).toMatchObject({ raw: '=B2*2', value: 42 }));
    text = 'from outside';
    paste();
    await vi.waitFor(() => expect(cells()['0:1'].raw).toBe('from outside'));
  });
});

describe('Paint', () => {
  /** @type {string[]} */
  let loaded;
  beforeEach(() => {
    // jsdom decodes no images and has no canvas.
    loaded = [];
    vi.stubGlobal(
      'Image',
      class {
        naturalWidth = 40;
        naturalHeight = 30;
        src = '';
        async decode() {
          loaded.push(this.src);
          if (!/^(data|blob):/.test(this.src)) throw new Error('no image');
        }
      },
    );
    URL.createObjectURL = () => 'blob:photo';
    URL.revokeObjectURL = () => {};
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,QUJD');
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done, type) =>
      done(new Blob(['bytes'], { type })),
    );
  });
  const paint = () => /** @type {HTMLElement} */ (document.querySelector('.nx-paint'));
  const save = () => paint().dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true }));

  it('opens an image from Files and saves it as an image', async () => {
    const path = await openFile('nexus.paint', 'photo.jpg', new Blob(['old'], { type: 'image/jpeg' }));
    expect(loaded).toEqual(['blob:photo']);
    save();
    const saved = await vi.waitFor(async () => {
      const blob = await system.vfs.readFile(path);
      expect(await blob.text()).toBe('bytes');
      return blob;
    });
    expect(saved.type).toBe('image/jpeg');
  });

  it('still opens an image that an old version saved as text', async () => {
    await openFile('nexus.paint', 'old.png', 'data:image/png;base64,QUJD');
    expect(loaded).toEqual(['data:image/png;base64,QUJD']);
  });

  it('gets an unsaved painting back after a reload, with its layers', async () => {
    vi.stubGlobal('confirm', () => false);
    const id = await system.lifecycle.launch('nexus.paint');
    /** @type {HTMLElement} */ (paint().querySelector('[title="Add Layer"]')).click();
    expect(await system.lifecycle.close(id)).toBe(false);
    const restoredState = structuredClone(mounted.get('nexus.paint').saveState());
    await system.lifecycle.close(id, { force: true });
    await system.lifecycle.launch('nexus.paint', { restoredState });
    expect(JSON.parse(mounted.get('nexus.paint').saveState().paintDoc).layers).toHaveLength(2);
  });

  it('follows its file, and asks before it replaces the version of another window', async () => {
    const painting = (name) => JSON.stringify({ width: 9, height: 9, layers: [{ id: 'a', name }] });
    let path = await openFile('nexus.paint', 'a.npaint', painting('Mine'));
    await system.vfs.writeFile(path, painting('Theirs'));
    await vi.waitFor(() => expect(paint().textContent).toContain('Theirs')); // nothing to lose: it follows
    await system.vfs.move(path, (path = `${dir}/b.npaint`));
    expect(mounted.get('nexus.paint').saveState().path).toBe(path);

    const title = /** @type {HTMLInputElement} */ (paint().querySelector('input'));
    title.value = 'changed';
    title.dispatchEvent(new Event('input'));
    const restoredState = structuredClone(mounted.get('nexus.paint').saveState());
    await system.vfs.writeFile(path, 'newer');
    dialog.confirm = vi.fn(async () => false);
    save();
    await vi.waitFor(() => expect(dialog.confirm).toHaveBeenCalledWith(expect.stringContaining('“b.npaint” was')));
    expect(await system.vfs.readText(path)).toBe('newer');

    paint().remove();
    await system.lifecycle.launch('nexus.paint', { restoredState }); // as after a reload
    dialog.confirm = vi.fn(async () => true);
    win.stateChanged = vi.fn();
    save();
    await vi.waitFor(async () => expect(await system.vfs.readText(path)).toContain('changed'));
    expect(dialog.confirm).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(win.stateChanged).toHaveBeenCalled()); // or a reload brings the unsaved copy back
    await system.vfs.trash(path);
    expect(mounted.get('nexus.paint').saveState().paintDoc).toContain('changed'); // it is in no file now
  });

  it.each([
    ['a.npaint', '{"width": 9, "height": 9, "layers": [{"id": "a", "name": "Mine"}]}'],
    ['a.png', new Blob(['old'], { type: 'image/png' })],
  ])('keeps the painting of %s when the new version cannot be opened', async (name, data) => {
    const path = await openFile('nexus.paint', name, data);
    dialog.alert = vi.fn();
    dialog.confirm = vi.fn(async () => false);
    URL.createObjectURL = () => 'no picture';
    await system.vfs.writeFile(path, 'damaged');
    await vi.waitFor(() => expect(dialog.alert).toHaveBeenCalled());
    await vi.waitFor(() => expect(mounted.get('nexus.paint').saveState().paintDoc).toBeTruthy()); // unsaved now
    expect(mounted.get('nexus.paint').saveState().path).toBe(path);
    save();
    await vi.waitFor(() => expect(dialog.confirm).toHaveBeenCalledWith(expect.stringContaining('was changed')));
    expect(await system.vfs.readText(path)).toBe('damaged');
  });

  it('keeps the picture that is being saved when another window saves in the same moment', async () => {
    const path = await openFile('nexus.paint', 'a.png', new Blob(['old'], { type: 'image/png' }));
    const title = /** @type {HTMLInputElement} */ (paint().querySelector('input'));
    title.value = 'changed';
    title.dispatchEvent(new Event('input'));
    const encode = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(encode);
    dialog.confirm = vi.fn(async () => false);
    loaded = [];
    save();
    await vi.waitFor(() => expect(encode).toHaveBeenCalled());
    await system.vfs.writeFile(path, new Blob(['theirs'], { type: 'image/png' }));
    await new Promise((r) => setTimeout(r, 50));
    for (const [done, type] of encode.mock.calls) done(new Blob(['mine'], { type }));
    await vi.waitFor(() => expect(dialog.confirm).toHaveBeenCalled());
    expect(loaded).toEqual([]);
    expect(await system.vfs.readText(path)).toBe('theirs');
    expect(mounted.get('nexus.paint').saveState().paintDoc).toContain('changed');
  });

  it('does not take a damaged file as the save target', async () => {
    const alert = vi.fn();
    vi.stubGlobal('alert', alert);
    await openFile('nexus.paint', 'a.npaint', '{"layers": [');
    expect(mounted.get('nexus.paint').saveState().path).toBeNull();
    expect(alert).toHaveBeenCalledWith(expect.stringContaining('“a.npaint” cannot be opened'));
  });
});

it('games leave the keys of another window alone', async () => {
  await system.lifecycle.launch('nexus.2048');
  const own = document.createElement('div');
  document.body.append(own);
  const input = new InputManager(own);
  const other = document.createElement('div');
  other.className = 'nx-window';
  document.body.append(other);
  for (const code of ['KeyA', 'KeyD', 'ArrowLeft', 'Space']) {
    const event = new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true });
    other.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(input.keysDown.size).toBe(0);
  }
  input.dispose();
});

it.each([
  ['nexus.sudoku', { key: 'ArrowDown' }],
  ['nexus.sudoku', { key: 's', code: 'KeyS' }],
  ['nexus.sudoku', { key: 'n', code: 'KeyN' }],
  ['nexus.minesweeper', { key: 'Escape' }],
  ['nexus.synth', { code: 'KeyA' }],
  ['nexus.reaction', { code: 'ArrowLeft' }],
])('%s reacts to its own keys, not to those of another window', async (appId, init) => {
  await system.lifecycle.launch(appId);
  await vi.waitFor(() => expect(mounted.has(appId)).toBe(true));
  const random = vi.spyOn(Math, 'random').mockReturnValue(0); // the first arrow points left …
  if (appId === 'nexus.reaction') {
    /** @type {HTMLElement[]} */ ([...document.querySelectorAll('.nx-reaction-card')]).at(-1)?.click();
    random.mockReturnValue(0.99); // … and the next one down
  }
  const press = (target) => target.dispatchEvent(new KeyboardEvent('keydown', { ...init, bubbles: true }));
  const own = /** @type {HTMLElement} */ (document.body.firstElementChild);
  const before = own.innerHTML;
  const other = document.createElement('div');
  other.className = 'nx-window';
  document.body.append(other);
  press(other);
  expect(own.innerHTML).toBe(before);
  press(own);
  expect(own.innerHTML).not.toBe(before);
});

it('Reaction: the number memory test takes the answer', async () => {
  vi.useFakeTimers();
  try {
    const done = vi.fn();
    const box = document.createElement('div');
    runNumberMemory(box, /** @type {any} */ ({ play: () => {} }), done, (key) => key, { setTimeout });
    vi.advanceTimersByTime(5000);
    /** @type {HTMLInputElement} */ (box.querySelector('input')).value = 'wrong';
    box.querySelector('button')?.click();
    expect(done).toHaveBeenCalledWith(2);
  } finally {
    vi.useRealTimers();
  }
});

it.each(['nexus.whiteboard', 'nexus.mindmap', 'nexus.pixelart'])(
  '%s ignores keys pressed in another window',
  async (appId) => {
    await system.lifecycle.launch(appId);
    const other = document.createElement('div');
    document.body.append(other);
    // The editors of other apps are no input fields: their keys reached every open document.
    const keys = ['Tab', 'Enter', ' ', 'Backspace', 'Delete'].map((key) => ({ key }));
    for (const init of [...keys, { key: 's', ctrlKey: true }, { key: 'z', ctrlKey: true }]) {
      const event = new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true });
      other.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    }
    expect(mounted.get(appId).saveState().dirty).toBe(false);
  },
);

const sounds = [
  [
    'nexus.beatlab',
    'Lied ä.nbeat',
    { bpm: 90, swing: 0, patterns: { A: {} } },
    () => /** @type {HTMLElement} */ (document.querySelector('.nx-beatlab-step')).click(),
    (data) => data.patterns.A.kick[0] > 0 && data.bpm === 90,
  ],
  [
    'nexus.synth',
    'Klang ä.nsynth',
    { ...SYNTH_PRESETS.dreamPad, delayMix: 0.7 },
    () => {
      const slider = /** @type {HTMLInputElement} */ (document.querySelector('[aria-label="Cutoff"]'));
      slider.value = '5000';
      slider.dispatchEvent(new Event('input'));
    },
    (data) => data.filter.cutoff === 5000 && data.delayMix === 0.7,
  ],
];
it.each(sounds)(
  '%s asks before unsaved work is lost, and Save writes the opened file',
  async (appId, name, data, edit, isEdited) => {
    const path = await openFile(appId, name, JSON.stringify(data));
    const app = mounted.get(appId);
    dialog.confirm = vi.fn(async () => false);
    expect(await app.canClose()).toBe(true);
    edit();
    expect(await app.canClose()).toBe(false);
    expect(isEdited(app.saveState().project ?? app.saveState().sound)).toBe(true);
    const button = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Save');
    /** @type {HTMLElement} */ (button).click();
    await vi.waitFor(async () => expect(isEdited(JSON.parse(await system.vfs.readText(path)))).toBe(true));
    await vi.waitFor(async () => expect(await app.canClose()).toBe(true));
  },
);

describe.each(sounds)('%s and its file', (appId, name, data, edit, isEdited) => {
  const state = () => mounted.get(appId).saveState();
  const shown = () => state().project ?? state().sound;
  const save = () =>
    /** @type {HTMLElement} */ (
      [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Save')
    ).click();
  /** The same file, saved by another window. */
  const [key, value] = appId === 'nexus.beatlab' ? ['bpm', 111] : ['delayMix', 0.11];
  const newer = JSON.stringify({ ...data, [key]: value });
  const isNewer = () => shown()[key] === value;

  it('asks before Save replaces the version of another window, also after a reload', async () => {
    const path = await openFile(appId, name, JSON.stringify(data));
    edit();
    const restoredState = structuredClone(state());
    await system.vfs.writeFile(path, newer);
    dialog.confirm = vi.fn(async () => false);
    save();
    await vi.waitFor(() =>
      expect(dialog.confirm).toHaveBeenCalledWith(expect.stringContaining(`“${name}” was changed`)),
    );
    expect(await system.vfs.readText(path)).toBe(newer);
    expect([state().dirty, isEdited(shown())]).toEqual([true, true]);

    await system.stop();
    document.body.innerHTML = '';
    ({ system } = await bootAllApps({ onMount }));
    await system.lifecycle.launch(appId, { restoredState });
    dialog.confirm = vi.fn(async () => false);
    save();
    await vi.waitFor(() => expect(dialog.confirm).toHaveBeenCalled());
    expect(await system.vfs.readText(path)).toBe(newer);

    await system.vfs.writeFile(path, JSON.stringify(data)); // as this window knows it
    dialog.confirm.mockClear();
    save();
    await vi.waitFor(() => expect(state().dirty).toBe(false));
    expect(isEdited(JSON.parse(await system.vfs.readText(path)))).toBe(true);
    expect(dialog.confirm).not.toHaveBeenCalled();
  });

  it('follows a change, a rename and a deletion', async () => {
    let path = await openFile(appId, name, JSON.stringify(data));
    await system.vfs.writeFile(path, newer);
    await vi.waitFor(() => expect(isNewer()).toBe(true));
    await system.vfs.move(path, (path = `${dir}/b-${name}`));
    expect(state()).toMatchObject({ path, dirty: false });
    await system.vfs.trash(path);
    expect(state().dirty).toBe(true); // the work is in no file now
  });

  it('asks before Save replaces a new version that cannot be opened', async () => {
    const path = await openFile(appId, name, JSON.stringify(data));
    dialog.alert = vi.fn();
    dialog.confirm = vi.fn(async () => false);
    await system.vfs.writeFile(path, '{"of": "another app"}');
    await vi.waitFor(() => expect(state().dirty).toBe(true));
    save();
    await vi.waitFor(() => expect(dialog.confirm).toHaveBeenCalledWith(expect.stringContaining('was changed')));
    expect(await system.vfs.readText(path)).toBe('{"of": "another app"}');
  });

  it('shows the current file after a reload, and keeps the work if the file is gone', async () => {
    const path = await openFile(appId, name, JSON.stringify(data));
    const restoredState = structuredClone(state());
    await system.vfs.writeFile(path, newer);
    await system.lifecycle.launch(appId, { restoredState });
    expect([isNewer(), state().dirty]).toEqual([true, false]);

    const last = structuredClone(state());
    await system.vfs.deletePermanently(path);
    dialog.alert = vi.fn();
    vi.stubGlobal('alert', vi.fn());
    await system.lifecycle.launch(appId, { restoredState: last });
    expect([isNewer(), state().dirty]).toEqual([true, true]);
  });

  it('a change during the save stays unsaved', async () => {
    const write = system.vfs.writeFile.bind(system.vfs);
    let saving = false;
    vi.spyOn(system.vfs, 'writeFile').mockImplementation(async (...args) => {
      const node = await write(...args);
      if (saving) edit();
      return node;
    });
    const path = await openFile(appId, name, JSON.stringify(data));
    dialog.confirm = vi.fn(async () => false);
    win.stateChanged = vi.fn();
    saving = true;
    save();
    await vi.waitFor(() => expect(win.stateChanged).toHaveBeenCalledTimes(2)); // the change, the save
    expect(isEdited(JSON.parse(await system.vfs.readText(path)))).toBe(false);
    expect(await mounted.get(appId).canClose()).toBe(false);
  });
});

describe.each([
  ['nexus.write', '.nx-write [contenteditable]', 'a.ndoc'],
  ['nexus.whiteboard', '.nx-whiteboard', 'a.nboard'],
  ['nexus.mindmap', '.nx-mindmap', 'a.nmap'],
  ['nexus.paint', '.nx-paint', 'a.npaint'],
  ['nexus.pixelart', '.nx-pixelart', 'a.npixel'],
  ['nexus.present', '.nx-present textarea', 'a.npresent'],
])('%s, first save', (appId, selector, name) => {
  const save = async () => {
    await system.lifecycle.launch(appId);
    // The shared dialog asks before it replaces a file; the app must not pick a path itself.
    dialog.saveFile = vi.fn(async () => `${dir}/${name}`);
    const el = await vi.waitFor(() => {
      const found = document.querySelector(selector);
      if (!found) throw new Error('not mounted');
      return found;
    });
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true }));
    await vi.waitFor(() => expect(dialog.saveFile).toHaveBeenCalled());
  };

  it('uses the shared dialog', async () => {
    await save();
    await vi.waitFor(() => expect(mounted.get(appId).saveState().path).toBe(`${dir}/${name}`));
    expect(await system.vfs.readText(`${dir}/${name}`)).toMatch(/^\{/);
  });

  it('tells about a failed save and does not take the path', async () => {
    const alert = vi.fn();
    vi.stubGlobal('alert', alert);
    vi.spyOn(system.vfs, 'writeFile').mockRejectedValue(new Error('No space left'));
    await save();
    await vi.waitFor(() => expect(alert).toHaveBeenCalledWith(`“${name}” could not be saved.`));
    expect(mounted.get(appId).saveState().path).toBeNull();
  });
});

describe('Write', () => {
  const page = () => /** @type {HTMLElement} */ (document.querySelector('.nx-write-page'));
  const button = (/** @type {string} */ title) =>
    /** @type {HTMLElement} */ (document.querySelector(`.nx-write [title="${title}"]`));
  const save = () => page().dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true }));
  /** Opens a Markdown file and types into the fields for find and replace. */
  async function openAndFind(markdown, find, replace) {
    const path = await openFile('nexus.write', 'a.md', markdown);
    button('Find & Replace').click();
    const [findInput, replaceInput] = document.querySelectorAll('.nx-write-find-bar input');
    /** @type {HTMLInputElement} */ (replaceInput).value = replace;
    /** @type {HTMLInputElement} */ (findInput).value = find;
    findInput.dispatchEvent(new Event('input'));
    return path;
  }

  it.each([
    ['at the end of a match', 'see [the page](https://x.de) now', 'see the page', 'read this', 'read this now'],
    ['with the whole text of the link', 'a [**link**](https://x.de) b', 'link', '', 'a b'],
    ['that also has other text', 'see [the page](https://x.de) now', 'see the', 'a', 'a[page](https://x.de) now'],
  ])('leaves no empty link when it replaces a link %s', async (_, markdown, find, replace, expected) => {
    for (const title of ['Replace', 'Replace All']) {
      const path = await openAndFind(markdown, find, replace);
      button(title).click();
      save();
      await vi.waitFor(async () => expect(await system.vfs.readText(path)).toBe(expected));
      document.querySelector('.nx-write')?.remove();
    }
  });

  it('goes on to the next match when the replaced text is gone', async () => {
    await openAndFind('**one** two **one** three one', 'one', '');
    button('Replace').click();
    expect(document.querySelector('.nx-write-find-bar')?.textContent).toContain('1 of 2');
    button('Replace').click();
    button('Replace').click();
    expect(page().textContent?.trim()).toBe('two  three');
  });

  it.each([
    ['[later]: https://x.de\n\ntext', true],
    ['text\n\n[//]: # (remark)', true],
    ['> text\n>\n> [later]: https://x.de', true],
    ['[a][Used  one], [used] and ![p][pic]\n\n[used one]: https://x.de\n[used]: https://y.de\n[pic]: p.png', false],
    ['```\n[later]: https://x.de\n```', false],
  ])('asks before it drops a link definition that no link uses: %j', async (markdown, asks) => {
    const path = await openFile('nexus.write', 'a.md', markdown);
    dialog.confirm = vi.fn(async () => false);
    page().append('more');
    save();
    if (asks) await vi.waitFor(() => expect(dialog.confirm).toHaveBeenCalledOnce());
    else await vi.waitFor(async () => expect(await system.vfs.readText(path)).toContain('more'));
    expect(dialog.confirm).toHaveBeenCalledTimes(asks ? 1 : 0);
  });

  it('paints no match any more when the find bar is closed', async () => {
    const painted = new Set();
    vi.stubGlobal('Highlight', Set);
    vi.stubGlobal('CSS', { highlights: new Map([['nx-write-find', painted]]) });
    await openAndFind('one two', 'one', '');
    expect(painted.size).toBe(1);
    button('Find & Replace').click();
    expect(painted.size).toBe(0);
  });
});
