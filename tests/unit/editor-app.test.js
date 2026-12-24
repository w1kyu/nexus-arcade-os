// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EditorView } from '@codemirror/view';
import { bootAllApps, stubBrowserGaps } from '../helpers/all-apps.js';
import { mount } from '../../src/apps/editor/index.js';

const latin1 = new Uint8Array([0x47, 0x72, 0xfc, 0xdf, 0x65]); // "Grüße" as Windows-1252

let system;
/** @type {any} */
let ctx;
/** @type {any[]} */
let apps;
beforeEach(async () => {
  stubBrowserGaps();
  document.execCommand = () => false; // CodeMirror reads the selection with it, jsdom has none
  Range.prototype.getClientRects ??= () => /** @type {any} */ ([]);
  ({ system } = await bootAllApps({ onMount: (_m, result, args) => ((ctx = args[1]), result) }));
  await system.lifecycle.launch('nexus.editor');
  apps = [];
});
afterEach(async () => {
  for (const app of apps) app.unmount();
  vi.unstubAllGlobals();
  await system?.stop();
  document.body.innerHTML = '';
});

/** One Edit window, as another browser tab of the same profile would have it. */
async function open(args = {}) {
  const host = document.body.appendChild(document.createElement('div'));
  const app = /** @type {any} */ (await mount(host, ctx, args));
  apps.push(app);
  const views = () =>
    [...host.querySelectorAll('.nx-edit-pane')].map((pane) => {
      const root = [...pane.querySelectorAll('*')].find((el) => el.shadowRoot)?.shadowRoot;
      return /** @type {any} */ (EditorView.findFromDOM(/** @type {any} */ (root?.querySelector('.cm-content'))));
    });
  return {
    app,
    host,
    views,
    texts: () => views().map((v) => v.state.doc.toString()),
    type: (text) => views()[0].dispatch({ changes: { from: 0, insert: text } }),
    close: () => apps.splice(apps.indexOf(app), 1)[0].unmount(),
  };
}

