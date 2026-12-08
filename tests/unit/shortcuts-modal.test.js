// @vitest-environment jsdom
// A shell modal (confirm dialog, palette, switcher) has the keyboard, but the lifecycle still
// names the window behind it as focused. Keys pressed in the modal must not act on that window:
// Alt+W in a "Delete permanently?" dialog used to close the Files window behind it.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEventBus } from '../../src/kernel/bus.js';
import { createLogger } from '../../src/kernel/logger.js';
import { createCommands } from '../../src/services/commands/commands.js';
import { createShortcuts } from '../../src/services/commands/shortcuts.js';

afterEach(() => {
  document.body.innerHTML = '';
});

function setup() {
  const bus = createEventBus();
  const logger = createLogger();
  const commands = createCommands({
    bus,
    log: logger.child('commands'),
    context: () => ({ appFocused: true, focusedApp: 'nexus.files', inputFocused: false }),
    localize: (t) => (typeof t === 'string' ? t : t.en),
  });
  const closeWindow = vi.fn();
  const openPalette = vi.fn();
  commands.register({ id: 'wm.close', title: 'Close', shortcut: 'Alt+W', when: 'appFocused', run: closeWindow });
  commands.register({ id: 'shell.palette', title: 'Palette', shortcut: 'Ctrl+K', run: openPalette });
  const shortcuts = createShortcuts({
    commands,
    bus,
    log: logger.child('shortcuts'),
    store: { get: async () => undefined, set: async () => {} },
    activeScope: () => 'nexus.files#1',
    apple: false,
  });
  shortcuts.setDefault('wm.close', 'Alt+W');
  shortcuts.setDefault('shell.palette', 'Ctrl+K');
  const appShortcut = vi.fn();
  shortcuts.register('Ctrl+L', appShortcut, { scope: 'nexus.files#1' });
  /** @param {Element} target @param {object} init */
  const press = (target, init) => {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
    Object.defineProperty(event, 'target', { value: target });
    return shortcuts.handle(event);
  };
  return { press, closeWindow, openPalette, appShortcut };
}

/** A shell dialog as openModal() builds it, with a button that has the focus. */
function shellModal() {
  const dialog = document.createElement('div');
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  const button = document.createElement('button');
  dialog.append(button);
  document.body.append(dialog);
  return button;
}

describe('shortcuts under a shell modal', () => {
  it('window and app shortcuts do nothing while a shell modal has the focus', () => {
    const { press, closeWindow, appShortcut } = setup();
    const button = shellModal();
    expect(press(button, { key: 'w', code: 'KeyW', altKey: true })).toBe(false);
    expect(press(button, { key: 'l', code: 'KeyL', ctrlKey: true })).toBe(false);
    expect(closeWindow).not.toHaveBeenCalled();
    expect(appShortcut).not.toHaveBeenCalled();
  });

  it('global shortcuts still work in a modal, and everything works outside one', async () => {
    const { press, closeWindow, openPalette, appShortcut } = setup();
    expect(press(shellModal(), { key: 'k', code: 'KeyK', ctrlKey: true })).toBe(true);
    await Promise.resolve();
    expect(openPalette).toHaveBeenCalledOnce();

    const windowBody = document.createElement('div');
    windowBody.className = 'nx-window';
    document.body.append(windowBody);
    expect(press(windowBody, { key: 'w', code: 'KeyW', altKey: true })).toBe(true);
    expect(press(windowBody, { key: 'l', code: 'KeyL', ctrlKey: true })).toBe(true);
    await Promise.resolve();
    expect(closeWindow).toHaveBeenCalledOnce();
    expect(appShortcut).toHaveBeenCalledOnce();
  });

  it('a dialog inside an app window is part of that app', () => {
    const { press, appShortcut } = setup();
    const win = document.createElement('div');
    win.className = 'nx-window';
    const inner = document.createElement('div');
    inner.setAttribute('aria-modal', 'true');
    const field = document.createElement('button');
    inner.append(field);
    win.append(inner);
    document.body.append(win);
    expect(press(field, { key: 'l', code: 'KeyL', ctrlKey: true })).toBe(true);
    expect(appShortcut).toHaveBeenCalledOnce();
  });
});
