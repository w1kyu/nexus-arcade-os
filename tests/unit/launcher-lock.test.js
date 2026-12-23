// @vitest-environment jsdom
// The launcher opens when the Mod key is tapped alone. Behind the lock screen (shortcuts off)
// that tap must do nothing.
import { describe, expect, it } from 'vitest';
import { createEventBus } from '../../src/kernel/bus.js';
import { createLogger } from '../../src/kernel/logger.js';
import { createCommands } from '../../src/services/commands/commands.js';
import { createShortcuts } from '../../src/services/commands/shortcuts.js';
import { createLauncher } from '../../src/shell/launcher/launcher.js';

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
  return { launcher: createLauncher(shell), shortcuts, bus, shell };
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
