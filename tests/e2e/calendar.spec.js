// @ts-check
import { expect, test } from '@playwright/test';
import { collectErrors, pressMod, startNexus } from '../helpers/nexus.js';

/** @typedef {import('@playwright/test').Page} Page */

const calWin = (/** @type {Page} */ page) => page.locator('.nx-windows .nx-window[data-app="nexus.calendar"]');

async function openCalendar(/** @type {Page} */ page) {
  await pressMod(page, 'k');
  await page.locator('.nx-palette-input').fill('Calendar');
  const opt = page
    .locator('.nx-palette-list')
    .getByRole('option', { name: /^Calendar/ })
    .first();
  await expect(opt).toBeVisible();
  await opt.click();
  await expect(calWin(page)).toBeVisible();
}

test.describe('calendar', () => {
  test.skip(({ isMobile }) => isMobile, 'keyboard flows');

  test('switch views, quick-add event, edit in inspector, and verify overlays', async ({ page }) => {
    test.setTimeout(60_000);
    const errors = collectErrors(page);
    await startNexus(page);
    await page.keyboard.press('Escape');
    await openCalendar(page);

    const win = calWin(page);
    await expect(win.locator('.nx-cal')).toBeVisible();
    await expect(win.locator('.nx-cal-timegrid-wrap')).toBeVisible();

    // Quick add an event on today
    const quickInput = win.locator('.nx-cal-quick-input');
    await quickInput.fill('Architecture Review today 13:00-14:00 @Room 302');
    await quickInput.press('Enter');

    // Inspector opens automatically for the new event
    await expect(win.locator('.nx-cal-inspector')).toBeVisible();
    await expect(win.locator('.nx-cal-timed-event', { hasText: 'Architecture Review' })).toBeVisible();

    // The date fields are next to each other, not one over the other
    const dates = win.locator('.nx-cal-field-row input[type="date"]');
    await expect(dates).toHaveCount(2);
    // The form is drawn again when the new event is stored: measure again when the fields were replaced.
    await expect(async () => {
      const [startBox, endBox] = await dates.evaluateAll((els) => els.map((el) => el.getBoundingClientRect()));
      expect(startBox.right).toBeLessThan(endBox.left);
    }).toPass({ timeout: 10_000 });

    // Save changes in inspector
    await win
      .locator('.nx-cal-inspector')
      .getByRole('button', { name: /Save|Speichern/ })
      .click();
    await expect(win.locator('.nx-cal-inspector')).toBeHidden();

    // Switch to Month view
    await win.locator('.nx-cal-toolbar .nx-btn-group button').nth(2).click();
    await expect(win.locator('.nx-cal-month-grid')).toBeVisible();
    await expect(win.locator('.nx-cal-pill', { hasText: 'Architecture Review' })).toBeVisible();

    // Switch to Day view
    await win.locator('.nx-cal-toolbar .nx-btn-group button').nth(0).click();
    await expect(win.locator('.nx-cal-timegrid-wrap')).toBeVisible();

    // Switch to Year view
    await win.locator('.nx-cal-toolbar .nx-btn-group button').nth(3).click();
    await expect(win.locator('.nx-cal-year-grid')).toBeVisible();

    // Switch to Agenda view
    await win.locator('.nx-cal-toolbar .nx-btn-group button').nth(4).click();
    await expect(win.locator('.nx-cal-agenda')).toBeVisible();
    await expect(win.locator('.nx-cal-agenda-row', { hasText: 'Architecture Review' })).toBeVisible();

    expect(errors).toEqual([]);
  });

  test('the all-day row of the week lines up with the days while the form is open', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-12-23T10:00:00') }); // a week with holidays
    await startNexus(page);
    await page.keyboard.press('Escape');
    await openCalendar(page);
    const win = calWin(page);
    await win
      .getByRole('button', { name: /New Event|Neuer Termin/i })
      .first()
      .click();
    await expect(win.locator('.nx-cal-inspector')).toBeVisible();
    await expect(win.locator('.nx-cal-timegrid-allday .nx-cal-pill').first()).toBeVisible();
    const lefts = (/** @type {string} */ row) =>
      win.locator(`${row} > *`).evaluateAll((cells) => cells.map((c) => Math.round(c.getBoundingClientRect().left)));
    expect(await lefts('.nx-cal-timegrid-allday')).toEqual(await lefts('.nx-cal-timegrid-head'));
  });

  test('"New event" and "New task" from the palette reach the open apps', async ({ page }) => {
    const errors = collectErrors(page);
    await startNexus(page);
    await page.keyboard.press('Escape');
    const choose = async (/** @type {string} */ query, /** @type {RegExp} */ name) => {
      await pressMod(page, 'k');
      await page.locator('.nx-palette-input').fill(query);
      await page.locator('.nx-palette-list').getByRole('option', { name }).first().click();
    };
    await openCalendar(page);
    await expect(calWin(page).locator('.nx-cal-inspector')).toBeHidden();
    await choose('>New calendar event', /^New calendar event/);
    await expect(calWin(page).locator('.nx-cal-inspector input').first()).toHaveValue('New Event');

    await choose('Tasks', /^Tasks/);
    const tasks = page.locator('.nx-windows .nx-window[data-app="nexus.tasks"]');
    await expect(tasks.locator('.nx-tasks-quickadd input')).toBeVisible();
    await openCalendar(page); // Tasks is open, but not in front
    await choose('>New task', /^New task/i);
    await expect(tasks.locator('.nx-tasks-quickadd input')).toBeFocused();
    expect(errors).toEqual([]);
  });
});