describe('Edit', () => {
  it('gets the unsaved text of every browser tab back, also when the session knows only one', async () => {
    const [one, two] = [await open(), await open()];
    one.type('first tab');
    two.type('second tab');
    await new Promise((r) => setTimeout(r, 300)); // drafts are written after 100 ms
    const session = two.app.saveState(); // the last save wins
    one.close();
    const again = await open({ restoredState: session });
    expect(again.texts()).toEqual(['second tab', 'first tab']); // a copy of two, which is still open
    again.close();
    two.close();
    expect((await open()).texts().sort()).toEqual(['first tab', 'second tab', 'second tab']);
  });

  it('opens a text that was left behind in one of two windows that start together', async () => {
    await ctx.storage.kv.set('draft:x', { id: 'x', owner: 'gone', path: null, text: 'left behind', eol: 'LF' });
    const both = await Promise.all([open(), open()]);
    expect(both.flatMap((window) => window.texts()).filter((text) => text === 'left behind')).toHaveLength(1);
  });

  it('opens it in one of two windows also when both know its tab from the session', async () => {
    const one = await open();
    one.type('mine');
    await new Promise((r) => setTimeout(r, 300)); // drafts are written after 100 ms
    const restoredState = one.app.saveState();
    one.close();
    const both = await Promise.all([open({ restoredState }), open({ restoredState })]);
    expect(both.flatMap((window) => window.texts()).filter((text) => text === 'mine')).toHaveLength(1);
  });

  it('does not bring back text that was thrown away', async () => {
    const one = await open();
    one.type('nonsense');
    const closing = one.app.canClose();
    await vi.waitFor(() => expect(document.querySelector('.nx-modal')).toBeTruthy());
    const discard = [...document.querySelectorAll('.nx-modal button')].find((b) =>
      /Don.t save/i.test(b.textContent ?? ''),
    );
    /** @type {HTMLElement} */ (discard).click();
    expect(await closing).toBe(true);
    await new Promise((r) => setTimeout(r, 1000));
    one.close();
    expect((await open()).texts()).toEqual(['']);
  });

  it('does not bring back text that was undone right before closing', async () => {
    const one = await open();
    one.type('nonsense');
    await new Promise((r) => setTimeout(r, 1000)); // the draft is written
    one.views()[0].dispatch({ changes: { from: 0, to: 8 } });
    expect(await one.app.canClose()).toBe(true);
    one.close();
    expect((await open()).texts()).toEqual(['']);
  });

  it('says so when the file changed since the draft was written', async () => {
    const path = `${system.vfs.home}/Documents/a.txt`;
    await system.vfs.writeFile(path, 'base');
    const one = await open({ path });
    one.type('my ');
    await new Promise((r) => setTimeout(r, 1000));
    const session = one.app.saveState();
    one.close();
    await system.vfs.writeFile(path, 'newer');
    const again = await open({ restoredState: session });
    expect(again.texts()).toEqual(['my base']);
    expect(again.host.querySelector('.nx-edit-notice.is-changed')).toBeTruthy();
  });

  it('asks before a save replaces a file that was changed somewhere else', async () => {
    const path = `${system.vfs.home}/Documents/a.txt`;
    await system.vfs.writeFile(path, 'base');
    const { host, type } = await open({ path });
    type('my ');
    await system.vfs.writeFile(path, 'newer');
    expect(host.querySelector('.nx-edit-notice.is-changed')).toBeTruthy();
    const answer = async (/** @type {string} */ label) => {
      /** @type {HTMLElement} */ (host.querySelector('[aria-label^="Save ("]')).click();
      const button = await vi.waitFor(() => {
        const found = [...document.querySelectorAll('.nx-modal button')].find((b) => b.textContent === label);
        expect(found).toBeTruthy();
        return /** @type {HTMLElement} */ (found);
      });
      button.click();
      await vi.waitFor(() => expect(document.querySelector('.nx-modal')).toBeNull());
    };
    await answer('Cancel');
    expect(await system.vfs.readText(path)).toBe('newer');
    expect(host.querySelector('.nx-edit-notice.is-changed')).toBeTruthy();
    await answer('Replace');
    await vi.waitFor(async () => expect(await system.vfs.readText(path)).toBe('my base'));
  });

  it('asks when another window saves between its look at the file and its write', async () => {
    const path = `${system.vfs.home}/Documents/a.txt`;
    await system.vfs.writeFile(path, 'base');
    const { host, type, texts } = await open({ path });
    type('my ');
    const { writeFile } = ctx.fs;
    vi.spyOn(ctx.fs, 'writeFile').mockImplementationOnce(async (/** @type {any[]} */ ...args) => {
      await system.vfs.writeFile(path, 'newer');
      return writeFile(...args);
    });
    /** @type {HTMLElement} */ (host.querySelector('[aria-label^="Save ("]')).click();
    await vi.waitFor(() => expect(document.querySelector('.nx-modal')).toBeTruthy());
    expect(await system.vfs.readText(path)).toBe('newer');
    expect(texts()).toEqual(['my base']);
    /** @type {HTMLElement} */ ([...document.querySelectorAll('.nx-modal button')].at(-1)).click();
    await vi.waitFor(async () => expect(await system.vfs.readText(path)).toBe('my base'));
  });

  it('gets drafts of an older version back once', async () => {
    await ctx.storage.kv.set('drafts', { t1: { path: null, untitled: 'Untitled', text: 'old draft', eol: 'LF' } });
    const state = { tabs: [{ id: 't1', path: null, untitled: 'Untitled', eol: 'LF' }], active: 't1' };
    const first = await open({ restoredState: state });
    expect(first.texts()).toEqual(['old draft']);
    await vi.waitFor(async () => expect(await ctx.storage.kv.get('drafts')).toBeUndefined());
    first.close();
    const second = await open({ restoredState: first.app.saveState() });
    expect(second.texts()).toEqual(['old draft']);
  });

  it('keeps the byte order mark and the line end of every line on save', async () => {
    const path = `${system.vfs.home}/Documents/mixed.csv`;
    await system.vfs.writeFile(path, '\uFEFFa\r\nb\nc\r\nd\ne\r\n');
    const bytes = async () =>
      new TextDecoder('utf-8', { ignoreBOM: true }).decode(
        await (await system.vfs.readFile(path, { as: 'blob' })).arrayBuffer(),
      );
    const one = await open({ path });
    expect(one.texts()).toEqual(['a\nb\nc\nd\ne\n']);
    // "d" is edited, "x" is new
    one.views()[0].dispatch({ changes: { from: 6, to: 7, insert: 'D!\nx' } });
    await new Promise((r) => setTimeout(r, 300));
    const again = await open({ restoredState: one.app.saveState() });
    /** @type {HTMLElement} */ (again.host.querySelector('[aria-label^="Save ("]')).click();
    await vi.waitFor(async () => expect(await bytes()).toBe('\uFEFFa\r\nb\nc\r\nD!\nx\r\ne\r\n'));
  });

  it('keeps the line end of every line on the second save too, when the first one made another end the usual one', async () => {
    const path = `${system.vfs.home}/Documents/mixed.txt`;
    await system.vfs.writeFile(path, 'a\r\nb\r\nc\nd');
    const { host, views } = await open({ path });
    const save = async (/** @type {string} */ content) => {
      /** @type {HTMLElement} */ (host.querySelector('[aria-label^="Save ("]')).click();
      await vi.waitFor(async () => expect(await system.vfs.readText(path)).toBe(content));
      await vi.waitFor(() => expect(host.querySelector('.nx-edit-tab.is-dirty')).toBeNull());
    };
    views()[0].dispatch({ changes: { from: 0, to: 4 } }); // the lines "a" and "b"
    views()[0].dispatch({ changes: { from: 0, insert: 'x\n' } });
    await save('x\r\nc\nd');
    views()[0].dispatch({ changes: { from: 0, to: 2 } });
    await save('c\nd');
    views()[0].dispatch({ changes: { from: 3, insert: '!' } });
    await save('c\nd!');
  });

  it('keeps an empty new tab and its line end over a reload', async () => {
    const one = await open();
    /** @type {HTMLElement} */ (one.host.querySelector('[data-testid=edit-eol]')).click();
    const session = one.app.saveState();
    one.close();
    const again = await open({ restoredState: session });
    expect(again.texts()).toEqual(['']);
    expect(again.app.saveState().tabs).toMatchObject([{ path: null, untitled: 'Untitled', eol: 'CRLF' }]);
  });

  it('opens text that is not UTF-8 read-only', async () => {
    const path = `${system.vfs.home}/Documents/old.txt`;
    await system.vfs.writeFile(path, new Blob([latin1]), { mime: 'text/plain' });
    const { host, views } = await open({ path });
    expect(views()[0].state.readOnly).toBe(true);
    expect(host.querySelector('.nx-edit-notice')?.textContent).toContain('read-only');
  });

  it('follows a rename and a delete of the folder of an open file', async () => {
    const dir = `${system.vfs.home}/Documents`;
    await system.vfs.mkdir(`${dir}/old`);
    await system.vfs.writeFile(`${dir}/old/a.txt`, 'text');
    const { app, host, type } = await open({ path: `${dir}/old/a.txt` });
    type('new ');
    await system.vfs.move(`${dir}/old`, `${dir}/new`);
    expect(app.saveState().tabs[0].path).toBe(`${dir}/new/a.txt`);
    await system.vfs.trash(`${dir}/new`);
    expect(host.querySelector('.nx-edit-notice.is-deleted')).toBeTruthy();
  });

  it('is unchanged again when the line end goes back, and says nothing false after a reload', async () => {
    const path = `${system.vfs.home}/Documents/a.txt`;
    await system.vfs.writeFile(path, 'a\nb');
    const one = await open({ path });
    const eol = () => /** @type {HTMLElement} */ (one.host.querySelector('[data-testid=edit-eol]'));
    const dirty = (host) => !!host.querySelector('.nx-edit-tab.is-dirty');
    eol().click();
    expect(dirty(one.host)).toBe(true);
    await new Promise((r) => setTimeout(r, 300));
    const session = one.app.saveState();
    const again = await open({ restoredState: session });
    expect(dirty(again.host)).toBe(true);
    expect(again.host.querySelector('.nx-edit-notice')).toBeNull();
    eol().click();
    eol().click();
    expect(eol().textContent).toBe('LF');
    expect(dirty(one.host)).toBe(false);
  });

  it('opens old Windows text that is dropped from the computer, but no picture', async () => {
    const notify = vi.spyOn(ctx, 'notify');
    const { host, texts } = await open();
    const files = [new File([latin1], 'old.txt'), new File([new Uint8Array([0x89, 0x50, 0, 0])], 'a.png')];
    const drop = Object.assign(new Event('drop', { bubbles: true, cancelable: true }), {
      dataTransfer: { types: ['Files'], files },
    });
    host.querySelector('.nx-edit')?.dispatchEvent(drop);
    await vi.waitFor(() => expect(texts()).toContain('Grüße'));
    await vi.waitFor(() => expect(notify.mock.lastCall?.[0]).toMatchObject({ body: expect.stringContaining('a.png') }));
    expect(texts()).toHaveLength(2);
  });
});
