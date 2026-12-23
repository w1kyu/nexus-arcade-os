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
