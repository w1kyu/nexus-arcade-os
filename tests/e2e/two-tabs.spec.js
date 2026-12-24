// @ts-check
// The same data open in two real browser tabs: nothing is lost without a question, and nothing comes back
// after a delete.
import { expect, test } from '@playwright/test';
import { pressMod, startNexus, storedRecords, waitForDesktop, waitForStored } from '../helpers/nexus.js';

/** @typedef {import('@playwright/test').Page} Page */
/** @typedef {import('@playwright/test').Locator} Locator */

test.skip(({ isMobile }) => isMobile, 'keyboard and window flows');

const appWindow = (/** @type {Page} */ page, /** @type {string} */ appId) =>
  page.locator(`.nx-windows .nx-window[data-app="${appId}"]`);

/** Two tabs of one profile, both with the window that the command lines open. */
async function twoTabs(/** @type {Page} */ page, /** @type {string} */ appId, /** @type {string[]} */ ...lines) {
  await startNexus(page);
  await appWindow(page, 'nexus.welcome').getByRole('button', { name: 'Close', exact: true }).click();
  await pressMod(page, 'Alt+t');
  const input = page.getByTestId('term-input');
  for (const line of lines) {
    await expect(input).toBeFocused();
    await page.keyboard.type(line);
    await page.keyboard.press('Enter');
  }
  await expect(appWindow(page, appId)).toBeVisible();
  await waitForStored(page, 'kv', appId);
  const other = await page.context().newPage();
  await other.goto('/');
  await waitForDesktop(other);
  await expect(appWindow(other, appId)).toBeVisible();
  return { other, win: appWindow(page, appId), otherWin: appWindow(other, appId) };
}

/** The stored records as one text. */
const stored = async (/** @type {Page} */ page, store = 'vfs-content') =>
  JSON.stringify(await storedRecords(page, store));

/** Clicks both at the same moment, each once: the first save may already redraw the button of the other tab. */
async function clickBoth(/** @type {Locator[]} */ ...targets) {
  const buttons = await Promise.all(targets.map((target) => target.elementHandle()));
  await Promise.all(buttons.map((el) => el?.evaluate((node) => /** @type {HTMLElement} */ (node).click())));
}

for (const [name, appId, command, text, area] of [
  ['Edit', 'nexus.editor', 'open', 'text', '.cm-content'],
  ['Code', 'nexus.code', 'code', 'text', '.cm-content'],
  ['Write', 'nexus.write', 'write', '<p>text</p>', '[contenteditable=true]'],
]) {
  test(`${name}: two saves at the same moment, and one of them asks`, async ({ page }) => {
    const file = `~/Documents/both.${{ Edit: 'yaml', Code: 'js', Write: 'html' }[name]}`;
    const { other, win, otherWin } = await twoTabs(page, appId, `echo "${text}" > ${file}`, `${command} ${file}`);
    const tabs = [
      { tab: page, editor: win.locator(area).first(), typed: 'FIRST' },
      { tab: other, editor: otherWin.locator(area).first(), typed: 'SECOND' },
    ];
    for (const { tab, editor, typed } of tabs) {
      await expect(editor).toContainText('text');
      await editor.click();
      await tab.keyboard.type(typed);
      await expect(editor).toContainText(typed);
    }
    await Promise.all(tabs.map(({ tab }) => pressMod(tab, 's')));

    const question = (/** @type {Page} */ tab) => tab.locator('.nx-modal');
    await expect.poll(async () => (await question(page).count()) + (await question(other).count())).toBe(1);
    const [asked, saved] = (await question(page).count()) ? tabs : [...tabs].reverse();
    expect(await stored(page)).toContain(saved.typed);
    expect(await stored(page)).not.toContain(asked.typed);
    await expect(asked.editor).toContainText(asked.typed);
    await question(asked.tab).getByRole('button').last().click();
    await expect.poll(() => stored(page)).toContain(asked.typed);
    await expect(saved.editor).toContainText(asked.typed); // it shows the new version
  });
}

