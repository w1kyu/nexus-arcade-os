// @vitest-environment jsdom
// Dock state edits: drag-to-reorder and "Ungroup" must keep apps the dock does not show
// (in a folder, or disabled in App Center).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEventBus } from '../../src/kernel/bus.js';
import { createDock } from '../../src/shell/dock.js';

afterEach(() => {
  document.body.innerHTML = '';
});

/** @param {{ pinned: string[], dockFolders?: any[], disabled?: string[] }} data */
function setup({ pinned, dockFolders = [], disabled = [] }) {
  const bus = createEventBus();
  const manifest = (id) => ({ id, name: { en: id }, icon: 'apps', category: 'system' });
  const sys = {
    bus,
    theme: { motion: 'off' },
    localize: (n) => n.en,
    settings: {
      get: (_s, key) => ({ dockPosition: 'bottom', dockSize: 48, dockStyle: 'floating' })[key],
      onChange() {},
    },
    registry: { get: manifest, isEnabled: (id) => !disabled.includes(id) },
    lifecycle: { close() {} },
  };
  /** @type {(() => void)[]} */
  const pinnedListeners = [];
  const session = {
    data: { pinned, dockFolders },
    setPinned(list) {
      session.data.pinned = list;
      pinnedListeners.forEach((f) => f());
    },
    setFolders(list) {
      session.data.dockFolders = list;
      pinnedListeners.forEach((f) => f());
    },
    onPinned: (f) => pinnedListeners.push(f),
  };
  const chrome = document.createElement('div');
  document.body.append(chrome);
  const wm = { list: () => [], current: 0, focusedId: () => null, get: () => undefined, relayout() {} };
  const dock = createDock(/** @type {any} */ ({ system: () => sys, t: (k) => k, wm, session, layers: { chrome } }));
  return { dock, session, bus, wm };
}

/** Lays out the dock buttons left to right, 60 px apart (jsdom has no layout). */
function layout() {
  document.querySelectorAll('.nx-dock-item').forEach((btn, i) => {
    /** @type {any} */ (btn).getBoundingClientRect = () => ({ left: i * 60, top: 0, width: 48, height: 48 });
  });
}

/** Drags a pinned app's button to x. @param {string} appId @param {number} x */
function drag(appId, x) {
  const btn = /** @type {HTMLElement} */ (document.querySelector(`[data-app="${appId}"]`));
  const at = (type, clientX) =>
    btn.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0, clientX, clientY: 10 }));
  at('pointerdown', 10);
  at('pointermove', 40);
  at('pointermove', x);
  at('pointerup', x);
}

describe('dock', () => {
  it('reorders pinned apps when a pinned app is also in a folder', () => {
    const { session } = setup({
      pinned: ['a', 'b', 'c', 'f'],
      dockFolders: [{ id: 'f1', name: 'Work', apps: ['f', 'g'] }],
    });
    layout();
    drag('a', 150); // past b (center 84) and c (center 144)
    expect(session.data.pinned.slice(0, 3)).toEqual(['b', 'c', 'a']);
    expect(session.data.pinned).toContain('f');
  });
  it('"Ungroup" keeps the apps that are disabled', () => {
    const { session } = setup({
      pinned: ['a'],
      dockFolders: [{ id: 'f1', name: 'Work', apps: ['x', 'off', 'y'] }],
      disabled: ['off'],
    });
    const folder = /** @type {HTMLElement} */ (document.querySelector('[data-folder="f1"]'));
    folder.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 5, clientY: 5 }));
    const ungroup = [...document.querySelectorAll('[role="menuitem"]')].find((el) =>
      el.textContent?.includes('shell.ungroupFolder'),
    );
    /** @type {HTMLElement} */ (ungroup).click();
    expect(session.data.dockFolders).toEqual([]);
    expect(session.data.pinned).toEqual(['a', 'x', 'off', 'y']);
  });

  it('keeps the keyboard focus and a started click when a window changes', async () => {
    const { bus, dock } = setup({ pinned: ['a', 'b'] });
    const button = () => /** @type {HTMLElement} */ (document.querySelector('[data-app="b"]'));
    const old = button();
    old.focus();
    bus.emit('window:changed', { id: 'w' });
    expect(button()).not.toBe(old);
    expect(document.activeElement).toBe(button());

    // jsdom has no :active: stand in for a mouse button that is down on the dock.
    let down = true;
    const list = /** @type {HTMLElement} */ (dock.element.querySelector('.nx-dock-list'));
    list.matches = (/** @type {string} */ s) => s === ':active' && down;
    const pressed = button();
    bus.emit('window:changed', { id: 'w' });
    expect(button()).toBe(pressed);
    down = false;
    await vi.waitFor(() => expect(button()).not.toBe(pressed));
  });
});
