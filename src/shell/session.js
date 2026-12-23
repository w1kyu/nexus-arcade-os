// @ts-check
// Shell state per profile: open windows (with their app's launch args and saved state),
// workspaces, pinned dock apps, recent apps. Saved (debounced) whenever the layout changes and
// when the page is hidden; restored on the next start.
//
// Two tabs of one profile share the saved record. The window layout is per tab (the last save
// wins), but the dock and the recent apps are shared: a save writes only the shared keys this
// tab changed or received and keeps the stored value of the others, and dock changes go to the
// other tabs at once over the bus (`session:dock-changed`, relayed by the tab relay).

// Short, because a save on `pagehide` comes too late: Chromium drops it on a reload.
const SAVE_DELAY_MS = 100;
const RECENT_LIMIT = 12;
/** Session keys shared by all tabs of a profile. */
const SHARED_KEYS = /** @type {const} */ (['pinned', 'dockFolders', 'recentApps']);
export const DEFAULT_PINNED = [
  'nexus.files',
  'nexus.notes',
  'nexus.tasks',
  'nexus.calendar',
  'nexus.terminal',
  'nexus.settings',
];

/**
 * @typedef {object} SessionWindow
 * @property {string} appId
 * @property {import('../kernel/types').LaunchArgs} args
 * @property {unknown} [state]           AppInstance.saveState()
 * @property {import('./wm/window-manager.js').SavedWindow} layout
 */

/**
 * @typedef {object} DockFolder
 * @property {string} id
 * @property {string} name
 * @property {string[]} apps
 */

/**
 * @typedef {object} SessionData
 * @property {number} version
 * @property {{ count: number, names: string[], current: number }} workspaces
 * @property {SessionWindow[]} windows
 * @property {string[]} pinned
 * @property {DockFolder[]} [dockFolders]
 * @property {string[]} recentApps
 */

/**
 * @param {{ get(key: string): Promise<unknown>, set(key: string, value: unknown): Promise<void> }} store
 * @param {import('../kernel/logger.js').Logger} log
 * @param {{ bus?: import('../kernel/bus.js').EventBus }} [options]
 */
export function createSession(store, log, { bus } = {}) {
  /** @type {SessionData} */
  let data = {
    version: 1,
    workspaces: { count: 4, names: [], current: 0 },
    windows: [],
    pinned: [...DEFAULT_PINNED],
    dockFolders: [],
    recentApps: [],
  };
  let isNew = false;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  /** @type {(() => Omit<SessionData, 'pinned' | 'dockFolders' | 'recentApps' | 'version'>) | null} */
  let collect = null;
  /** @type {Set<() => void>} */
  const pinnedListeners = new Set();
  /** While paused (the boot restore loop), saves wait; `pending` remembers that one was asked for. */
  let paused = false;
  let pending = false;
  /** Shared keys whose value here is newer than the saved one (changed here or in another tab). */
  const fresh = new Set();
  const notifyPinned = () => {
    for (const fn of pinnedListeners) fn();
  };

  async function save() {
    clearTimeout(timer);
    timer = undefined;
    if (paused) {
      pending = true;
      return;
    }
    if (collect) Object.assign(data, collect());
    try {
      const stored = /** @type {Partial<SessionData> | undefined} */ (await store.get('session'));
      let dockChanged = false;
      if (stored && typeof stored === 'object') {
        // Another tab may have saved a shared key since: keep its value.
        for (const key of SHARED_KEYS) {
          if (fresh.has(key) || !Array.isArray(stored[key])) continue;
          if (key !== 'recentApps' && JSON.stringify(stored[key]) !== JSON.stringify(data[key])) dockChanged = true;
          /** @type {any} */ (data)[key] = stored[key];
        }
      }
      const saving = [...fresh].map((key) => [key, data[key]]);
      await store.set('session', data);
      // A key that changed during the write is still newer than the saved one.
      for (const [key, value] of saving) if (data[key] === value) fresh.delete(key);
      if (dockChanged) notifyPinned();
    } catch (error) {
      log.warn('Could not save the desktop session', error);
    }
  }

  /** Marks the dock changed here and tells the other tabs. */
  function dockChanged() {
    fresh.add('pinned');
    fresh.add('dockFolders');
    bus?.emit('session:dock-changed', { pinned: data.pinned, dockFolders: data.dockFolders });
    notifyPinned();
  }
  bus?.on('session:dock-changed', (/** @type {any} */ e) => {
    if (!e?.remote || !Array.isArray(e.pinned) || !Array.isArray(e.dockFolders)) return;
    data.pinned = e.pinned;
    data.dockFolders = e.dockFolders;
    fresh.add('pinned');
    fresh.add('dockFolders');
    notifyPinned();
  });

  return {
    async load() {
      const saved = /** @type {Partial<SessionData> | undefined} */ (await store.get('session'));
      if (saved && typeof saved === 'object') {
        data = {
          ...data,
          ...saved,
          dockFolders: Array.isArray(saved.dockFolders) ? saved.dockFolders : [],
          version: 1,
        };
      } else isNew = true;
      return data;
    },
    /** True on a brand-new profile (nothing saved yet): the boot opens the first-run setup. */
    get isNew() {
      return isNew;
    },
    get data() {
      return data;
    },
    /** @param {() => Omit<SessionData, 'pinned' | 'dockFolders' | 'recentApps' | 'version'>} fn */
    setCollector(fn) {
      collect = fn;
    },
    /** Saves soon (coalesces bursts of layout changes). */
    schedule() {
      clearTimeout(timer);
      timer = setTimeout(save, SAVE_DELAY_MS);
    },
    save,
    /** Holds back saves until resume(): a half-restored layout must not replace the saved one. */
    pause() {
      paused = true;
    },
    resume() {
      paused = false;
      if (pending) this.schedule();
      pending = false;
    },
    /** @param {string[]} pinned */
    setPinned(pinned) {
      data.pinned = [...new Set(pinned)];
      this.schedule();
      dockChanged();
    },
    /** @param {DockFolder[]} folders */
    setFolders(folders) {
      data.dockFolders = folders.filter((f) => f.apps.length > 0);
      this.schedule();
      dockChanged();
    },
    /** @param {() => void} fn @returns {() => void} unsubscribe */
    onPinned(fn) {
      pinnedListeners.add(fn);
      return () => pinnedListeners.delete(fn);
    },
    /** @param {string} appId */
    noteLaunch(appId) {
      data.recentApps = [appId, ...data.recentApps.filter((id) => id !== appId)].slice(0, RECENT_LIMIT);
      fresh.add('recentApps');
      this.schedule();
    },
  };
}

/** @typedef {ReturnType<typeof createSession>} Session */
