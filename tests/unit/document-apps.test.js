// @vitest-environment jsdom
// The document apps must never lose what is in a file or in an open window.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bootAllApps, stubBrowserGaps } from '../helpers/all-apps.js';
import { formatOf, htmlToText } from '../../src/apps/write/model.js';

let system;
/** @type {Map<string, any>} */
let mounted;
let dir;
beforeEach(async () => {
  stubBrowserGaps();
  mounted = new Map();
  ({ system } = await bootAllApps({ onMount: (m, result) => (mounted.set(m.id, result), result) }));
  dir = `${system.vfs.home}/Documents`;
}, 20000);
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
  ])('%s does not take a damaged file as the save target', async (appId, name) => {
    const alert = vi.fn();
    vi.stubGlobal('alert', alert);
    await openFile(appId, name, '{"title": "cut of');
    expect(mounted.get(appId).saveState().path).toBeNull();
    expect(alert).toHaveBeenCalledWith(expect.stringContaining(`“${name}” cannot be opened`));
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

  it('Write keeps the format and the line breaks of text files', () => {
    expect(['a.ndoc', 'A.MD', 'a.HTM', 'a.log'].map(formatOf)).toEqual(['ndoc', 'markdown', 'html', 'text']);
    const page = document.createElement('div');
    page.innerHTML = '<p>one<br>two</p><p><br></p><ul><li>a</li><li>b</li></ul>';
    expect(htmlToText(page)).toBe('one\ntwo\n\na\nb');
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

  it('Code asks before it closes a changed file', async () => {
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    await system.vfs.mkdir(`${system.vfs.home}/Projects`).catch(() => {});
    await system.vfs.writeFile(`${system.vfs.home}/Projects/index.html`, 'x');
    document.execCommand = () => false; // CodeMirror reads the selection with it, jsdom has none
    const id = await system.lifecycle.launch('nexus.code');
    const { EditorView } = await import('@codemirror/view');
    const editor = await vi.waitFor(() => {
      const el = /** @type {HTMLElement | null} */ (
        document.querySelector('.nx-code-editor-host')?.shadowRoot?.querySelector('.cm-editor')
      );
      const view = el && EditorView.findFromDOM(el);
      if (!view) throw new Error('no editor');
      return view;
    });
    editor.dispatch({ changes: { from: 0, insert: 'y' } });
    /** @type {HTMLElement} */ (document.querySelector('.nx-code-tab-close')).click();
    await vi.waitFor(() => expect(confirm).toHaveBeenCalledOnce());
    expect(document.querySelector('.nx-code-tab')).not.toBeNull();
    expect(await system.lifecycle.close(id)).toBe(false);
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
});
