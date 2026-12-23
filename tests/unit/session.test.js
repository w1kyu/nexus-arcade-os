// Two tabs of the same profile share one saved session record. A save in one tab must not drop
// dock changes made in the other, and dock changes reach the other tab at once.
import { describe, expect, it, vi } from 'vitest';
import { createEventBus } from '../../src/kernel/bus.js';
import { createLogger } from '../../src/kernel/logger.js';
import { createTabRelay } from '../../src/kernel/tab-relay.js';
import { createSession } from '../../src/shell/session.js';

/** In-process BroadcastChannel: every instance with the same name gets the others' messages. */
function fakeBroadcastChannel() {
  /** @type {Map<string, Set<any>>} */
  const channels = new Map();
  return class {
    /** @param {string} name */
    constructor(name) {
      this.name = name;
      /** @type {((e: { data: any }) => void) | null} */
      this.onmessage = null;
      if (!channels.has(name)) channels.set(name, new Set());
      channels.get(name)?.add(this);
    }
    postMessage(data) {
      for (const other of channels.get(this.name) ?? [])
        if (other !== this) other.onmessage?.({ data: structuredClone(data) });
    }
    close() {
      channels.get(this.name)?.delete(this);
    }
  };
}

function twoTabs() {
  const shared = new Map();
  const store = {
    get: async (key) => structuredClone(shared.get(key)),
    set: async (key, value) => void shared.set(key, structuredClone(value)),
  };
  const BroadcastChannelImpl = /** @type {any} */ (fakeBroadcastChannel());
  const tab = () => {
    const bus = createEventBus();
    createTabRelay({ bus, channel: 'p', prefixes: ['session:'], BroadcastChannelImpl });
    const session = createSession(store, createLogger().child('shell'), { bus });
    return session;
  };
  return { a: tab(), b: tab(), shared };
}

const layout = (current) => () => ({ workspaces: { count: 4, names: [], current }, windows: [] });

describe('session in two tabs', () => {
  it('a save in tab B keeps the dock folder that tab A created', async () => {
    const { a, b, shared } = twoTabs();
    await a.load();
    await b.load();
    a.setCollector(layout(0));
    b.setCollector(layout(2));
    a.setFolders([{ id: 'f', name: 'Work', apps: ['nexus.notes'] }]);
    await a.save();
    await b.save(); // tab B moved a window
    expect(shared.get('session').dockFolders).toEqual([{ id: 'f', name: 'Work', apps: ['nexus.notes'] }]);
    expect(shared.get('session').workspaces.current).toBe(2);
  });

  it('a save in tab B keeps the pinned apps that tab A changed but did not save yet', async () => {
    const { a, b, shared } = twoTabs();
    await a.load();
    await b.load();
    b.setCollector(layout(0));
    a.setPinned(['nexus.files']);
    await b.save();
    expect(shared.get('session').pinned).toEqual(['nexus.files']);
  });

  it('dock changes show in the other tab at once', async () => {
    const { a, b } = twoTabs();
    await a.load();
    await b.load();
    let changes = 0;
    b.onPinned(() => changes++);
    a.setPinned(['nexus.files', 'nexus.notes']);
    a.setFolders([{ id: 'f', name: 'Work', apps: ['nexus.tasks'] }]);
    expect(b.data.pinned).toEqual(['nexus.files', 'nexus.notes']);
    expect(b.data.dockFolders).toEqual([{ id: 'f', name: 'Work', apps: ['nexus.tasks'] }]);
    expect(changes).toBe(2);
  });
});

describe('session changed while a save is running', () => {
  it('the next save keeps a dock change and a launch made during the write', async () => {
    const shared = new Map();
    /** @type {(() => void) | null} */
    let duringWrite = null;
    const store = {
      get: async (key) => structuredClone(shared.get(key)),
      set: async (key, value) => {
        shared.set(key, structuredClone(value));
        duringWrite?.();
        duringWrite = null;
      },
    };
    const session = createSession(store, createLogger().child('shell'));
    await session.load();
    session.setPinned(['nexus.files']);
    session.noteLaunch('nexus.files');
    duringWrite = () => {
      session.setPinned(['nexus.files', 'nexus.notes']);
      session.noteLaunch('nexus.notes');
    };
    await session.save();
    await session.save();
    expect(shared.get('session').pinned).toEqual(['nexus.files', 'nexus.notes']);
    expect(shared.get('session').recentApps).toEqual(['nexus.notes', 'nexus.files']);
  });
});

describe('session after a layout change', () => {
  it('is saved within 0.1 s, once for a burst of changes: a reload drops what is not saved yet', async () => {
    vi.useFakeTimers();
    try {
      const set = vi.fn(async () => {});
      const session = createSession({ get: async () => undefined, set }, createLogger().child('shell'));
      for (let i = 0; i < 5; i++) {
        session.schedule();
        await vi.advanceTimersByTimeAsync(20);
      }
      expect(set).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(80);
      expect(set).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('session during the boot restore', () => {
  it('does not save a half-restored layout while paused, and saves once resumed', async () => {
    vi.useFakeTimers();
    try {
      const shared = new Map();
      let writes = 0;
      const store = {
        get: async (key) => structuredClone(shared.get(key)),
        set: async (key, value) => void (writes++, shared.set(key, structuredClone(value))),
      };
      const full = { workspaces: { count: 4, names: [], current: 1 }, windows: [{ appId: 'a' }, { appId: 'b' }] };
      shared.set('session', full);
      const session = createSession(store, createLogger().child('shell'));
      await session.load();
      /** @type {any[]} */
      let open = [];
      session.setCollector(() => ({ workspaces: full.workspaces, windows: open }));
      session.pause();
      open = [{ appId: 'a' }]; // the first window is back, the second is still loading
      session.schedule();
      await vi.advanceTimersByTimeAsync(1000);
      await session.save(); // pagehide: the tab closes now
      expect(writes).toBe(0);
      open = [{ appId: 'a' }, { appId: 'b' }];
      session.resume();
      await vi.advanceTimersByTimeAsync(1000);
      expect(writes).toBe(1);
      expect(shared.get('session').windows).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
