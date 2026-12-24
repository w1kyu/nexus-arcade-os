// @vitest-environment jsdom
// The Vault says what really happened to the clipboard: a browser can refuse the copy and, without a click, the clearing.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { bootAllApps, stubBrowserGaps } from '../helpers/all-apps.js';

let system;
/** @type {any} */
let ctx;
/** @type {HTMLElement} */
let host;
const alert = vi.fn();
const writeText = vi.fn();
const find = (/** @type {string} */ selector, /** @type {string} */ text, root = /** @type {any} */ (host)) =>
  vi.waitFor(() => {
    const found = [...root.querySelectorAll(selector)].find((el) => el.textContent.includes(text));
    if (!found) throw new Error(`no ${selector} "${text}"`);
    return found;
  }, 5000);
const set = (/** @type {any} */ input, /** @type {string} */ value) => {
  input.value = value;
  input.dispatchEvent(new Event('input'));
};
/** @type {any[]} */
let timers;

beforeEach(async () => {
  stubBrowserGaps();
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  vi.stubGlobal('alert', alert.mockReset());
  timers = [];
  const real = globalThis.setTimeout;
  vi.stubGlobal('setTimeout', (/** @type {any} */ fn, /** @type {any} */ ms, /** @type {any[]} */ ...args) =>
    ms === 30000 ? timers.push(fn) : real(fn, ms, ...args),
  );
  ({ system } = await bootAllApps({ onMount: (_m, result, args) => (([host, ctx] = args), result) }));
  await system.lifecycle.launch('nexus.vault');
  await find('button', 'Save');
  for (const input of host.querySelectorAll('input')) set(input, 'a password');
  (await find('button', 'Save')).click();
  await vi.waitFor(() => expect(host.querySelector('.nx-vault-lock-screen')).toBeNull(), 5000);
  set(
    await vi.waitFor(() => host.querySelector('[placeholder*="GitHub"]') ?? Promise.reject(new Error('no form'))),
    'Mail',
  );
  set(host.querySelector('[placeholder*="username"]'), 'ada');
  (await find('button', 'Save')).click();
  (await find('.nx-vault-item', 'Mail')).click();
  await find('button', 'Edit Entry');
});
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await system?.stop();
  document.body.innerHTML = '';
});

it('after another window has deleted the shown entry, "Edit Entry" opens the one that is shown now', async () => {
  const entries = ctx.storage.collection('credentials');
  const [mail] = await entries.all();
  await entries.put({ ...mail, id: 'other', title: 'Shop' });
  await find('.nx-vault-item', 'Shop');
  await entries.delete(mail.id);
  await vi.waitFor(() => expect(host.querySelectorAll('.nx-vault-item')).toHaveLength(1), 5000);
  (await find('button', 'Edit Entry')).click();
  await vi.waitFor(() => expect(host.querySelector('[placeholder*="GitHub"]')?.value).toBe('Shop'));
});

it('says when the browser refuses the copy', async () => {
  writeText.mockRejectedValue(new Error('refused'));
  (await find('button', 'Copy')).click();
  await vi.waitFor(() => expect(alert).toHaveBeenCalledWith('Could not copy to the clipboard'));
  expect(timers).toHaveLength(0);
});

it('says when the browser refuses to clear the clipboard later', async () => {
  writeText.mockImplementation(async (text) => {
    if (!text) throw new Error('needs a click');
  });
  (await find('button', 'Copy')).click();
  await vi.waitFor(() => expect(alert).toHaveBeenCalledWith(expect.stringContaining('Copied')));
  expect(writeText).toHaveBeenLastCalledWith('ada');
  const notify = vi.spyOn(ctx, 'notify');
  timers[0]();
  await vi.waitFor(() =>
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ title: expect.stringContaining('still in the clipboard') }),
    ),
  );
});
