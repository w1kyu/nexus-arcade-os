// @vitest-environment jsdom
// Two windows of one app show the same record. A click in one of them, before it has redrawn, must save
// only what the click changes: the other window has just saved something else.
import { locks } from 'node:worker_threads';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bootAllApps, stubBrowserGaps } from '../helpers/all-apps.js';

let system;
/** @type {any} */
let ctx;
/** @type {HTMLElement} */
let host;
const settle = (ms = 250) => new Promise((r) => setTimeout(r, ms));
/** @returns {Promise<any>} */
const find = (selector, text = '', root = /** @type {any} */ (host)) =>
  vi.waitFor(() => {
    const found = [...root.querySelectorAll(selector)].find((el) =>
      `${el.textContent} ${el.getAttribute('aria-label')} ${el.title}`.includes(text),
    );
    if (!found) throw new Error(`no ${selector} "${text}"`);
    return found;
  });
/** A second window of the app, next to the one that was launched. */
const secondWindow = async (app) => {
  const el = document.createElement('div');
  document.body.append(el);
  const { builtInApps } = await import('../../src/apps/index.js');
  const mod = await builtInApps.find((m) => m.id === app).load();
  await mod.mount(el, ctx, {});
  return el;
};

beforeEach(async () => {
  stubBrowserGaps();
  Object.defineProperty(navigator, 'locks', { value: locks, configurable: true }); // jsdom has none
  vi.spyOn(window, 'alert').mockImplementation(() => {});
  const onMount = (_m, result, args) => (([host, ctx] = args), result);
  ({ system } = await bootAllApps({ onMount }));
});
afterEach(async () => {
  await settle();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await system?.stop();
  document.body.innerHTML = '';
});

describe('a click saves only what it changes', () => {
  it('Exam Planner: two topics ticked in two windows', async () => {
    await system.lifecycle.launch('nexus.exams');
    const topics = ['a', 'b'].map((id) => ({ id, title: `Topic ${id}`, done: false }));
    const exam = { id: 'x', moduleName: 'Physics', date: '2030-01-01', time: '09:00', room: 'H1', type: 'written' };
    const exams = ctx.storage.collection('exams');
    await exams.put({ ...exam, topics });
    const other = await secondWindow('nexus.exams');
    const [a, b] = [await find('input', 'Topic a', other), await find('input', 'Topic b')];
    a.click();
    b.click();
    await settle();
    expect((await exams.get('x')).topics.map((x) => x.done)).toEqual([true, true]);
  });

  it('Bookmarks: read in one window, renamed in the other', async () => {
    await system.lifecycle.launch('nexus.bookmarks');
    const bookmarks = ctx.storage.collection('bookmarks');
    await bookmarks.put({ id: 'x', url: 'https://a.test/', title: 'Old', tags: [], isReadingList: true });
    const read = await find('button', 'Mark as Read', await find('.nx-bm-card', 'Old'));
    void bookmarks.update('x', { title: 'New' });
    read.click();
    await settle();
    expect(await bookmarks.get('x')).toMatchObject({ title: 'New', isRead: true });
  });

  it('Timetable: semester shown in one window, renamed in the other', async () => {
    await system.lifecycle.launch('nexus.timetable');
    const semesters = ctx.storage.collection('semesters');
    const [first] = await semesters.all();
    await semesters.put({ ...first, id: 's2', name: 'Summer', active: false });
    const select = await find('select[aria-label="Active"]', 'Summer');
    void semesters.update('s2', { name: 'Summer 2027' });
    select.value = 's2';
    select.dispatchEvent(new Event('change'));
    await settle();
    expect(await semesters.get('s2')).toMatchObject({ name: 'Summer 2027', active: true });
  });

  it('Habits: the reminder of an old habit is set while another window renames the habit', async () => {
    await system.lifecycle.launch('nexus.habits');
    const habits = ctx.storage.collection('habits');
    await habits.put({
      id: 'x',
      name: 'Old',
      freq: 'daily',
      targetType: 'check',
      targetValue: 1,
      reminderTime: '08:00',
    });
    const schedule = ctx.scheduler.schedule;
    vi.spyOn(ctx.scheduler, 'schedule').mockImplementation(async (/** @type {any} */ job) => {
      await habits.update('x', { name: 'New' });
      return schedule(job);
    });
    await secondWindow('nexus.habits');
    expect(await habits.get('x')).toMatchObject({ name: 'New', schedulerJobId: expect.any(String) });
  });

  it('Clipboard: the open snippet keeps the shortcut that another window gave it, or stays deleted', async () => {
    await system.lifecycle.launch('nexus.clipboard');
    const snippets = ctx.storage.collection('snippets');
    for (const { id } of await snippets.all()) await snippets.delete(id);
    await snippets.put({ id: 'x', title: 'Old', body: 'text', createdAt: 1 });
    (await find('button', 'Snippets (1)')).click();
    const edit = async () => {
      (await find('[title="Edit Snippet"]')).click();
      const title = await find('.nx-cb-modal-box input');
      title.value = 'New';
      title.dispatchEvent(new Event('input', { bubbles: true }));
    };
    await edit();
    await snippets.update('x', { shortcut: ';x' });
    (await find('.nx-cb-modal-footer button', 'Save')).click();
    await settle();
    expect(await snippets.get('x')).toMatchObject({ title: 'New', shortcut: ';x', body: 'text' });

    await edit();
    await snippets.delete('x');
    (await find('.nx-cb-modal-footer button', 'Save')).click();
    await settle();
    expect(await snippets.all()).toEqual([]);
    expect(host.querySelector('.nx-cb-modal-box')).toBeTruthy(); // the text is still there
  });
});
