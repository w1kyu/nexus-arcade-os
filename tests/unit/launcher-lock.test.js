// @vitest-environment jsdom
// The launcher opens when the Mod key is tapped alone. Behind the lock screen (shortcuts off)
// that tap must do nothing.
import { describe, expect, it, vi } from 'vitest';
import { createEventBus } from '../../src/kernel/bus.js';
import { createLogger } from '../../src/kernel/logger.js';
import { createCommands } from '../../src/services/commands/commands.js';
import { createShortcuts } from '../../src/services/commands/shortcuts.js';
import { createLauncher } from '../../src/shell/launcher/launcher.js';
import { createLockScreen } from '../../src/shell/lock/lock.js';

function setup() {
  const bus = createEventBus();
  const logger = createLogger();
  const commands = createCommands({
    bus,
    log: logger.child('commands'),
    context: () => ({}),
    localize: (t) => (typeof t === 'string' ? t : t.en),
  });
  const shortcuts = createShortcuts({
    commands,
    bus,
    log: logger.child('shortcuts'),
    store: { get: async () => undefined, set: async () => {} },
    activeScope: () => null,
    apple: false,
  });
  const sys = {
    bus,
    commands,
    shortcuts,
    i18n: { locale: 'en' },
    settings: { get: () => 'bottom' },
    registry: { list: () => [], get: () => undefined, isEnabled: () => true, byCategory: () => ({}) },
  };
  const shell = /** @type {any} */ ({
    system: () => sys,
    t: (/** @type {string} */ k) => k,
    session: { data: { pinned: [], recentApps: [], recentFiles: [] }, schedule() {} },
    ui: {},
  });
  return { launcher: createLauncher(shell), shortcuts, bus, shell, sys };
}

/** Press and release Control alone. */
function tapMod() {
  dispatchEvent(new KeyboardEvent('keydown', { key: 'Control', ctrlKey: true }));
  dispatchEvent(new KeyboardEvent('keyup', { key: 'Control' }));
}

// The launchers stay attached to window between tests: the locked one goes first.
describe('launcher Mod tap', () => {
  it('does nothing while the lock screen has turned shortcuts off', () => {
    const { launcher, shortcuts } = setup();
    shortcuts.setEnabled(false, 'lock');
    tapMod();
    expect(launcher.isOpen()).toBe(false);
  });

  it('opens the launcher when shortcuts are on', () => {
    const { launcher } = setup();
    tapMod();
    expect(launcher.isOpen()).toBe(true);
    launcher.close();
  });
});

describe('launcher recent files', () => {
  it('takes over the list of another tab', () => {
    const { launcher, bus, shell } = setup();
    const { recentFiles } = shell.session.data;
    recentFiles.push({ path: '/a', name: 'a' });
    bus.emit('session:recent-files-changed', { recentFiles: [{ path: '/b', name: 'b' }], remote: true });
    expect(shell.session.data.recentFiles).toEqual([{ path: '/b', name: 'b' }]);
    launcher.close();
  });
});

describe('launcher pinned apps', () => {
  it('leave the open list when they are removed from the dock', async () => {
    const { launcher, shell, sys } = setup();
    const app = { id: 'notes', name: { en: 'Notes' }, icon: 'apps' };
    Object.assign(sys.registry, { list: () => [app], get: () => app });
    Object.assign(sys, { localize: (n) => n.en, t: (k) => k });
    const { session } = shell;
    session.data.pinned = ['notes'];
    session.setPinned = (ids) => (session.data.pinned = ids);
    launcher.open();
    const tile = () => document.querySelector('.nx-launcher:last-of-type .nx-launcher-tile');
    await vi.waitFor(() => expect(tile()).toBeTruthy());
    tile().dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    [...document.querySelectorAll('[role=menuitem]')].find((el) => el.textContent.includes('shell.unpin')).click();
    await vi.waitFor(() => expect(tile()).toBeNull());
    launcher.close();
  });
});

