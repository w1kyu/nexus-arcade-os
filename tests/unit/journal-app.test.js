// @vitest-environment jsdom
// The Journal window. What is written must stay, and with a password it must not stay readable.
import { locks } from 'node:worker_threads';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bootAllApps, stubBrowserGaps } from '../helpers/all-apps.js';
import { formatLocalDate } from '../../src/ui/dates.js';
import { terminal } from '../../src/apps/journal/index.js';
import { computeMoodStats } from '../../src/apps/journal/model.js';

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
});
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
  });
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
/** Clicks a button of the open dialog. */
const answer = async (label) => press(label, await find('.nx-modal', '', document));
/** The window goes away as in a reload: nobody is asked. */
const reload = async () => {
  await settle();
  await system.lifecycle.close(id, { force: true });
  await open();
};
/** Everything that is stored for the Journal. */
const stored = async () => JSON.stringify([await entries.all(), await ctx.storage.kv.entries()]);
const encryptWith = async (password) => {
  await press('Set Journal Password');
  const dialog = await find('.nx-modal', '', document);
  for (const input of dialog.querySelectorAll('input')) {
    input.value = password;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
  await press('Save', dialog);
  await find('button', 'Lock Journal');
};
const unlock = async (password) => {
  await fill('.nx-journal-lock-screen input', password);
  await press('Unlock');
  await find('.nx-journal-toolbar');
};
const contents = async () => (await entries.all()).map((e) => e.content).sort();

describe('Journal', () => {
  it('the entries can be reached and opened with the keyboard, and the focus stays', async () => {
    const before = `${new Date().getFullYear() - 4}-${formatLocalDate().slice(5)}`;
    await entries.put(entry('a', before, 'old text'));
    await entries.put(entry('b', formatLocalDate(), 'new text'));
    await find('.nx-journal-markdown', 'new text');
    const item = await find('button.nx-journal-entry-item[aria-current="true"]', 'Title b');
    item.focus();
    expect(document.activeElement).toBe(item);
    await find('.nx-journal-on-this-day button', 'Title a');
    const other = await find('button.nx-journal-entry-item', 'Title a');
    other.focus();
    other.click(); // Enter and Space do this on a button
    await find('.nx-journal-markdown', 'old text');
    const opened = await find('button.nx-journal-entry-item[aria-current="true"]', 'Title a');
    expect(document.activeElement).toBe(opened);
  });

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

  it('mood on a day with several entries goes to the one written last, whose text stays', async () => {
    const { formatLocalDate } = await import('../../src/ui/dates.js');
    const today = formatLocalDate();
    await entries.put(entry('b', today, 'morning', { createdAt: 1 }));
    await entries.put(entry('a', today, 'evening', { createdAt: 2 }));
    await entries.put(entry(today, '2026-08-01', 'moved to August'));
    const io = (...args) => ({ args, out: (s) => (io.text += s), err: () => {}, text: '' });
    io.text = '';
    expect(await terminal.journal(ctx, /** @type {any} */ (io('mood', '5')))).toBe(0);
    expect(await entries.get('a')).toMatchObject({ mood: 5, content: 'evening' });
    expect(await entries.get('b')).toMatchObject({ mood: 3 });
    await terminal.journal(ctx, /** @type {any} */ (io('today')));
    expect(io.text).toMatch(/evening[^]*morning/);
    expect(computeMoodStats(await entries.all()).recentTimeline.at(-1)?.mood).toBe(5);
    await entries.delete('a');
    await entries.delete('b');
    await terminal.journal(ctx, /** @type {any} */ (io('mood', '4')));
    expect(await contents()).toEqual(['', 'moved to August']);
  });

  it('New Entry is empty and never replaces another entry, not even one of the same day', async () => {
    const { formatLocalDate } = await import('../../src/ui/dates.js');
    await entries.put(entry(formatLocalDate(), formatLocalDate(), 'first'));
    await find('.nx-journal-markdown', 'first');
    await press('New Entry');
    await find('textarea');
    expect(text()).toBe('');
    await write('second');
    await press('Save');
    await find('.nx-journal-markdown', 'second');
    expect(await contents()).toEqual(['first', 'second']);
  });

  it('typed text stays while the journal changes around it, and leaving it asks', async () => {
    await entries.put(entry('a', '2026-08-01', 'old text'));
    await find('.nx-journal-markdown', 'old text');
    await press('New Entry');
    await write('typed');
    await entries.put(entry('b', '2026-08-02', 'from the terminal'));
    await find('.nx-journal-entry-item', 'Title b');
    expect(text()).toBe('typed');
    await fill('.nx-journal-sidebar-search input', 'Title a');
    await vi.waitFor(() => expect(host.querySelectorAll('.nx-journal-entry-item')).toHaveLength(1));
    expect(text()).toBe('typed');

    await press('Cancel');
    await answer('Cancel');
    await settle();
    expect(text()).toBe('typed');
    (await find('.nx-journal-entry-item', 'Title a')).click();
    await answer('Cancel');
    await settle();
    expect(text()).toBe('typed');
    const closing = app.canClose();
    await answer('Save');
    expect(await closing).toBe(true);
    expect(await contents()).toEqual(['from the terminal', 'old text', 'typed']);
  });

  it('typed text comes back after a reload', async () => {
    await entries.put(entry('a', '2026-08-01', 'old text'));
    await find('.nx-journal-markdown', 'old text');
    await press('Edit Entry');
    await write('longer text');
    await reload();
    await vi.waitFor(() => expect(text()).toBe('longer text'));
    await press('Save');
    await find('.nx-journal-markdown', 'longer text');
    expect(await contents()).toEqual(['longer text']);
    await reload();
    await find('.nx-journal-markdown', 'longer text');
  });

  it('keeps both texts when the entry was changed elsewhere, and a mood set elsewhere', async () => {
    await entries.put(entry('a', '2026-08-01', 'old text'));
    await find('.nx-journal-markdown', 'old text');
    await press('Edit Entry');
    await write('mine');
    await entries.update('a', { mood: 5 });
    await press('Save');
    await find('.nx-journal-markdown', 'mine');
    expect(await entries.get('a')).toMatchObject({ content: 'mine', mood: 5 });
    await press('Edit Entry');
    await write('mine again');
    await entries.update('a', { content: 'theirs' });
    await press('Save');
    await find('.nx-journal-markdown', 'mine again');
    expect(await contents()).toEqual(['mine again', 'theirs']);
  });

  it('with a password, typed text is never readable in the storage and comes back after unlocking', async () => {
    await find('textarea');
    await encryptWith('geheim');
    await write('my secret');
    await vi.waitFor(async () => expect(await stored()).toContain('"secret"'));
    expect(await stored()).not.toContain('my secret');
    await reload();
    await unlock('geheim');
    await vi.waitFor(() => expect(text()).toBe('my secret'));
    await press('Lock Journal');
    await find('.nx-journal-lock-screen');
    expect(await stored()).not.toContain('my secret');
    await unlock('geheim');
    await find('.nx-journal-markdown', 'my secret');
  });

  it('setting a password encrypts the entries and drafts that exist; a failure half way loses nothing', async () => {
    await entries.put(entry('a', '2026-08-01', 'first secret'));
    await entries.put(entry('b', '2026-08-02', 'second secret'));
    const draft = { id: 'c', base: null, text: { date: '2026-08-03', title: '', content: 'third secret', mood: 3 } };
    await ctx.storage.kv.set('draft:d', { id: 'd', owner: 'a closed window', entry: draft });
    const { encrypt } = ctx.crypto;
    const failing = vi.spyOn(ctx.crypto, 'encrypt').mockImplementation((text, ...rest) => {
      if (text === 'first secret') return Promise.reject(new Error('stopped'));
      return encrypt(text, ...rest);
    });
    await encryptWith('geheim');
    await vi.waitFor(() => expect(document.querySelector('.nx-modal')).toBeNull());
    failing.mockRestore();
    expect(await entries.get('a')).toMatchObject({ content: 'first secret' });
    expect(await stored()).not.toMatch(/second secret|third secret/);

    await press('Lock Journal');
    await unlock('geheim');
    await vi.waitFor(() => expect(text()).toBe('third secret'));
    expect(await stored()).not.toMatch(/first secret|second secret|third secret/);
    await press('Save');
    await find('.nx-journal-markdown', 'third secret');
    (await find('.nx-journal-entry-item', 'first secret')).click();
    await find('.nx-journal-markdown', 'first secret');
    await find('.nx-journal-entry-item', 'second secret');
  });

  it('text that is not saved yet when the password is set is kept, encrypted, before the dialog closes', async () => {
    await find('textarea');
    await write('typed before');
    await vi.waitFor(async () => expect(await stored()).toContain('typed before'));
    await encryptWith('geheim');
    await vi.waitFor(() => expect(document.querySelector('.nx-modal')).toBeNull(), { interval: 5 });
    expect(await stored()).toContain('"secret"');
    expect(await stored()).not.toContain('typed before');
  });

  it('a text that another window saves during the encryption here is kept', async () => {
    await encryptWith('first pass');
    const old = entry('a', '2026-08-01', 'old text');
    await entries.put(old);
    await find('.nx-journal-markdown', 'old text');
    await press('Edit Entry');
    await write('mine');
    await settle(); // the draft is encrypted too
    const { encrypt } = ctx.crypto;
    vi.spyOn(ctx.crypto, 'encrypt').mockImplementationOnce(async (/** @type {any[]} */ ...args) => {
      await entries.put({ ...old, content: 'theirs', updatedAt: 2 });
      return encrypt(...args);
    });
    await press('Save');
    await vi.waitFor(() => expect(host.querySelector('textarea')).toBeNull());
    expect(await contents()).toEqual(['', 'theirs']); // mine is encrypted
  });

  it('the dialog for the password closes, and the text stays, when the open draft cannot be encrypted', async () => {
    await find('textarea');
    await write('typed before');
    const failing = vi.spyOn(ctx.crypto, 'encrypt').mockRejectedValueOnce(new Error('stopped'));
    await encryptWith('geheim');
    await vi.waitFor(() => expect(document.querySelector('.nx-modal')).toBeNull());
    expect(failing).toHaveBeenCalled();
    expect(text()).toBe('typed before');
    await press('Lock Journal');
    await find('.nx-journal-lock-screen');
    expect(await stored()).not.toContain('typed before');
  });

  it('an entry that cannot be decrypted says so and cannot be edited', async () => {
    const encryptedPayload = await ctx.crypto.encrypt('from a backup', 'another password');
    await entries.put(entry('a', '2026-08-01', '', { isEncrypted: true, encryptedPayload }));
    await find('.nx-journal-markdown', 'cannot be decrypted');
    expect([...host.querySelectorAll('button')].map((b) => b.textContent)).not.toContain('Edit Entry');
    await encryptWith('geheim');
    await find('.nx-journal-markdown', 'cannot be decrypted');
    expect((await entries.get('a')).encryptedPayload).toEqual(encryptedPayload);
  });

  it('the commands New Entry and Lock work in a new window and in the open one', async () => {
    // The bare host has no shell: the same command as in src/shell/commands.js.
    system.commands.register({
      id: 'shell.launchApp',
      title: 'Launch',
      run: ({ appId, args }) => system.lifecycle.launch(appId, args),
    });
    await entries.put(entry('a', '2026-08-01', 'old text'));
    await find('.nx-journal-markdown', 'old text');
    await ctx.commands.execute('journal.new');
    await find('textarea');
    expect(text()).toBe('');
    await system.lifecycle.close(id);
    await ctx.commands.execute('journal.new');
    await vi.waitFor(() => expect(text()).toBe(''));
    await encryptWith('geheim');
    await ctx.commands.execute('journal.lock');
    await find('.nx-journal-lock-screen');
    await ctx.commands.execute('journal.new');
    await unlock('geheim');
    await vi.waitFor(() => expect(text()).toBe(''));
  });
});
