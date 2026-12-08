// @vitest-environment jsdom
// The window manager with a real lifecycle: what a reload restores, and what workspace changes
// do to the suspend state of the apps.
import { describe, expect, it } from 'vitest';
import { createEventBus } from '../../src/kernel/bus.js';
import { createLifecycle } from '../../src/kernel/lifecycle.js';
import { createLogger } from '../../src/kernel/logger.js';
import { createRegistry } from '../../src/kernel/registry.js';
import { createWindowManager } from '../../src/shell/wm/window-manager.js';
import { createFakeClock } from '../helpers/fake-clock.js';
import { testManifest } from '../helpers/manifests.js';

function setup() {
  const bus = createEventBus();
  const logger = createLogger();
  const registry = createRegistry({ bus, log: logger.child('registry') });
  registry.registerAll([testManifest({ load: async () => ({ mount: () => ({}) }) })]);
  /** @type {any} */
  let lifecycle;
  const sys = {
    bus,
    theme: { motion: 'off' },
    i18n: { t: (_s, k) => k, locale: 'en' },
    localize: (n) => n.en ?? 'x',
    settings: { get: () => true },
    get lifecycle() {
      return lifecycle;
    },
  };
  const layer = document.createElement('div');
  document.body.append(layer);
  const wm = createWindowManager({ layer, system: () => sys, workArea: () => ({ x: 0, y: 36, w: 1200, h: 800 }) });
  lifecycle = createLifecycle({
    registry,
    bus,
    logger,
    host: wm.host,
    createContext: (_m, e) => ({ timers: e.runtime.timers, signal: e.runtime.signal }),
    os: 't',
    clock: createFakeClock(),
  });
  /** @type {any[]} */
  const events = [];
  bus.on('workspace:changed', (e) => events.push(e));
  return { wm, lifecycle, events };
}

const rect = { x: 0, y: 40, w: 400, h: 300 };
/** A saved window layout as the session stores it. */
const saved = (over) => ({ appId: 'test.app', rect, normalRect: rect, state: 'normal', zone: null, ...over });

/** What the shell does on boot: saved workspace first, then the windows in saved order. */
async function restore(wm, lifecycle, current, layouts) {
  wm.setCurrent(current);
  wm.queueRestore(layouts);
  wm.beginRestore?.();
  const ids = [];
  for (let i = 0; i < layouts.length; i++) ids.push(await lifecycle.launch('test.app'));
  wm.endRestore?.();
  return ids;
}

describe('window manager restore after a reload', () => {
  it('a minimized window stays minimized and suspended', async () => {
    const { wm, lifecycle } = setup();
    const [visible, hidden] = await restore(wm, lifecycle, 0, [
      saved({ minimized: false, workspace: 0 }),
      saved({ minimized: true, workspace: 0 }),
    ]);
    expect(wm.get(hidden).minimized).toBe(true);
    expect(lifecycle.get(hidden).suspendReasons).toEqual(['minimized']);
    expect(wm.get(visible).minimized).toBe(false);
    expect(lifecycle.get(visible).suspendReasons).toEqual([]);
    // The top visible window has the focus, not the minimized one launched after it.
    expect(lifecycle.focusedId).toBe(visible);
  });

  it('stays on the saved workspace and suspends windows on other workspaces', async () => {
    const { wm, lifecycle } = setup();
    const [a, b] = await restore(wm, lifecycle, 3, [
      saved({ minimized: false, workspace: 0 }),
      saved({ minimized: false, workspace: 1 }),
    ]);
    expect(wm.current).toBe(3);
    expect(lifecycle.get(a).suspendReasons).toEqual(['workspace']);
    expect(lifecycle.get(b).suspendReasons).toEqual(['workspace']);
  });

  it('a later launch of the same app does not reuse a left-over saved layout', async () => {
    const { wm, lifecycle } = setup();
    wm.queueRestore([saved({ minimized: true, workspace: 0 }), saved({ minimized: true, workspace: 0 })]);
    wm.beginRestore?.();
    await lifecycle.launch('test.app');
    wm.endRestore?.();
    const later = await lifecycle.launch('test.app');
    expect(wm.get(later).minimized).toBe(false);
    expect(lifecycle.focusedId).toBe(later);
  });
});

describe('window manager workspaces', () => {
  it('removing the current last workspace keeps the visible windows running', async () => {
    const { wm, lifecycle, events } = setup();
    const a = await lifecycle.launch('test.app');
    wm.switchWorkspace(3);
    const b = await lifecycle.launch('test.app');
    wm.moveToWorkspace(a, 2);
    events.length = 0;
    // The "Remove workspace" command (src/shell/commands.js): move its windows one left, drop it.
    const last = wm.workspaces.length - 1;
    for (const w of wm.list()) if (w.workspace === last) wm.moveToWorkspace(w.id, last - 1);
    wm.setWorkspaces(
      last,
      wm.workspaces.map((w) => w.name),
    );

    expect(wm.current).toBe(2);
    expect(wm.get(a).workspace).toBe(2);
    expect(wm.get(b).workspace).toBe(2);
    expect(lifecycle.get(a).suspendReasons).toEqual([]);
    expect(lifecycle.get(b).suspendReasons).toEqual([]);
    expect(events).toContainEqual({ index: 2, previous: 3 });
  });
});
