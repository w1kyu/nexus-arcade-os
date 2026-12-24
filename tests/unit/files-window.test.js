// @vitest-environment jsdom
// The Files window on the real system: it follows what other windows and tabs do.
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { bootAllApps, stubBrowserGaps } from '../helpers/all-apps.js';

/** @type {any} */
let system;
/** @type {any} */
let vfs;
let D = '';
beforeAll(async () => {
  stubBrowserGaps();
  ({ system } = await bootAllApps());
  vfs = system.vfs;
  D = `${vfs.home}/Documents`;
}, 60_000);
afterAll(() => system.stop());
afterEach(async () => {
  for (const { id } of system.lifecycle.list()) await system.lifecycle.close(id);
});

/** @param {string} path @param {string} [view] */
async function openFiles(path, view = 'icons') {
  await system.lifecycle.launch('nexus.files', { restoredState: { location: path, view } });
  const root = /** @type {HTMLElement} */ ([...document.querySelectorAll('[data-testid=files]')].at(-1));
  const find = (/** @type {string} */ sel) => /** @type {any} */ (root.querySelector(sel));
  return {
    find,
    crumbs: () => find('[data-testid=files-crumbs]').textContent,
    status: () => find('[data-testid=files-status]').textContent,
    names: () => [...root.querySelectorAll('.nx-files-name')].map((e) => e.textContent),
    press: (/** @type {string} */ sel, /** @type {string} */ key, extra = {}) =>
      find(sel).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...extra })),
  };
}
/** Waits for a notification with this text. @param {string} text */
const notice = (text) =>
  vi.waitFor(async () =>
    expect((await system.notifications.history()).some((/** @type {any} */ n) => n.body?.includes(text))).toBe(true),
  );

it('follows its folder when that folder, or one above it, is renamed elsewhere', async () => {
  await vfs.writeFile(`${D}/one/in/a.txt`, 'a', { createParents: true });
  const win = await openFiles(`${D}/one/in`);
  await vfs.rename(`${D}/one/in`, 'inner');
  await vi.waitFor(() => expect(win.crumbs()).toContain('oneinner'));
  await vfs.rename(`${D}/one`, 'two');
  await vi.waitFor(() => expect(win.crumbs()).toContain('twoinner'));
  await vi.waitFor(() => expect(win.names()).toContain('a.txt'));
  await vfs.trash(`${D}/two`);
  await vi.waitFor(() => expect(win.crumbs()).toBe('Home'));
});

it('updates every folder of the column view', async () => {
  await vfs.mkdir(`${D}/cols`);
  const win = await openFiles(`${D}/cols`, 'columns');
  await vfs.writeFile(`${D}/beside.txt`, '');
  await vi.waitFor(() => expect(win.names()).toContain('beside.txt'));
});

it('a load that was already running does not end a rename', async () => {
  await vfs.writeFile(`${D}/ren/a.txt`, '', { createParents: true });
  const win = await openFiles(`${D}/ren`);
  await vfs.writeFile(`${D}/ren/b.txt`, '');
  win.press('[data-testid=files-view]', 'F5');
  win.find('.nx-files-item').click();
  win.press('.nx-files-item', 'F2');
  const input = win.find('.nx-files-rename');
  input.value = 'half';
  await new Promise((resolve) => setTimeout(resolve, 300)); // longer than the load: nothing may happen
  expect(input.isConnected).toBe(true);
  expect(await vfs.exists(`${D}/ren/half`)).toBe(false);
  win.press('.nx-files-rename', 'Escape');
  await vi.waitFor(() => expect(win.names()).toEqual(['a.txt', 'b.txt']));
});

it('keeps a name with a space at the end when the rename changes nothing', async () => {
  await vfs.writeFile(`${D}/sp/a `, '', { createParents: true });
  const win = await openFiles(`${D}/sp`);
  win.find('.nx-files-item').click();
  win.press('.nx-files-item', 'F2');
  win.press('.nx-files-rename', 'Enter');
  await vi.waitFor(() => expect(win.names()).toHaveLength(1));
  expect(win.find('.nx-files-rename')).toBe(null);
  expect((await vfs.list(`${D}/sp`)).map((/** @type {any} */ n) => n.name)).toEqual(['a ']);
});

it('shows the name again when a rename is cancelled', async () => {
  await vfs.writeFile(`${D}/esc/a.txt`, '', { createParents: true });
  const win = await openFiles(`${D}/esc`);
  win.find('.nx-files-item').click();
  win.press('.nx-files-item', 'F2');
  win.press('.nx-files-rename', 'Escape');
  await vi.waitFor(() => expect(win.names()).toEqual(['a.txt']));
});

it('shows every result of a tag and of a search', async () => {
  for (let i = 0; i < 205; i++) await vfs.writeFile(`${D}/many-${i}`, '', { tags: ['many'] });
  const win = await openFiles('tag:many');
  await vi.waitFor(() => expect(win.status()).toContain('205'));
  win.find('[data-testid=files-search]').value = 'many-';
  win.find('[data-testid=files-search]').dispatchEvent(new Event('input'));
  await vi.waitFor(() => expect(win.status()).toMatch(/205.*many-/));
});

it('says which files were not added, and that tags could not be saved', async () => {
  await vfs.writeFile(`${D}/up/a.txt`, '', { createParents: true });
  const win = await openFiles(`${D}/up`);
  const long = 'x'.repeat(300);
  Object.defineProperty(win.find('input[type=file]'), 'files', {
    value: [new File(['1'], long), new File(['2'], 'ok')],
  });
  win.find('input[type=file]').dispatchEvent(new Event('change'));
  await notice(long);
  await vi.waitFor(() => expect(win.names()).toContain('ok'));

  win.find('.nx-files-item').click();
  win.press('.nx-files-item', 'Enter', { altKey: true });
  const tags = await vi.waitFor(() => {
    const el = /** @type {HTMLInputElement | null} */ (document.querySelector('[data-testid=files-props-tags]'));
    expect(el).toBeTruthy();
    return /** @type {HTMLInputElement} */ (el);
  });
  await vfs.trash(`${D}/up/a.txt`);
  tags.value = 'new';
  /** @type {HTMLElement} */ (document.querySelector('.nx-modal .is-primary')).click();
  await notice('up/a.txt');
});
