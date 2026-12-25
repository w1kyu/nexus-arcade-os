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
    const dates = '.nx-cal-field-row input[type="date"]';
    await expect(win.locator(dates)).toHaveCount(2);
    // Found and measured in one step (evaluateAll takes two): the form is drawn again when the new event is stored.
    const [startBox, endBox] = await win.evaluate(
      (el, fields) => [...el.querySelectorAll(fields)].map((field) => field.getBoundingClientRect()),
      dates,
    );
    expect(startBox.right).toBeLessThan(endBox.left);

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
    // Both rows in one step: the window still moves a little while it opens.
    const [allDay, head] = await win.evaluate((el) =>
      ['.nx-cal-timegrid-allday', '.nx-cal-timegrid-head'].map((row) =>
        [...el.querySelectorAll(`${row} > *`)].map((cell) => Math.round(cell.getBoundingClientRect().left)),
      ),
    );
    expect(allDay).toHaveLength(8);
    expect(allDay).toEqual(head);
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
    await expect(calWin(page).locator('.nx-cal-inspector input').first()).toHaveValue('New event');

    await choose('Tasks', /^Tasks/);
    const tasks = page.locator('.nx-windows .nx-window[data-app="nexus.tasks"]');
    await expect(tasks.locator('.nx-tasks-quickadd input')).toBeVisible();
    await openCalendar(page); // Tasks is open, but not in front
    await choose('>New task', /^New task/i);
    await expect(tasks.locator('.nx-tasks-quickadd input')).toBeFocused();
    expect(errors).toEqual([]);
  });
});
