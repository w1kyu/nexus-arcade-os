// @vitest-environment jsdom
// Notification center: a refresh keeps the keyboard focus, and only live action buttons show.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEventBus } from '../../src/kernel/bus.js';
import { createLogger } from '../../src/kernel/logger.js';
import { createNotifications, NOTIFICATIONS_STORE_SCHEMA } from '../../src/services/notifications/notifications.js';
import { createIdbEngine } from '../../src/services/storage/engine-idb.js';
import { createNotificationCenter } from '../../src/shell/center/center.js';

afterEach(() => {
  document.body.innerHTML = '';
});

/** One browser tab. @param {any} db */
function tab(db) {
  const bus = createEventBus();
  const settings = { get: () => false, set: async () => {}, onChange() {} };
  const store = { get: async () => undefined, set: async () => {} };
  const notifications = createNotifications({
    db,
    bus,
    log: createLogger(),
    settings: /** @type {any} */ (settings),
    store,
  });
  const sys = {
    bus,
    settings,
    notifications,
    theme: { scheme: 'dark' },
    registry: { get: () => undefined },
    localize: (n) => n.en,
    i18n: { format: { ago: () => '' } },
    commands: { register: () => () => {} },
    shortcuts: { setDefault() {} },
  };
  const center = createNotificationCenter(/** @type {any} */ ({ system: () => sys, t: (k) => k, ui: {} }));
  return { center, notifications };
}
const item = (title) => [...document.querySelectorAll('.nx-center-item')].find((el) => titleOf(el) === title);
const titleOf = (el) => el?.querySelector('strong')?.textContent;
const clearButton = (title) => item(title)?.querySelector('[aria-label="center.clear"]');
const tryButton = () => item('Tip').querySelector('.nx-center-actions button');
const open = () => createIdbEngine().open('profile', NOTIFICATIONS_STORE_SCHEMA);

describe('notification center', () => {
  it('shows action buttons only while something answers them', async () => {
    const db = await open();
    const { center, notifications } = tab(db);
    const onAction = vi.fn();
    (await notifications.notify({ title: 'Tip', actions: [{ id: 'try', label: 'Try' }] })).onAction(onAction);
    center.open();
    await vi.waitFor(() => expect(item('Tip')).toBeTruthy());
    tryButton().click();
    expect(onAction).toHaveBeenCalledWith('try');

    document.body.innerHTML = '';
    tab(db).center.open(); // after a reload
    await vi.waitFor(() => expect(item('Tip')).toBeTruthy());
    expect(tryButton()).toBeNull();
  });

  it('keeps the keyboard focus when the list or the tiles are drawn again', async () => {
    const { center, notifications } = tab(await open());
    for (const title of ['a', 'b', 'c']) await notifications.notify({ title });
    center.open();
    await vi.waitFor(() => expect(item('a')).toBeTruthy());
    const focused = () => titleOf(document.activeElement?.closest('.nx-center-item'));

    clearButton('b').focus();
    await notifications.notify({ title: 'd' });
    await vi.waitFor(() => expect(item('d')).toBeTruthy());
    expect(focused()).toBe('b');

    clearButton('b').click(); // the one in its place gets the focus
    await vi.waitFor(() => expect(item('b')).toBeUndefined());
    expect(['a', 'c']).toContain(focused());

    const tile = /** @type {HTMLElement} */ (document.querySelector('[data-tile="mute"]'));
    tile.focus();
    tile.click();
    await vi.waitFor(() => expect(tile.isConnected).toBe(false));
    expect(/** @type {HTMLElement} */ (document.activeElement).dataset.tile).toBe('mute');
  });
});
