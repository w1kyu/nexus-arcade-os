// @vitest-environment jsdom
// The window manager with a real lifecycle: what a reload restores, and what workspace changes
// do to the suspend state of the apps.
import { describe, expect, it } from 'vitest';
import { createEventBus } from '../../src/kernel/bus.js';
import { createLifecycle } from '../../src/kernel/lifecycle.js';
import { createLogger } from '../../src/kernel/logger.js';
import { createRegistry } from '../../src/kernel/registry.js';
import { registerShellCommands } from '../../src/shell/commands.js';
import { createWindowManager } from '../../src/shell/wm/window-manager.js';
import { createFakeClock } from '../helpers/fake-clock.js';
import { testManifest } from '../helpers/manifests.js';

function setup({
  motion = 'off',
  dockIconRect = undefined,
  onChange = undefined,
  mount = (_id) => ({}),
  manifest = {},
} = {}) {
  const bus = createEventBus();
  const logger = createLogger();
  const registry = createRegistry({ bus, log: logger.child('registry') });
  registry.registerAll([
    testManifest({ load: async () => ({ mount: (_el, ctx) => mount(ctx.instanceId) }), ...manifest }),
  ]);
  /** @type {any} */
  let lifecycle;
  const sys = {
    bus,
    theme: { motion },
    i18n: { t: (_s, k) => k, locale: 'en' },
    localize: (n) => n.en ?? 'x',
    settings: { get: () => true },
    get lifecycle() {
      return lifecycle;
    },
  };
  const layer = document.createElement('div');
  document.body.append(layer);
  const wm = createWindowManager({
    layer,
    system: () => sys,
    workArea: () => ({ x: 0, y: 36, w: 1200, h: 800 }),
    dockIconRect,
    onChange,
  });
  /** @type {Map<string, any>} the `ctx.window` object of each instance */
  const handles = new Map();
  lifecycle = createLifecycle({
    registry,
    bus,
    logger,
    host: {
      ...wm.host,
      open(manifest, info) {
        const frame = wm.host.open(manifest, info);
        handles.set(info.instanceId, frame.window);
        return frame;
      },
    },
    createContext: (_m, e) => ({ instanceId: e.instanceId, timers: e.runtime.timers, signal: e.runtime.signal }),
    os: 't',
    clock: createFakeClock(),
  });
  /** @type {any[]} */
  const events = [];
  bus.on('workspace:changed', (e) => events.push(e));
  return { wm, lifecycle, events, handles };
}

