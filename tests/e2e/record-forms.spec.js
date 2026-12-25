// @ts-check
import { expect, test } from '@playwright/test';
import { collectErrors, pressMod, startNexus, waitForDesktop, waitForStored } from '../helpers/nexus.js';

/** @typedef {import('@playwright/test').Page} Page */

test.skip(({ isMobile }) => isMobile, 'keyboard and window flows');

async function openApp(/** @type {Page} */ page, name, appId) {
  await pressMod(page, 'k');
  await expect(page.locator('.nx-palette-input')).toBeFocused();
  await page.keyboard.type(name);
  await expect(page.getByRole('option', { name: new RegExp(`^${name}`) }).first()).toBeVisible();
  await page.keyboard.press('Enter');
  const win = page.locator(`.nx-windows .nx-window[data-app="${appId}"]`);
  await expect(win).toBeVisible();
  return win;
}

for (const [name, appId, button, label] of [
  ['Exam Planner', 'nexus.exams', 'New Exam', 'Module'],
  ['Grade Tracker', 'nexus.grades', 'New Module', 'Module Name'],
  ['Timetable', 'nexus.timetable', 'New Course', 'Course Name'],
  ['Habits', 'nexus.habits', 'New Habit', 'Habit Name'],
  ['Budget', 'nexus.budget', 'New Account', 'Account Name'],
  ['Bookmarks', 'nexus.bookmarks', 'New Bookmark', 'Title'],
]) {
  test(`${name}: the text of an open form is there again after a reload, until Cancel`, async ({ page }) => {
    const errors = collectErrors(page);
    await startNexus(page);
    await page.keyboard.press('Escape');
    const win = await openApp(page, name, appId);
    await win.getByRole('button', { name: button }).first().click();
    const form = page.locator('.nx-modal');
    await form.getByLabel(label).first().fill('Typed before the reload');
    await waitForStored(page, 'kv', /Typed before the reload/, new RegExp(`"appId":"${appId}"`));

    await page.reload();
    await waitForDesktop(page);
    await expect(form.getByLabel(label).first()).toHaveValue('Typed before the reload');
    await form.getByRole('button', { name: 'Cancel' }).click();
    await expect(form).toHaveCount(0);

    await page.reload();
    await waitForDesktop(page);
    await expect(win).toBeVisible();
    await expect(form).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}

test('Bookmarks: a bookmark that another tab deletes does not come back with Save', async ({ page, context }) => {
  await startNexus(page);
  await page.keyboard.press('Escape');
  const win = await openApp(page, 'Bookmarks', 'nexus.bookmarks');
  await win.getByRole('button', { name: 'New Bookmark' }).first().click();
  const form = page.locator('.nx-modal');
  await form.getByLabel('URL').fill('https://two-tabs.test/');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form).toHaveCount(0);
  const card = (/** @type {import('@playwright/test').Locator} */ root) =>
    root.locator('.nx-bm-card', { hasText: 'two-tabs.test' });
  await card(win).getByRole('button', { name: 'Edit Bookmark' }).click();
  await form.getByLabel('Title').fill('My new title');

  await waitForStored(page, 'kv', /"appId":"nexus.bookmarks"/, /My new title/);

  const other = await context.newPage();
  await other.goto('/');
  await waitForDesktop(other);
  const otherWin = other.locator('.nx-window[data-app="nexus.bookmarks"]'); // from the session
  await expect(card(otherWin)).toBeVisible();
  await expect(other.locator('.nx-modal')).toHaveCount(0); // the text belongs to the first tab
  await card(otherWin).getByRole('button', { name: 'Delete' }).click();
  await other.locator('.nx-modal').getByRole('button').last().click();
  await expect(card(otherWin)).toHaveCount(0);

  await page.bringToFront();
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Not saved: this bookmark was deleted')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(form.getByLabel('Title')).toHaveValue('My new title');
  await expect(card(win)).toHaveCount(0);
});