test('Notes: two texts typed at the same moment are both kept', async ({ page }) => {
  const { other, win, otherWin } = await twoTabs(page, 'nexus.notes', 'notes new Shared', 'open nexus.notes');
  for (const root of [win, otherWin]) {
    await root.locator('.nx-notes-list').locator('.nx-notes-card-title', { hasText: 'Shared' }).click();
    await expect(root.getByTestId('note-title')).toHaveValue('Shared');
    await root.locator('.cm-content').click();
  }
  await Promise.all([page.keyboard.type('FIRST'), other.keyboard.type('SECOND')]);
  await expect(async () => {
    const texts = await stored(page);
    expect(texts).toContain('FIRST');
    expect(texts).toContain('SECOND');
  }).toPass();
});

test('Tasks: two fields saved at the same moment, and a deleted task stays deleted', async ({ page }) => {
  const { win, otherWin } = await twoTabs(page, 'nexus.tasks', 'open nexus.tasks');
  await win.locator('.nx-tasks-quickadd input').fill('Shared task');
  await page.keyboard.press('Enter');
  for (const root of [win, otherWin]) await root.locator('.nx-tasks-row', { hasText: 'Shared task' }).click();
  const title = win.locator('.nx-tasks-detail input').first();
  const notes = otherWin.locator('.nx-tasks-detail textarea').first();
  await title.fill('New title');
  await notes.fill('New notes');
  await Promise.all([title.blur(), notes.blur()]);
  const tasks = () => stored(page, 'app:nexus.tasks/tasks');
  await expect(async () => {
    expect(await tasks()).toContain('New title');
    expect(await tasks()).toContain('New notes');
  }).toPass();

  await expect(otherWin.locator('.nx-tasks-row', { hasText: 'New title' })).toBeVisible();
  await notes.fill('Too late');
  await win.locator('.nx-tasks-detail').getByRole('button', { name: 'Delete' }).click();
  await page.locator('.nx-modal').getByRole('button', { name: 'OK' }).click();
  await expect.poll(tasks).not.toContain('New title');
  if (await notes.count()) await notes.blur();
  await expect(otherWin.locator('.nx-tasks-row', { hasText: 'New title' })).toHaveCount(0);
  expect(await tasks()).not.toContain('Too late');
});

test('Clock: a timer deleted in one tab stays deleted when the other starts it', async ({ page }) => {
  const { win, otherWin } = await twoTabs(page, 'nexus.clock', 'open nexus.clock');
  for (const root of [win, otherWin]) await root.locator('.nx-clock-nav').getByText('Timers').click();
  const timers = () => stored(page, 'app:nexus.clock/timers');
  await expect.poll(timers).toContain('Tea');
  const start = otherWin.getByRole('button', { name: 'Start' }).last();
  await expect(start).toBeVisible();
  await Promise.all([win.getByRole('button', { name: 'Delete timer' }).last().click(), start.click()]);
  await expect.poll(timers).not.toContain('Tea');
  for (const root of [win, otherWin]) await expect(root.getByText('Tea')).toHaveCount(0);
  expect(await timers()).not.toContain('Tea');
});

test('Calendar: two fields saved at the same moment, and a deleted event stays deleted', async ({ page }) => {
  const { win, otherWin } = await twoTabs(page, 'nexus.calendar', 'open nexus.calendar');
  await win.locator('.nx-cal-quick-input').fill('Shared event today 14:00');
  await page.keyboard.press('Enter');
  const events = () => stored(page, 'app:nexus.calendar/events');
  const form = (/** @type {Locator} */ root) => root.locator('.nx-cal-inspector');
  const open = (/** @type {Locator} */ root, /** @type {string} */ title) =>
    root.locator('.nx-cal-timed-event', { hasText: title }).click();
  await open(win, 'Shared event');
  await open(otherWin, 'Shared event');
  await form(win).getByLabel('Event title').fill('New title');
  await form(otherWin).getByLabel('Location').fill('New place');
  await clickBoth(...[win, otherWin].map((root) => form(root).getByRole('button', { name: 'Save' })));
  await expect(async () => {
    expect(await events()).toContain('New title');
    expect(await events()).toContain('New place');
  }).toPass();

  await open(win, 'New title');
  await open(otherWin, 'New title');
  await form(otherWin).getByLabel('Location').fill('Too late');
  await form(win).getByRole('button', { name: 'Delete' }).click();
  await page.locator('.nx-modal').getByRole('button', { name: 'OK' }).click();
  await expect.poll(events).not.toContain('New title');
  await form(otherWin).getByRole('button', { name: 'Save' }).click();
  await expect(otherWin.page().locator('.nx-modal')).toBeVisible(); // it says that the event is gone
  expect(await events()).not.toContain('Too late');
});