describe('launcher search', () => {
  it('opens the match of the typed text when Enter is faster than the list', async () => {
    const { launcher, shell, sys } = setup();
    const apps = ['notes', 'files'].map((id) => ({ id, name: { en: id }, icon: 'apps' }));
    const launched = [];
    Object.assign(sys.registry, {
      list: () => apps,
      get: (id) => apps.find((m) => m.id === id),
      byCategory: () => ({ tools: apps }),
    });
    sys.localize = (n) => n.en;
    sys.search = {
      query: async (q) => apps.filter((m) => m.id.startsWith(q)).map((m) => ({ type: 'app', data: { appId: m.id } })),
    };
    shell.launch = (id) => launched.push(id);
    launcher.open();
    const search = document.activeElement;
    search.value = 'fi';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await new Promise((r) => setTimeout(r, 10));
    expect(launched).toEqual(['files']);
  });
});

describe('lock', () => {
  it('suspends every app until the screen is unlocked', async () => {
    const { shell, sys } = setup();
    sys.profile = { id: 'p', name: 'Ada', accent: '#39f', avatar: { kind: 'identicon', seed: 'a' } };
    sys.profiles = { get: async () => sys.profile };
    sys.settings.onChange = () => {};
    const suspended = new Set();
    sys.lifecycle = {
      list: () => [{ id: 'game' }, { id: 'music' }],
      suspend: (id, reason) => suspended.add(`${id} ${reason}`),
      resume: (id, reason) => suspended.delete(`${id} ${reason}`),
    };
    await createLockScreen(shell).lock();
    expect([...suspended]).toEqual(['game locked', 'music locked']);
    /** @type {HTMLElement} */ (document.querySelector('.nx-lock .is-primary')).click();
    expect(suspended.size).toBe(0);
    document.querySelector('.nx-lock').remove();
  });
});

describe('unlock', () => {
  it('can be tried again after the check of the password failed', async () => {
    const { shell, sys } = setup();
    const profile = { id: 'p', name: 'Ada', accent: '#39f', avatar: { kind: 'identicon', seed: 'a' }, locked: 'pin' };
    const unlock = vi.fn().mockRejectedValueOnce(new Error('no storage')).mockResolvedValueOnce(true);
    sys.profile = profile;
    sys.profiles = { get: async () => profile, unlock };
    sys.lifecycle = { list: () => [] };
    sys.settings.onChange = () => {};
    const screen = createLockScreen(shell);
    await screen.lock();
    const form = document.querySelector('.nx-lock form');
    const submit = form.querySelector('[type=submit]');
    form.querySelector('input').value = '1234';
    form.requestSubmit(submit);
    await new Promise((r) => setTimeout(r, 10));
    expect(form.querySelector('.nx-lock-error').textContent).toBe('no storage');
    expect(submit.disabled).toBe(false);
    form.requestSubmit(submit);
    await new Promise((r) => setTimeout(r, 10));
    expect(document.querySelector('.nx-lock.is-leaving')).not.toBeNull();
  });

  it('waits 30 seconds at most, also when the clock was set back during the wait', async () => {
    vi.useFakeTimers();
    try {
      localStorage.setItem('nexus:attempts', JSON.stringify({ late: { count: 0, until: Date.now() + 86_400_000 } }));
      const { shell, sys } = setup();
      const profile = {
        id: 'late',
        name: 'Ada',
        accent: '#39f',
        avatar: { kind: 'identicon', seed: 'a' },
        locked: 'pin',
      };
      const unlock = vi.fn(async () => false);
      Object.assign(sys, { profile, profiles: { get: async () => profile, unlock }, lifecycle: { list: () => [] } });
      sys.settings.onChange = () => {};
      document.querySelector('.nx-lock')?.remove();
      await createLockScreen(shell).lock();
      const form = document.querySelector('.nx-lock form');
      expect(form.querySelector('[type=submit]').disabled).toBe(true);
      await vi.advanceTimersByTimeAsync(30_001);
      form.querySelector('input').value = '1234';
      form.requestSubmit(form.querySelector('[type=submit]'));
      await vi.advanceTimersByTimeAsync(10);
      expect(unlock).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });
});
