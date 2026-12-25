// Service Worker registration and the update flow (website edition only). Settings → Updates
// uses `ctx.system.updates` (set here) to check now and to apply a waiting update.
import { registerSW } from 'virtual:pwa-register';

const UPDATE_CHECK_MS = 60 * 60 * 1000;

/** @param {ReturnType<typeof import('./boot.js').boot>} shell */
export function registerServiceWorker(shell) {
  // Without a Service Worker, the files of an open page are gone from the server after a new release.
  let closeLoadFailed = () => {};
  addEventListener('vite:preloadError', () => {
    closeLoadFailed();
    closeLoadFailed = shell.toast({
      message: shell.t.loadFailed,
      timeoutMs: 0,
      action: { label: shell.t.reload, run: () => location.reload() },
    });
  });
  if (!('serviceWorker' in navigator)) return;

  /** @type {ServiceWorkerRegistration | undefined} */
  let registration;
  let waiting = false;
  let applying = false;
  let closeOffer = () => {};

  function offer() {
    closeOffer();
    closeOffer = shell.toast({
      message: shell.t.updateAvailable,
      timeoutMs: 0,
      action: { label: shell.t.reload, run: apply },
    });
  }

  function found() {
    if (waiting) return;
    waiting = true;
    offer();
  }

  /** Starts the new version and reloads. When another tab started it already, only the reload is left. */
  function apply() {
    const worker = registration?.waiting;
    if (!worker) return location.reload();
    applying = true;
    worker.postMessage({ type: 'SKIP_WAITING' });
  }

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // Another tab started the new version: this one may have unsaved work, so the user chooses when to reload.
    // Also for this tab, because an app may ask before the reload and the user can cancel it.
    if (waiting) offer();
    if (applying) location.reload();
    applying = false;
  });

  registerSW({
    immediate: true,
    // New version installed and waiting: activate only when the user confirms.
    onNeedRefresh: found,
    onNeedReload() {}, // `controllerchange` above does it
    onOfflineReady() {
      shell.toast({ message: shell.t.offlineReady });
    },
    // Long-lived tabs only check for updates on navigation; check hourly as well.
    onRegisteredSW(_url, reg) {
      registration = reg;
      if (!reg) return;
      if (!navigator.serviceWorker.controller) reg.active?.postMessage({ type: 'CLAIM' }); // after a hard reload
      // Workbox stops listening after the first update that comes later than a minute, also if that one fails.
      reg.addEventListener('updatefound', () => {
        const worker = reg.installing;
        worker?.addEventListener('statechange', () => {
          if (worker.state === 'installed' && reg.active) found(); // the very first version does not wait
        });
      });
      setInterval(() => navigator.onLine && reg.update().catch(() => {}), UPDATE_CHECK_MS);
    },
  });

  const updates = {
    /** True once a new version is installed and waits for a reload. */
    get available() {
      return waiting;
    },
    /** @returns {Promise<'available' | 'current' | 'offline' | 'failed' | 'unavailable'>} */
    async check() {
      if (waiting) return 'available';
      if (!registration) return 'unavailable';
      if (!navigator.onLine) return 'offline';
      try {
        await registration.update();
      } catch {
        return 'failed'; // the server does not answer, or with an error
      }
      const worker = registration.installing;
      if (worker?.state === 'installing') {
        await new Promise((resolve) => {
          worker.addEventListener('statechange', () => worker.state !== 'installing' && resolve(undefined));
        });
      }
      waiting ||= !!(registration.active && registration.waiting); // the very first version does not wait
      if (waiting) return 'available';
      return worker?.state === 'redundant' ? 'failed' : 'current';
    },
    /** Activates the waiting version and reloads. */
    apply,
  };
  void shell.system.then((sys) => Object.assign(sys.systemHost, { updates })).catch(() => {});
}