/** Runs the "Remove workspace" command of the shell. */
function removeWorkspace(wm) {
  /** @type {Map<string, any>} */
  const commands = new Map();
  const sys = {
    commands: { register: (c) => commands.set(c.id, c) },
    shortcuts: { setDefault() {} },
    i18n: { t: (_s, k) => k },
  };
  registerShellCommands(/** @type {any} */ ({ wm, system: () => sys, t: (k) => k }));
  commands.get('workspace.remove').run();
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

describe('window manager focus', () => {
  it('closing a window hands the focus to one that finished loading behind it', async () => {
    /** @type {(() => void) | undefined} */
    let finish;
    const { wm, lifecycle } = setup({
      mount: (id) => (id === 'test.app#1' ? new Promise((resolve) => (finish = () => resolve({}))) : {}),
    });
    const launching = lifecycle.launch('test.app');
    const later = await lifecycle.launch('test.app');
    finish?.();
    const slow = await launching;
    expect(wm.focusedId()).toBe(later);
    await lifecycle.close(later);
    expect(wm.focusedId()).toBe(slow);
    expect(lifecycle.focusedId).toBe(slow);
  });
});

describe('launching a single-instance app that is open already', () => {
  it('shows its window again when it is minimized or on another workspace', async () => {
    const { wm, lifecycle, handles } = setup({ manifest: { window: { singleInstance: true } } });
    const id = await lifecycle.launch('test.app');
    handles.get(id).minimize();
    expect(wm.get(id).minimized).toBe(true);
    await lifecycle.launch('test.app');
    expect(wm.get(id).minimized).toBe(false);

    wm.switchWorkspace(2);
    await lifecycle.launch('test.app');
    expect(wm.current).toBe(0);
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
    removeWorkspace(wm);

    expect(wm.current).toBe(2);
    expect(wm.get(a).workspace).toBe(2);
    expect(wm.get(b).workspace).toBe(2);
    expect(lifecycle.get(a).suspendReasons).toEqual([]);
    expect(lifecycle.get(b).suspendReasons).toEqual([]);
    expect(events).toContainEqual({ index: 2, previous: 3 });
  });

  it('tells the top bar when another workspace than the current one is removed', () => {
    const { wm, events } = setup();
    events.length = 0;
    removeWorkspace(wm);
    expect(wm.workspaces).toHaveLength(3);
    expect(events).toEqual([{ index: 0, previous: 0 }]);
  });

  it('removing the current, empty workspace focuses the top window of the new one', async () => {
    const { wm, lifecycle } = setup();
    wm.switchWorkspace(2);
    const a = await lifecycle.launch('test.app');
    wm.switchWorkspace(3);
    expect(wm.focusedId()).toBeNull();
    wm.setWorkspaces(3);
    expect(wm.current).toBe(2);
    expect(wm.focusedId()).toBe(a);
    expect(lifecycle.focusedId).toBe(a);
  });

  it('removing the current workspace keeps the focus on the window used last', async () => {
    const { wm, lifecycle } = setup();
    wm.switchWorkspace(3);
    await lifecycle.launch('test.app');
    await lifecycle.launch('test.app');
    const last = await lifecycle.launch('test.app');
    removeWorkspace(wm);
    expect(wm.focusedId()).toBe(last);
  });

  it('removing another workspace gives the focus to the top window of the current one', async () => {
    const { wm, lifecycle } = setup();
    wm.switchWorkspace(3);
    const a = await lifecycle.launch('test.app');
    wm.switchWorkspace(2);
    expect(wm.focusedId()).toBeNull();
    removeWorkspace(wm); // the window moves to the current, empty workspace
    expect(wm.focusedId()).toBe(a);
    expect(wm.get(a).el.contains(document.activeElement)).toBe(true);
    removeWorkspace(wm);
    wm.setWorkspaces(3); // no window moves, but the layers are new
    expect(wm.focusedId()).toBe(a);
    expect(wm.get(a).el.contains(document.activeElement)).toBe(true);
  });
});

describe('window manager minimize animation', () => {
  /** Fake Web Animations: each animate() call returns a handle whose finish the test controls. */
  function fakeAnimate() {
    /** @type {any[]} */
    const anims = [];
    const original = Element.prototype.animate;
    Element.prototype.animate = function () {
      const anim = {
        onfinish: /** @type {any} */ (null),
        cancelled: false,
        cancel() {
          this.cancelled = true;
        },
        finish() {
          if (!this.cancelled) this.onfinish?.();
        },
      };
      anims.push(anim);
      return /** @type {any} */ (anim);
    };
    return { anims, restore: () => (Element.prototype.animate = original) };
  }
  const dockIconRect = () => /** @type {DOMRect} */ ({ left: 500, top: 760, width: 40, height: 40 });

  it('unminimize during the minimize animation keeps the window visible', async () => {
    const fake = fakeAnimate();
    try {
      const { wm, lifecycle } = setup({ motion: 'full', dockIconRect });
      const id = await lifecycle.launch('test.app');
      wm.minimize(id);
      const minimizing = fake.anims.at(-1);
      wm.unminimize(id);
      minimizing.finish();
      expect(wm.get(id).minimized).toBe(false);
      expect(lifecycle.get(id).suspendReasons).toEqual([]);
    } finally {
      fake.restore();
    }
  });

  it('ctx.window.restore() during the minimize animation keeps the window visible and its state', async () => {
    const fake = fakeAnimate();
    try {
      const { wm, lifecycle, handles } = setup({ motion: 'full', dockIconRect });
      const id = await lifecycle.launch('test.app');
      wm.snap(id, 'max');
      wm.minimize(id);
      const minimizing = fake.anims.at(-1);
      handles.get(id).restore();
      minimizing.finish();
      expect(wm.get(id).minimized).toBe(false);
      expect(wm.get(id).state).toBe('maximized');
    } finally {
      fake.restore();
    }
  });

  it('focus during the minimize animation keeps the window visible', async () => {
    const fake = fakeAnimate();
    try {
      const { wm, lifecycle } = setup({ motion: 'full', dockIconRect });
      const a = await lifecycle.launch('test.app');
      const b = await lifecycle.launch('test.app');
      wm.minimize(b);
      const minimizing = fake.anims.at(-1);
      wm.focus(a);
      wm.focus(b);
      minimizing.finish();
      expect(wm.get(b).minimized).toBe(false);
      expect(lifecycle.focusedId).toBe(b);
    } finally {
      fake.restore();
    }
  });

  it('minimizing every window at once (mobile Home) minimizes them all', async () => {
    const fake = fakeAnimate();
    try {
      const { wm, lifecycle } = setup({ motion: 'full', dockIconRect });
      const ids = [await lifecycle.launch('test.app'), await lifecycle.launch('test.app')];
      const from = fake.anims.length;
      for (const w of wm.list()) wm.minimize(w.id);
      for (const anim of fake.anims.slice(from)) anim.finish();
      expect(ids.map((id) => wm.get(id).minimized)).toEqual([true, true]);
    } finally {
      fake.restore();
    }
  });

  it('close during the minimize animation does not touch the closed window', async () => {
    const fake = fakeAnimate();
    try {
      let changes = 0;
      const { wm, lifecycle } = setup({ motion: 'full', dockIconRect, onChange: () => changes++ });
      const a = await lifecycle.launch('test.app');
      const b = await lifecycle.launch('test.app');
      wm.minimize(b);
      const minimizing = fake.anims.at(-1);
      await lifecycle.close(b);
      wm.focus(a);
      changes = 0;
      const before = wm.list().length;
      minimizing.finish();
      expect(minimizing.cancelled).toBe(true);
      expect(wm.list().length).toBe(before);
      expect(lifecycle.focusedId).toBe(a);
      expect(changes).toBe(0);
    } finally {
      fake.restore();
    }
  });
});
