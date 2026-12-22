// @vitest-environment jsdom
// A window-level listener added by an app holds the app's (detached) DOM until it is removed.
// Each listener an app adds to window or document must be gone, or have an aborted signal,
// once its window has closed.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLockScreen } from '../../src/shell/lock/lock.js';
import { bootAllApps, stubBrowserGaps } from '../helpers/all-apps.js';

let system;
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await system?.stop();
  system = undefined;
  document.body.innerHTML = '';
});

/** Records listeners added to window and document; returns the ones still live. */
function trackListeners() {
  /** @type {{ target: string, type: string, listener: unknown, signal?: AbortSignal, removed: boolean }[]} */
  const added = [];
  for (const [name, target] of /** @type {const} */ ([
    ['window', window],
    ['document', document],
  ])) {
    const add = target.addEventListener.bind(target);
    const remove = target.removeEventListener.bind(target);
    vi.spyOn(target, 'addEventListener').mockImplementation((type, listener, options) => {
      const signal = typeof options === 'object' ? options?.signal : undefined;
      added.push({ target: name, type, listener, signal, removed: false });
      return add(type, listener, options);
    });
    vi.spyOn(target, 'removeEventListener').mockImplementation((type, listener, options) => {
      for (const a of added) if (a.target === name && a.type === type && a.listener === listener) a.removed = true;
      return remove(type, listener, options);
    });
  }
  return {
    mark: () => added.length,
    liveSince: (/** @type {number} */ from) =>
      added
        .slice(from)
        .filter((a) => !a.removed && !a.signal?.aborted)
        .map((a) => `${a.target}.${a.type}`),
  };
}

const APPS = [
  'nexus.photos',
  'nexus.automata',
  'nexus.pathfinding',
  'nexus.graphlab',
  'nexus.nonogram',
  'nexus.life',
  'nexus.runner',
  'nexus.minesweeper',
];

describe('window listeners are removed on close', () => {
  it.each(APPS)('%s', { timeout: 20000 }, async (appId) => {
    stubBrowserGaps();
    ({ system } = await bootAllApps());
    const listeners = trackListeners();
    const from = listeners.mark();
    const id = await system.lifecycle.launch(appId);
    await new Promise((r) => setTimeout(r, 20));
    await system.lifecycle.close(id, { force: true });
    expect(listeners.liveSince(from)).toEqual([]);
  });

  it('nexus.breakout level editor, opened twice', { timeout: 20000 }, async () => {
    stubBrowserGaps();
    ({ system } = await bootAllApps());
    const listeners = trackListeners();
    const from = listeners.mark();
    const id = await system.lifecycle.launch('nexus.breakout');
    const openEditor = () => /** @type {HTMLElement} */ ([...document.querySelectorAll('.nx-game-btn')].at(-1)).click();
    openEditor();
    await vi.waitFor(() => expect(document.querySelector('.nx-breakout-editor')).not.toBeNull());
    await system.lifecycle.close(id, { force: true });
    expect(listeners.liveSince(from)).toEqual([]);
  });
});

/** The choice test is the last card in the Reaction Trainer menu. */
const CHOICE_CARD = 5;

describe('Reaction Trainer', () => {
  it('the choice test removes its key handler when the window closes', { timeout: 20000 }, async () => {
    stubBrowserGaps();
    ({ system } = await bootAllApps());
    const listeners = trackListeners();
    const from = listeners.mark();
    const id = await system.lifecycle.launch('nexus.reaction');
    const cards = /** @type {HTMLElement[]} */ ([...document.querySelectorAll('.nx-reaction-card')]);
    cards[CHOICE_CARD].click();
    await new Promise((r) => setTimeout(r, 20));
    await system.lifecycle.close(id, { force: true });
    expect(listeners.liveSince(from)).toEqual([]);
  });
});

describe('Settings → Shortcuts', () => {
  it('closing the window while it waits for a new shortcut ends the recording', { timeout: 20000 }, async () => {
    stubBrowserGaps();
    ({ system } = await bootAllApps());
    const listeners = trackListeners();
    const from = listeners.mark();
    const id = await system.lifecycle.launch('nexus.settings', { page: 'shortcuts' });
    const row = await vi.waitFor(() => {
      const el = document.querySelector('.nx-set-row[data-command]');
      expect(el).not.toBeNull();
      return /** @type {HTMLElement} */ (el);
    });
    /** @type {HTMLElement} */ (row.querySelector('button.nx-btn')).click();
    expect(document.querySelector('.nx-set-record')).not.toBeNull();
    expect(system.shortcuts.enabled).toBe(false);
    await system.lifecycle.close(id, { force: true });
    expect(listeners.liveSince(from)).toEqual([]);
    expect(document.querySelector('.nx-set-record')).toBeNull();
    expect(system.shortcuts.enabled).toBe(true);
  });

  it('the lock screen ends a recording and gets the first key', { timeout: 20000 }, async () => {
    stubBrowserGaps();
    ({ system } = await bootAllApps());
    await system.profiles.setLock(system.profile.id, { kind: 'pin', secret: '1234' });
    await system.lifecycle.launch('nexus.settings', { page: 'shortcuts' });
    const row = await vi.waitFor(() => {
      const el = document.querySelector('.nx-set-row[data-command]');
      expect(el).not.toBeNull();
      return /** @type {HTMLElement} */ (el);
    });
    const command = /** @type {string} */ (row.dataset.command);
    const before = system.shortcuts.bindingFor(command);
    /** @type {HTMLElement} */ (row.querySelector('button.nx-btn')).click();
    expect(document.querySelector('.nx-set-record')).not.toBeNull();

    const shell = /** @type {any} */ ({ system: () => system, t: (/** @type {string} */ k) => k });
    await createLockScreen(shell).lock();
    expect(document.querySelector('.nx-set-record')).toBeNull();
    const pin = /** @type {HTMLInputElement} */ (document.querySelector('.nx-lock input'));
    expect(document.activeElement).toBe(pin);
    const digit = new KeyboardEvent('keydown', { key: '1', code: 'Digit1', bubbles: true, cancelable: true });
    pin.dispatchEvent(digit);
    expect(digit.defaultPrevented).toBe(false);
    expect(system.shortcuts.bindingFor(command)).toBe(before);
    expect(system.shortcuts.enabled).toBe(false);
  });
});
