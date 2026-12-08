// @vitest-environment jsdom
// The window switcher keeps the window order it read on open. A window that closes while it is
// open must drop out of the list, and the switcher must not stay open when the page loses focus.
import { afterEach, describe, expect, it } from 'vitest';
import { createEventBus } from '../../src/kernel/bus.js';
import { createLifecycle } from '../../src/kernel/lifecycle.js';
import { createLogger } from '../../src/kernel/logger.js';
import { createRegistry } from '../../src/kernel/registry.js';
import { createSwitcher } from '../../src/shell/wm/switcher.js';
import { createWindowManager } from '../../src/shell/wm/window-manager.js';
import { createFakeClock } from '../helpers/fake-clock.js';
import { testManifest } from '../helpers/manifests.js';

Element.prototype.scrollIntoView ??= () => {}; // jsdom has no layout

afterEach(() => {
  document.body.innerHTML = '';
});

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
    commands: { register() {} },
    shortcuts: { setDefault() {} },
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
  const switcher = createSwitcher(/** @type {any} */ ({ system: () => sys, t: (k) => k, wm }));
  return { wm, lifecycle, switcher };
}

const key = (k) => dispatchEvent(new KeyboardEvent('keydown', { key: k }));
const items = () => document.querySelectorAll('.nx-switcher-backdrop:not([hidden]) .nx-sw-item');

describe('window switcher', () => {
  it('drops a window that closes while the switcher is open', async () => {
    const { lifecycle, switcher } = setup();
    const a = await lifecycle.launch('test.app');
    await lifecycle.launch('test.app');
    await lifecycle.launch('test.app');
    switcher.open(1);
    await new Promise((r) => setTimeout(r)); // the opening key press is skipped once
    expect(items()).toHaveLength(3);
    await lifecycle.close(a);
    expect(items()).toHaveLength(2);
    key('ArrowRight');
    expect(items()).toHaveLength(2);
    key('Enter');
    expect(switcher.isOpen()).toBe(false);
  });

  it('closes when the page loses focus', async () => {
    const { lifecycle, switcher } = setup();
    await lifecycle.launch('test.app');
    await lifecycle.launch('test.app');
    switcher.open(1);
    dispatchEvent(new Event('blur'));
    expect(switcher.isOpen()).toBe(false);
  });
});
