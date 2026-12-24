// Boots the whole system in jsdom with every built-in app, for tests that launch and close
// each app. jsdom has no canvas, ResizeObserver or audio, so those get inert stand-ins; Web Locks come from Node.
import { locks } from 'node:worker_threads';
import { vi } from 'vitest';
import { builtInApps } from '../../src/apps/index.js';
import { startSystem } from '../../src/kernel/system.js';
import { mainThreadBackend } from '../../src/services/search/backend.js';
import { createIdbEngine } from '../../src/services/storage/engine-idb.js';
import { createBareHost } from '../../src/shell/bare-host.js';

/** Accepts any property read, call or `new`, and reads as 0 in arithmetic. */
const inert = new Proxy(function () {}, {
  get: (_t, key) => (key === Symbol.toPrimitive ? () => 0 : key === 'then' ? undefined : inert),
  set: () => true,
  apply: () => inert,
  construct: () => inert,
});

const InertAudioContext = /** @type {any} */ (
  function () {
    return inert;
  }
);

export function stubBrowserGaps() {
  vi.stubGlobal('AudioContext', InertAudioContext);
  Object.defineProperty(navigator, 'locks', { value: locks, configurable: true });
  HTMLElement.prototype.scrollIntoView ??= () => {};
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => /** @type {any} */ (inert));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
}

/**
 * @param {object} [options]
 * @param {(manifest: any, mountResult: unknown, mountArgs: any[]) => unknown} [options.onMount]  may replace
 *   the result; mountArgs are (host element, ctx, launch args)
 * @param {string[]} [options.languages] of the browser
 */
export async function bootAllApps({ onMount, languages = ['en'] } = {}) {
  const manifests = builtInApps.map((m) => ({
    ...m,
    load: async () => {
      const mod = await m.load();
      if (!onMount) return mod;
      return { ...mod, mount: async (...args) => onMount(m, await mod.mount(...args), args) };
    },
  }));
  const root = document.createElement('div');
  document.body.append(root);
  /** @type {any} */
  let system;
  const bare = createBareHost({ root, system: () => system });
  // The bare host has no window chrome; window-only calls (badge, progress, resize) do nothing.
  const host = {
    ...bare,
    open(manifest, info) {
      const frame = bare.open(manifest, info);
      const noop = () => {};
      const window = new Proxy(frame.window, {
        get: (target, key) => (key in target ? target[key] : key === 'onResize' ? () => noop : noop),
      });
      return { ...frame, window };
    },
  };
  system = await startSystem({
    edition: 'web',
    version: '0.0.0-test',
    dev: false,
    manifests,
    host,
    engine: createIdbEngine(),
    whenLeader: (fn) => fn(),
    searchBackend: mainThreadBackend(),
    languages,
    AudioContextImpl: InertAudioContext,
  });
  return { system, root, manifests };
}

/** App crashes and failed cleanups logged since boot, as "app: message" lines. */
export function crashes(system) {
  return system.logger
    .entries()
    .filter((e) => e.source.startsWith('app:') && (e.level === 'error' || e.message === 'unmount failed'))
    .map((e) => `${e.source.slice(4)}: ${e.message}`);
}