test('Snippets: two fields saved at the same moment, and a deleted snippet stays deleted', async ({ page }) => {
  const { win, otherWin } = await twoTabs(page, 'nexus.snippets', 'open nexus.snippets');
  const snippets = () => stored(page, 'app:nexus.snippets/snippets');
  const title = (/** @type {Locator} */ root) => root.locator('.nx-snippets-meta-bar input').first();
  const save = (/** @type {Locator} */ root) => root.getByRole('button', { name: 'Save' });
  await title(win).fill('New title');
  await otherWin.locator('.nx-snippets-code').first().fill('new code');
  await clickBoth(save(win), save(otherWin));
  await expect(async () => {
    expect(await snippets()).toContain('New title');
    expect(await snippets()).toContain('new code');
  }).toPass();

  await expect(title(otherWin)).toHaveValue('New title');
  await title(otherWin).fill('Too late');
  await win.getByRole('button', { name: 'Delete' }).click();
  await page.locator('.nx-modal').getByRole('button', { name: 'OK' }).click();
  await expect.poll(snippets).not.toContain('New title');
  await save(otherWin).click();
  await expect(otherWin.page().locator('.nx-modal')).toBeVisible(); // it says that the snippet is gone
  await expect(title(otherWin)).toHaveValue('Too late');
  expect(await snippets()).not.toContain('Too late');
});

test('Vault: one first password counts, and two fields saved at the same moment are both kept', async ({ page }) => {
  const { win, otherWin } = await twoTabs(page, 'nexus.vault', 'open nexus.vault');
  const roots = [win, otherWin];
  const passwords = ['First-Horse-9!', 'Second-Horse-9!'];
  for (const [i, root] of roots.entries()) {
    for (const input of await root.locator('input[type=password]').all()) await input.fill(passwords[i]);
  }
  await clickBoth(...roots.map((root) => root.getByRole('button', { name: 'Save' })));
  // The tab that was slower asks for the password of the faster one.
  const locked = (/** @type {Locator} */ root) => root.getByRole('button', { name: 'Unlock' });
  await expect.poll(async () => (await locked(win).count()) + (await locked(otherWin).count())).toBe(1);
  const late = (await locked(win).count()) ? 0 : 1;
  await roots[late].locator('input[type=password]').fill(passwords[1 - late]);
  await locked(roots[late]).click();

  const open = roots[1 - late];
  await open.getByPlaceholder('e.g. GitHub').fill('Shared entry');
  await open.getByRole('button', { name: 'Save' }).click();
  for (const root of roots) {
    await root.locator('.nx-vault-item', { hasText: 'Shared entry' }).click();
    await root.getByRole('button', { name: 'Edit Entry' }).click();
  }
  await win.getByPlaceholder('username or email').fill('new-user');
  await otherWin.getByPlaceholder('https://').fill('https://new.example');
  await clickBoth(...roots.map((root) => root.getByRole('button', { name: 'Save' })));
  await expect(async () => {
    const entry = await stored(page, 'app:nexus.vault/credentials');
    expect(entry).toContain('new-user');
    expect(entry).toContain('https://new.example');
  }).toPass();

  await win.getByRole('button', { name: 'Delete Entry' }).click();
  await page.locator('.nx-modal').getByRole('button', { name: 'OK' }).click();
  for (const root of roots) await expect(root.locator('.nx-vault-item', { hasText: 'Shared entry' })).toHaveCount(0);
});

test('Journal: the unsaved text of a closed tab comes back', async ({ page }) => {
  const { other, otherWin } = await twoTabs(page, 'nexus.journal', 'open nexus.journal');
  await otherWin.locator('textarea').first().fill('Not saved yet');
  await waitForStored(page, 'kv', 'Not saved yet');
  const owners = () =>
    page.evaluate(async () => (await navigator.locks.query()).held?.filter((l) => l.name?.startsWith('draft-owner:')));
  const before = (await owners())?.length ?? 0;
  await other.close();
  // WebKit frees the locks of a closed tab a moment later. Until then its text counts as in use.
  await expect.poll(async () => (await owners())?.length).toBeLessThan(before);
  await page.reload();
  await waitForDesktop(page);
  await expect(appWindow(page, 'nexus.journal').locator('textarea').first()).toHaveValue('Not saved yet');
});
