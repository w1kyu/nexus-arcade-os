// @vitest-environment jsdom
// The Quick note widget and its file: no text may get lost, whoever writes it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUILTIN_WIDGETS } from '../../src/shell/widgets/builtin/index.js';
import { mount } from '../../src/shell/widgets/builtin/note.js';
import { bootAllApps, stubBrowserGaps } from '../helpers/all-apps.js';

describe('Quick note widget', () => {
  /** @type {any} */
  let system;
  /** @type {string} */
  let docs;
  /** @type {string} */
  let note;
  /** @type {string[]} */
  let messages;
  beforeEach(async () => {
    stubBrowserGaps();
    ({ system } = await bootAllApps());
    messages = [];
    system.bus.on('notification:shown', (/** @type {any} */ n) => messages.push(n.body));
    docs = `${system.vfs.home}/Documents`;
    note = `${docs}/Quick note.md`;
  });
  afterEach(async () => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    await system?.stop();
    document.body.innerHTML = '';
  });

  /** Mounts the widget and waits until it shows `text`. */
  async function show(/** @type {string} */ text, /** @type {Record<string, any>} */ config = {}) {
    const el = document.createElement('div');
    document.body.append(el);
    const { ctx, dispose } = await system.widgetContext(BUILTIN_WIDGETS, { onCrash: () => {} });
    /** @type {((key: string) => void)[]} */
    const listeners = [];
    const set = (/** @type {string} */ key, /** @type {unknown} */ value) => {
      config[key] = value;
      for (const fn of listeners) fn(key);
    };
    ctx.widget = {
      config: { get: (/** @type {string} */ key) => config[key], set, onChange: (fn) => listeners.push(fn) },
    };
    const t = (/** @type {string} */ key, /** @type {any} */ values) => system.i18n.t('system', key, values);
    const handle = /** @type {any} */ (mount(el, ctx, /** @type {any} */ ({ t })));
    const area = /** @type {HTMLTextAreaElement} */ (el.querySelector('textarea'));
    await vi.waitFor(() => expect([area.value, area.readOnly]).toEqual([text, false]));
    return {
      area,
      config,
      set,
      type(/** @type {string} */ value) {
        area.value = value;
        area.dispatchEvent(new Event('input'));
      },
      unmount() {
        handle.unmount();
        dispose();
      },
    };
  }
  const read = (/** @type {string} */ path) => system.vfs.readFile(path).catch(() => null);
  const names = async () =>
    (await system.vfs.list(docs)).map((/** @type {any} */ n) => n.name).filter((n) => /note/i.test(n));

  it('keeps a change from elsewhere that arrives before its own save', async () => {
    await system.vfs.writeFile(note, 'old');
    const { type } = await show('old');
    type('mine');
    await system.vfs.writeFile(note, 'theirs');
    await vi.waitFor(async () => expect(await read(note)).toBe('mine'));
    expect(await read(`${docs}/Quick note (2).md`)).toBe('theirs');
    await vi.waitFor(() => expect(messages.join()).toContain('“Quick note (2).md”'));
  });

  it('shows a change from elsewhere, then saves without a copy', async () => {
    await system.vfs.writeFile(note, 'old');
    const { area, type } = await show('old');
    await system.vfs.writeFile(note, 'one\r\ntwo');
    await vi.waitFor(() => expect(area.value).toBe('one\ntwo'));
    type('three');
    await vi.waitFor(async () => expect(await read(note)).toBe('three'));
    type('four');
    await vi.waitFor(async () => expect(await read(note)).toBe('four'));
    expect(await names()).toEqual(['Quick note.md']);
  });

  it('follows the file when it or its folder gets a new name', async () => {
    await system.vfs.writeFile(note, 'old');
    const { area, config, type } = await show('old');
    await system.vfs.rename(note, 'My note.md');
    expect(config.path).toBe(`${docs}/My note.md`);
    await system.vfs.mkdir(`${docs}/A`);
    await system.vfs.move(`${docs}/My note.md`, `${docs}/A/My note.md`);
    await system.vfs.rename(`${docs}/A`, 'B');
    expect(config.path).toBe(`${docs}/B/My note.md`);
    type('new');
    await vi.waitFor(async () => expect(await read(`${docs}/B/My note.md`)).toBe('new'));
    expect(await names()).toEqual([]);
    expect(area.value).toBe('new');
  });

  it('saves the text to its file before it shows another one', async () => {
    await system.vfs.writeFile(note, 'old');
    await system.vfs.writeFile(`${docs}/Other note.md`, 'other');
    const { area, set, type } = await show('old');
    type('typed');
    set('path', `${docs}/Other note.md`);
    await vi.waitFor(() => expect(area.value).toBe('other'));
    expect([await read(note), await read(`${docs}/Other note.md`)]).toEqual(['typed', 'other']);
  });

  it('does not open a file that is no text, or a folder, for writing', async () => {
    await system.vfs.writeFile(`${docs}/old.txt`, new Blob([new Uint8Array([71, 252, 101])]));
    const { area, set } = await show('');
    for (const path of [`${docs}/old.txt`, docs]) {
      set('path', path);
      await vi.waitFor(() => expect(area.placeholder).toMatch(/not a text file/));
      expect([area.readOnly, area.value]).toEqual([true, '']);
      set('path', '');
      await vi.waitFor(() => expect(area.readOnly).toBe(false));
    }
  });

  it('says that a save failed and tries again', async () => {
    const { type, unmount } = await show('');
    const db = vi.spyOn(system.db, 'transaction').mockRejectedValue(new Error('disk'));
    type('text');
    await vi.waitFor(() => expect(messages).toContain('The note could not be saved.'));
    db.mockRestore();
    unmount();
    await vi.waitFor(async () => expect(await read(note)).toBe('text'));
  });
});
