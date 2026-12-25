// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEventBus } from '../../src/kernel/bus.js';
import { createDesktop } from '../../src/shell/desktop/desktop.js';

const DIR = '/home/ada/Desktop';
/** @type {any} */
let sys;
/** @type {any} */
let session;
let names = ['a.txt', 'b.txt'];

beforeEach(async () => {
  names = ['a.txt', 'b.txt'];
  session = { data: { desktopPositions: { 'a.txt': { col: 0, row: 0 }, 'b.txt': { col: 5, row: 3 } } }, schedule() {} };
  sys = {
    bus: createEventBus(),
    registry: { list: () => [] },
    intents: { openersFor: () => [] },
    i18n: { onChange() {}, locale: 'en' },
    notifications: { notify: vi.fn(async () => {}) },
    clipboard: { files: () => ({ paths: [], cut: false }) },
    vfs: {
      home: '/home/ada',
      list: async () => names.map((name) => ({ name, path: `${DIR}/${name}`, type: 'file', mime: '', size: 0 })),
      watch() {},
      async rename(/** @type {string} */ path, /** @type {string} */ name) {
        if (names.includes(name)) throw new Error('exists');
        names = names.map((n) => (`${DIR}/${n}` === path ? name : n));
      },
    },
  };
  const layer = document.createElement('div');
  document.body.append(layer);
  createDesktop(
    /** @type {any} */ ({ system: () => sys, t: (/** @type {string} */ k) => k, session, layers: { desktop: layer } }),
  );
  await vi.waitFor(() => expect(icon('a.txt')).toBeTruthy());
});
afterEach(() => {
  document.body.innerHTML = '';
});

const icon = (/** @type {string} */ name) =>
  /** @type {HTMLElement} */ (document.querySelector(`.nx-desk-icon[data-path="${DIR}/${name}"]`));
const press = (/** @type {Element} */ el, /** @type {string} */ key) =>
  el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));

async function rename(/** @type {string} */ from, /** @type {string} */ to) {
  icon(from).focus();
  press(icon(from), 'F2');
  const input = /** @type {HTMLTextAreaElement} */ (document.querySelector('.nx-desk-rename'));
  input.value = to;
  press(input, 'Enter');
  await vi.waitFor(() => expect(document.querySelector('.nx-desk-rename')).toBe(null));
}

