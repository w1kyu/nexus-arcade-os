// @vitest-environment jsdom
// The Journal window. What is written must stay, and with a password it must not stay readable.
import { locks } from 'node:worker_threads';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bootAllApps, stubBrowserGaps } from '../helpers/all-apps.js';

let system;
/** @type {any} */
let ctx;
/** @type {any} */
let host;
/** @type {any} */
let app;
/** @type {string} */
let id;
/** @type {any} */
let entries;
const open = async () => {
  id = await system.lifecycle.launch('nexus.journal');
  entries = ctx.storage.collection('entries');
};
beforeEach(async () => {
  stubBrowserGaps();
  Object.defineProperty(navigator, 'locks', { value: locks, configurable: true }); // jsdom has none
  const onMount = (m, result, args) => {
    if (m.id === 'nexus.journal') [host, ctx, app] = [args[0], args[1], result];
    return result;
  };
  ({ system } = await bootAllApps({ onMount }));
  await open();
}, 20000);
afterEach(async () => {
  await settle();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await system?.stop();
  document.body.innerHTML = '';
});

const settle = (ms = 250) => new Promise((r) => setTimeout(r, ms)); // longer than the delay of a draft
/** @returns {Promise<any>} */
const find = (selector, text = '', root = host) =>
  vi.waitFor(() => {
    const found = [...root.querySelectorAll(selector)].find((el) => el.textContent.includes(text));
    if (!found) throw new Error(`no ${selector} "${text}"`);
    return found;
  }, 5000);
const press = async (label, root = host) => (await find('button', label, root)).click();
const fill = async (selector, value, root = host) => {
  const el = await find(selector, '', root);
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
};
const write = (text) => fill('textarea', text);
const text = () => host.querySelector('textarea')?.value;
const entry = (id, date, content, more = {}) => ({
  id,
  date,
  title: `Title ${id}`,
  content,
  mood: 3,
  createdAt: Date.parse(date),
  updatedAt: 1,
  ...more,
});
const contents = async () => (await entries.all()).map((e) => e.content).sort();

describe('Journal', () => {
  it('opens the entry that is clicked, and its text in the editor', async () => {
    await entries.put(entry('a', '2026-08-01', 'old text'));
    await entries.put(entry('b', '2026-08-02', 'new text'));
    await find('.nx-journal-markdown', 'new text');
    (await find('.nx-journal-entry-item', 'Title a')).click();
    await find('.nx-journal-markdown', 'old text');
    await press('Edit Entry');
    await find('textarea');
    expect(text()).toBe('old text');
  });
});
