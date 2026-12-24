// A click on a reminder opens what it is about: from its toast, from the notification center
// after a reload, and from a system notification.
import { expect, test } from '@playwright/test';
import { collectErrors, pressMod, startNexus, waitForDesktop, waitForStored } from '../helpers/nexus.js';

/** @typedef {import('@playwright/test').Page} Page */

const calendar = (/** @type {Page} */ page) => page.locator('.nx-windows .nx-window[data-app="nexus.calendar"]');
const toast = (/** @type {Page} */ page) => page.locator('.nx-toast').getByRole('button', { name: /^Dentist/ });

/** Stores an event in ten days and its reminder, then reloads: the reminder comes at the start. @param {Page} page */
async function remind(page, settings = {}) {
  await page.evaluate(async (settings) => {
    const name = (await indexedDB.databases()).find((d) => d.name?.startsWith('nexus-profile-'))?.name ?? '';
    const db = await new Promise((done, fail) => {
      const request = indexedDB.open(name);
      request.onsuccess = () => done(request.result);
      request.onerror = () => fail(request.error);
    });
    const day = new Date(Date.now() + 10 * 86_400_000).toLocaleDateString('sv');
    const at = Date.now();
    const tx = db.transaction(['app:nexus.calendar/events', 'jobs', 'settings'], 'readwrite');
    tx.objectStore('app:nexus.calendar/events').put({
      id: 'dentist',
      calendarId: 'personal',
      title: 'Dentist',
      startDate: day,
      startTime: '10:00',
      endDate: day,
      endTime: '11:00',
      allDay: false,
      location: '',
      description: '',
      color: 'cyan',
      timeZone: 'Europe/Berlin',
      recurrence: null,
      exdates: [],
      overrides: {},
      reminders: [],
      createdAt: at,
      updatedAt: at,
    });
    tx.objectStore('jobs').put({
      id: 'job',
      app: 'nexus.calendar',
      kind: 'reminder',
      title: 'Dentist',
      body: day,
      at,
      nextAt: at,
      createdAt: at,
      command: 'shell.launchApp',
      args: { appId: 'nexus.calendar', args: { focusDate: day, selectEventId: 'dentist' } },
    });
    for (const [key, value] of Object.entries(settings))
      tx.objectStore('settings').put({ scope: 'system', key, value });
    await new Promise((done, fail) => {
      tx.oncomplete = done;
      tx.onerror = () => fail(tx.error);
    });
    db.close();
  }, settings);
  await page.reload();
  await waitForDesktop(page);
}

async function expectEventOpen(/** @type {Page} */ page) {
  await expect(calendar(page).locator('.nx-cal-inspector input').first()).toHaveValue('Dentist');
}

test('a reminder opens its event from the toast with the keyboard, and from the notification center later', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await startNexus(page);
  await remind(page);
  await toast(page).focus();
  await page.keyboard.press('Enter');
  await expectEventOpen(page);
  await expect(toast(page)).toHaveCount(0);

  await page.reload();
  await waitForDesktop(page);
  await expect(calendar(page).locator('.nx-cal-inspector')).toBeHidden();
  await page.keyboard.press('Alt+n');
  await page
    .locator('.nx-center')
    .getByRole('button', { name: /^Dentist/ })
    .click();
  await expect(page.locator('.nx-center-backdrop')).toBeHidden();
  await expectEventOpen(page);
  expect(errors).toEqual([]);
});

test.describe('while Calendar still starts', () => {
  test.use({ serviceWorkers: 'block' }); // it would answer before page.route()

  test('a reload does not open the event of the reminder again', async ({ page }) => {
    await startNexus(page);
    await remind(page);
    // Welcome opens at every start without windows. On a phone it would cover Calendar after the reload.
    await page.locator('.nx-windows [data-app="nexus.welcome"] [data-action="close"]').click();
    const script = /\/assets\/calendar-[^/]+\.js$/;
    await page.route(script, () => {}); // never answers: Calendar keeps loading until the reload
    await toast(page).click();
    await waitForStored(page, 'kv', /"appId":"nexus\.calendar","args":\{"focusDate"/);
    await page.unroute(script);

    await page.reload();
    await waitForDesktop(page);
    await expect(calendar(page).locator('.nx-cal-body')).toBeVisible();
    await expect(calendar(page).locator('.nx-cal-inspector')).toBeHidden();
  });
});

test('a system notification brings the tab to the front and opens the event, but not over the lock screen', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const w = /** @type {any} */ (window);
    w.sent = [];
    w.focused = 0;
    w.focus = () => w.focused++;
    w.Notification = class {
      static permission = 'granted';
      constructor() {
        w.sent.push(this);
      }
      close() {}
    };
    Object.defineProperty(document, 'hidden', { get: () => true });
  });
  await startNexus(page);
  await remind(page, { browserNotifications: true });
  const click = () => page.evaluate(() => /** @type {any} */ (window).sent[0].onclick());
  await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).sent.length)).toBe(1);

  await pressMod(page, 'l');
  await expect(page.locator('.nx-lock')).toBeVisible();
  await click();
  await page.waitForTimeout(500);
  await expect(calendar(page)).toHaveCount(0);

  await page.locator('.nx-lock .nx-btn.is-primary').click();
  await expect(page.locator('.nx-lock')).toHaveCount(0);
  await click();
  await expectEventOpen(page);
  expect(await page.evaluate(() => /** @type {any} */ (window).focused)).toBeGreaterThan(0);
});