describe('desktop icons', () => {
  it('says what could not be moved to the trash or added', async () => {
    sys.vfs.trash = async () => {
      throw new Error('locked');
    };
    icon('a.txt').dispatchEvent(new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, bubbles: true }));
    press(icon('a.txt'), 'Delete');
    await vi.waitFor(() =>
      expect(sys.notifications.notify).toHaveBeenCalledWith({ title: 'desktop.trashFailed', body: 'locked' }),
    );

    sys.i18n.t = (/** @type {string} */ _ns, /** @type {string} */ key) => key;
    const entry = { isFile: true, name: 'c.txt', file: (/** @type {any} */ _ok, fail) => fail(new Error('gone')) };
    const drop = new Event('drop', { bubbles: true });
    Object.assign(drop, {
      clientX: 0,
      clientY: 0,
      dataTransfer: { types: ['Files'], items: [{ kind: 'file', webkitGetAsEntry: () => entry }] },
    });
    icon('a.txt').dispatchEvent(drop);
    await vi.waitFor(() =>
      expect(sys.notifications.notify).toHaveBeenCalledWith({ title: 'desktop.importFailed', body: 'c.txt: gone' }),
    );
  });

  it('keep a name with a space at the end when the rename changes nothing', async () => {
    await rename('a.txt', 'c');
    names = names.map((n) => (n === 'c' ? 'c ' : n));
    await rename('b.txt', 'd'); // draws the icons again
    await rename('c ', 'c ');
    expect(names).toEqual(['c ', 'd']);
  });

  it('keep their positions when a rename fails, and take them along when it works', async () => {
    await rename('a.txt', 'b.txt');
    expect(sys.notifications.notify).toHaveBeenCalled();
    expect(session.data.desktopPositions['b.txt']).toEqual({ col: 5, row: 3 });

    await rename('b.txt', 'c.txt');
    expect(session.data.desktopPositions).toEqual({ 'a.txt': { col: 0, row: 0 }, 'c.txt': { col: 5, row: 3 } });
  });

  it('keep their places when a new file comes before them in the list', async () => {
    const places = structuredClone(session.data.desktopPositions);
    names.unshift('A new file.txt');
    sys.bus.emit('session:positions-changed', { remote: true, positions: places });
    await vi.waitFor(() => expect(icon('A new file.txt')).toBeTruthy());
    expect(session.data.desktopPositions).toEqual({ 'A new file.txt': { col: 1, row: 0 }, ...places });
  });

  it('a slow redraw does not remove what a newer one shows', async () => {
    const { list } = sys.vfs;
    const redraw = () =>
      sys.bus.emit('session:positions-changed', { remote: true, positions: { ...session.data.desktopPositions } });
    /** @type {(nodes: any) => void} */
    let answer = () => {};
    const old = [...(await list()), { name: 'gone.txt', path: `${DIR}/gone.txt`, type: 'file', mime: '', size: 0 }];
    sys.vfs.list = () => new Promise((resolve) => (answer = resolve));
    redraw();
    sys.vfs.list = list;
    names.push('new.txt');
    redraw();
    await vi.waitFor(() => expect(icon('new.txt')).toBeTruthy());
    answer(old);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(icon('new.txt')).toBeTruthy();
    expect(Object.keys(session.data.desktopPositions)).toEqual(['a.txt', 'b.txt', 'new.txt']);
  });

  const redraw = () =>
    sys.bus.emit('session:positions-changed', { remote: true, positions: { ...session.data.desktopPositions } });
  const pointer = (/** @type {Element} */ el, /** @type {string} */ type, x = 0) =>
    el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: 0 }));

  it('leave the keyboard focus on the desktop when the last one goes', async () => {
    icon('b.txt').focus();
    names = [];
    redraw();
    await vi.waitFor(() => expect(document.querySelector('.nx-desk-icon')).toBe(null));
    expect(document.activeElement).toBe(document.querySelector('.nx-desk-grid'));
  });

  it('keep the keyboard focus when files come and go', async () => {
    icon('b.txt').focus();
    names.unshift('new.txt');
    redraw();
    await vi.waitFor(() => expect(icon('new.txt')).toBeTruthy());
    expect(document.activeElement).toBe(icon('b.txt'));

    names = names.filter((n) => n !== 'b.txt');
    redraw();
    await vi.waitFor(() => expect(icon('b.txt')).toBeNull());
    expect(document.activeElement).toBe(icon('new.txt'));
    expect(document.querySelector('.is-selected')).toBeNull(); // a held Delete key does not take the next one
  });

  it('a click in the rename field does not end the rename or open the file', () => {
    sys.intents.open = vi.fn(async () => {});
    icon('a.txt').focus();
    press(icon('a.txt'), 'F2');
    const input = /** @type {HTMLElement} */ (document.querySelector('.nx-desk-rename'));
    for (const type of ['pointerdown', 'pointerup', 'dblclick']) pointer(input, type);
    expect(document.activeElement).toBe(input);
    expect(sys.intents.open).not.toHaveBeenCalled();
  });

  it('a drag that the system cancels puts the icon back', async () => {
    const el = icon('a.txt');
    const { left } = el.style;
    pointer(el, 'pointerdown');
    pointer(el, 'pointermove', 300);
    expect(el.style.left).not.toBe(left);
    pointer(el, 'pointercancel');
    await vi.waitFor(() => expect(icon('a.txt').style.left).toBe(left));
    expect(document.querySelector('.is-dragging')).toBeNull();
  });

  it('a dropped icon does not cover one that shows in a free cell of a small window', async () => {
    const layer = /** @type {HTMLElement} */ (document.body.lastElementChild);
    Object.defineProperty(layer, 'clientHeight', { value: 900 });
    Object.assign(session.data.desktopPositions, { 'a.txt': { col: 5, row: 3 }, 'b.txt': { col: 0, row: 1 } });
    const place = (/** @type {string} */ name) => `${icon(name).style.left} ${icon(name).style.top}`;
    const first = place('a.txt'); // the first cell; its own place is outside now
    dispatchEvent(new Event('resize'));
    await vi.waitFor(() => expect(place('b.txt')).not.toBe(first));
    expect(place('a.txt')).toBe(first);
    pointer(icon('b.txt'), 'pointerdown');
    pointer(icon('b.txt'), 'pointermove', 300);
    pointer(icon('b.txt'), 'pointerup'); // jsdom has no layout: this drops on the first cell
    expect(place('b.txt')).not.toBe(first);
    expect(session.data.desktopPositions['a.txt']).toEqual({ col: 5, row: 3 });
  });

  it('stay reachable in a small window and keep their place for a large one', async () => {
    const layer = /** @type {HTMLElement} */ (document.body.lastElementChild);
    const left = () => icon('b.txt').style.left;
    expect(left()).toBe('104px'); // jsdom: a window for one column, column 5 is outside
    Object.defineProperty(layer, 'clientWidth', { value: 1200, configurable: true });
    Object.defineProperty(layer, 'clientHeight', { value: 900 });
    dispatchEvent(new Event('resize'));
    await vi.waitFor(() => expect(left()).toBe('472px'));
  });
});
