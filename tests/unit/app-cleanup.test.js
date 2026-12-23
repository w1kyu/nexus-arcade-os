// @vitest-environment jsdom
// Every built-in app is launched and closed in the real system; whatever cleanup its mount()
// returned (a function or an instance with unmount) must run exactly once on close.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bootAllApps, crashes, stubBrowserGaps } from '../helpers/all-apps.js';

let system;
afterEach(async () => {
  vi.unstubAllGlobals();
  await system?.stop();
  vi.restoreAllMocks();
  system = undefined;
  document.body.innerHTML = '';
});

describe('app cleanup on close', () => {
  it('runs the cleanup of every app exactly once', { timeout: 60000 }, async () => {
    stubBrowserGaps();
    /** @type {Map<string, import('vitest').Mock>} */
    const spies = new Map();
    const booted = await bootAllApps({
      onMount(manifest, result) {
        if (typeof result === 'function') {
          const spy = vi.fn(result);
          spies.set(manifest.id, spy);
          return spy;
        }
        if (typeof result?.unmount === 'function') {
          const spy = vi.fn(result.unmount.bind(result));
          spies.set(manifest.id, spy);
          result.unmount = spy;
        }
        return result;
      },
    });
    system = booted.system;
    for (const m of booted.manifests) {
      const id = await system.lifecycle.launch(m.id);
      await new Promise((r) => setTimeout(r, 10));
      await system.lifecycle.close(id, { force: true });
    }
    expect(crashes(system)).toEqual([]);
    const missed = [...spies].filter(([, spy]) => spy.mock.calls.length !== 1).map(([id]) => id);
    expect(missed).toEqual([]);
    // Sanity: both cleanup shapes are in use, so both paths ran.
    expect(spies.size).toBeGreaterThan(50);
    // No closed app still handles keys: none of these is taken from a plain element.
    const other = document.createElement('div');
    document.body.append(other);
    const keys = ['Space', 'Enter', 'Tab', 'Backspace', 'ArrowUp', 'KeyW', 'KeyS', 'KeyZ'];
    const taken = [];
    for (const code of keys) {
      for (const ctrlKey of [false, true]) {
        const key = code === 'Space' ? ' ' : code.startsWith('Key') ? code.slice(3).toLowerCase() : code;
        const event = new KeyboardEvent('keydown', { key, code, ctrlKey, bubbles: true, cancelable: true });
        other.dispatchEvent(event);
        if (event.defaultPrevented) taken.push(`${ctrlKey ? 'Ctrl+' : ''}${code}`);
      }
    }
    expect(taken).toEqual([]);
  });

  it('2048 stops taking W, A, S, D after its window closes', { timeout: 20000 }, async () => {
    stubBrowserGaps();
    ({ system } = await bootAllApps());
    const id = await system.lifecycle.launch('nexus.2048');
    await new Promise((r) => setTimeout(r, 10));
    await system.lifecycle.close(id);
    const input = document.createElement('textarea');
    document.body.append(input);
    for (const code of ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp']) {
      const event = new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true });
      input.dispatchEvent(event);
      expect(event.defaultPrevented, code).toBe(false);
    }
  });

  it.each(['nexus.whiteboard', 'nexus.mindmap'])('%s stops taking keys after its window closes', async (app) => {
    stubBrowserGaps();
    ({ system } = await bootAllApps());
    const id = await system.lifecycle.launch(app);
    await new Promise((r) => setTimeout(r, 10));
    await system.lifecycle.close(id, { force: true });
    const writes = vi.spyOn(system.vfs, 'writeFile');
    // Focus sits on a plain element of another app, not on a text field.
    const other = document.createElement('div');
    document.body.append(other);
    const keys = [{ key: ' ' }, { key: 'Enter' }, { key: 'Tab' }, { key: 'Backspace' }, { key: 's', ctrlKey: true }];
    for (const init of [...keys, { key: 'z', ctrlKey: true }]) {
      const event = new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true });
      other.dispatchEvent(event);
      expect(event.defaultPrevented, JSON.stringify(init)).toBe(false);
    }
    await new Promise((r) => setTimeout(r, 10));
    expect(writes).not.toHaveBeenCalled();
  });

  it.each(['glide', 'invaders', 'blockfall', 'pong', 'drifter'])(
    '%s leaves no focus listener on the window',
    async (app) => {
      stubBrowserGaps();
      ({ system } = await bootAllApps());
      const left = new Set();
      const [add, remove] = [window.addEventListener, window.removeEventListener];
      const watched = (type) => type === 'blur' || type === 'focus';
      vi.spyOn(window, 'addEventListener').mockImplementation(function (type, fn, options) {
        if (watched(type) && !(/** @type {any} */ (options)?.signal)) left.add(fn);
        return add.call(window, type, fn, options);
      });
      vi.spyOn(window, 'removeEventListener').mockImplementation(function (type, fn, options) {
        left.delete(fn);
        return remove.call(window, type, fn, options);
      });
      const id = await system.lifecycle.launch(`nexus.${app}`);
      await new Promise((r) => setTimeout(r, 10));
      /** @type {HTMLElement | null} */ (document.querySelector('[data-testid="play"]'))?.click();
      expect(left.size).toBeGreaterThan(0);
      await system.lifecycle.close(id, { force: true });
      expect(left.size).toBe(0);
    },
  );

  it('Chat listens to the AI provider once, and not after its window closes', async () => {
    stubBrowserGaps();
    ({ system } = await bootAllApps());
    let listening = 0;
    const subscribe = system.ai.onAvailabilityChange;
    system.ai.onAvailabilityChange = (fn) => {
      const stop = subscribe(fn);
      listening++;
      return () => (listening--, stop());
    };
    const id = await system.lifecycle.launch('nexus.chat');
    system.bus.emit('ai:availability-changed', { available: true });
    await new Promise((r) => setTimeout(r, 50));
    expect(listening).toBe(1);
    await system.lifecycle.close(id, { force: true });
    expect(listening).toBe(0);
  });
});
