// @vitest-environment jsdom
// Two windows of one app show the same record. A click in one of them, before it has redrawn, must save
// only what the click changes: the other window has just saved something else.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bootAllApps, stubBrowserGaps } from '../helpers/all-apps.js';
import { formatLocalDate } from '../../src/ui/dates.js';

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

describe('Tasks in two windows', () => {
  const project = { id: 'p', name: 'Thesis', columns: [], sections: [{ id: 's', name: 'Part one' }] };
  const task = { id: 't', title: 'Write', description: '', priority: 4, status: 'todo', completed: false, order: 1 };
  const lists = { tags: [], subtasks: [], noteLinks: [], attachments: [] };
  /** @type {any} */
  let tasks;
  /** @type {any} */
  let projects;
  /** Opens the project of the stored task. */
  const open = async (more = {}) => {
    await system.lifecycle.launch('nexus.tasks');
    [tasks, projects] = [ctx.storage.collection('tasks'), ctx.storage.collection('projects')];
    await projects.put(project);
    await tasks.put({ ...task, ...lists, projectId: 'p', sectionId: 's', ...more });
    (await find('.nx-tasks-nav-item', 'Thesis')).click();
    await find('main *', 'Write');
    vi.spyOn(ctx.dialog, 'confirm').mockResolvedValue(true);
  };

  it('shows a change that started before, but was stored after the one of this window', async () => {
    await open({ updatedAt: Date.now() + 60_000 }); // both know a later time than the next change gets
    const other = await secondWindow('nexus.tasks');
    (await find('.nx-tasks-nav-item', 'Thesis', other)).click();
    (await find('.nx-tasks-row', 'Write', host)).click();
    const title = host.querySelector('.nx-tasks-detail input:not([type=checkbox])');
    title.value = 'New title';
    title.dispatchEvent(new Event('change', { bubbles: true }));
    await find('.nx-tasks-row', 'New title', other);
  });

  it('two subtasks ticked, and one added elsewhere', async () => {
    const subtasks = ['a', 'b'].map((id) => ({ id, title: `Step ${id}`, done: false }));
    await open({ subtasks });
    const other = await secondWindow('nexus.tasks');
    (await find('.nx-tasks-nav-item', 'Thesis', other)).click();
    const box = async (title, root) => {
      if (!root.querySelector('.nx-tasks-subitem')) (await find('.nx-tasks-row', 'Write', root)).click();
      return (await find('.nx-tasks-subitem', title, root)).querySelector('input');
    };
    const [a, b] = [await box('Step a', other), await box('Step b', host)];
    a.click();
    b.click();
    await settle(400);
    expect((await tasks.get('t')).subtasks.map((s) => s.done)).toEqual([true, true]);

    const again = await box('Step b', host);
    void tasks.update('t', ({ subtasks }) => ({ subtasks: [...subtasks, { id: 'c', title: 'Step c', done: false }] }));
    again.click();
    await settle(400);
    expect((await tasks.get('t')).subtasks.map((s) => [s.id, s.done])).toEqual([
      ['a', true],
      ['b', false],
      ['c', false],
    ]);
  });

  it('a deleted project gives its tasks to the Inbox as they are stored now', async () => {
    await open();
    const remove = await find('button', 'Delete project');
    void tasks.update('t', { title: 'Renamed' });
    void tasks.put({ ...task, ...lists, id: 'new', title: 'Added', projectId: 'p', sectionId: 's' });
    remove.click();
    await settle();
    expect(await projects.get('p')).toBeUndefined();
    const moved = { projectId: 'inbox', sectionId: '' };
    expect(await tasks.get('t')).toMatchObject({ title: 'Renamed', ...moved });
    expect(await tasks.get('new')).toMatchObject(moved);
  });

  it('a deleted section leaves the changes of its tasks and the new sections alone', async () => {
    await open();
    const remove = await find('button', 'Delete section');
    void tasks.update('t', { title: 'Renamed' });
    void projects.update('p', ({ sections }) => ({ sections: [...sections, { id: 's2', name: 'Part two' }] }));
    remove.click();
    await settle();
    expect(await tasks.get('t')).toMatchObject({ title: 'Renamed', sectionId: '' });
    expect((await projects.get('p')).sections.map((s) => s.id)).toEqual(['s2']);
  });

  it('a new section goes to those that another window added', async () => {
    await open();
    const add = await find('button', 'Add section');
    vi.spyOn(ctx.dialog, 'prompt').mockResolvedValue('Mine');
    void projects.update('p', ({ sections }) => ({ sections: [...sections, { id: 's2', name: 'Part two' }] }));
    add.click();
    await settle();
    expect((await projects.get('p')).sections.map((s) => s.name)).toEqual(['Part one', 'Part two', 'Mine']);
    await find('main *', 'Mine');
  });

  it('the widget completes a task that another window has just renamed', async () => {
    await open({ dueDate: formatLocalDate() });
    const { mount } = await import('../../src/apps/tasks/widget.js');
    const widget = document.createElement('div');
    document.body.append(widget);
    mount(widget, ctx);
    const box = await find('input', 'Write', widget);
    void tasks.update('t', { title: 'Renamed' });
    box.click();
    await settle();
    expect(await tasks.get('t')).toMatchObject({ title: 'Renamed', completed: true });
  });
});

describe('Calendar in two windows', () => {
  const day = '2030-05-06'; // a Monday
  const event = {
    ...{ id: 'e', calendarId: 'work', title: 'Shift', allDay: false, startDate: day, endDate: day },
    ...{ startTime: '09:00', endTime: '10:00', location: '', description: '', reminders: [], color: 'cyan' },
    ...{ recurrence: null, exdates: [], overrides: {}, createdAt: 1, updatedAt: 2 },
  };
  const daily = { recurrence: { freq: 'daily', interval: 1, until: '2030-05-10' } };
  /** @type {any} */
  let events;
  /** @type {any} */
  let calendars;
  const open = async (more = {}) => {
    await system.lifecycle.launch('nexus.calendar', { focusDate: day });
    [events, calendars] = [ctx.storage.collection('events'), ctx.storage.collection('calendars')];
    await calendars.put({ id: 'work', name: 'Work', color: 'rose', visible: true });
    await events.put({ ...event, ...more });
    vi.spyOn(ctx.dialog, 'confirm').mockResolvedValue(true);
    await find('.nx-cal-source-row', 'Work');
    return find('.nx-cal-timed-event', 'Shift');
  };
  const location = { location: 'Room 5' };

  it('a calendar is hidden in one window and renamed in the other', async () => {
    await open();
    const box = (await find('.nx-cal-source-row', 'Work')).querySelector('input');
    void calendars.update('work', { name: 'Job' });
    box.click();
    await settle();
    expect(await calendars.get('work')).toMatchObject({ name: 'Job', visible: false });
  });

  it('a drag and a resize save only the times', async () => {
    const drag = (/** @type {any} */ el) => {
      el.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientY: 0 }));
      window.dispatchEvent(new MouseEvent('pointermove', { clientY: 48 }));
    };
    drag(await open());
    void events.update('e', location);
    window.dispatchEvent(new MouseEvent('pointerup'));
    await settle();
    expect(await events.get('e')).toMatchObject({ ...location, startTime: '10:00', endTime: '11:00' });

    drag((await find('.nx-cal-timed-event', '10:00')).querySelector('.nx-cal-resize-handle'));
    void events.update('e', { title: 'Late shift' });
    window.dispatchEvent(new MouseEvent('pointerup'));
    await settle();
    expect(await events.get('e')).toMatchObject({ ...location, title: 'Late shift', endTime: '12:00' });
  });

  it('a drag does not bring back a deleted event', async () => {
    const card = await open();
    const alert = vi.spyOn(ctx.dialog, 'alert').mockResolvedValue(undefined);
    card.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientY: 0 }));
    window.dispatchEvent(new MouseEvent('pointermove', { clientY: 48 }));
    void events.delete('e');
    window.dispatchEvent(new MouseEvent('pointerup'));
    await settle();
    expect(await events.get('e')).toBeUndefined();
    expect(alert).toHaveBeenCalledOnce();
    expect(host.querySelector('.nx-cal-body')?.textContent).not.toContain('Shift');
  });

  /** Opens the form and types a new title. */
  const edit = async (/** @type {any} */ card, scope = '') => {
    card.click();
    const title = await find('.nx-cal-inspector input[aria-label]');
    title.value = 'Mine';
    if (scope) (await find('.nx-cal-inspector select', 'All')).value = scope;
    return find('.nx-cal-inspector button', 'Save');
  };

  it('the form saves only what was typed', async () => {
    const save = await edit(await open());
    void events.update('e', location);
    save.click();
    await settle();
    expect(await events.get('e')).toMatchObject({ ...location, title: 'Mine' });
  });

  it('the form of a deleted event stays open and saves nothing', async () => {
    const save = await edit(await open(daily), 'following');
    vi.spyOn(ctx.dialog, 'alert').mockResolvedValue(undefined);
    void events.delete('e');
    save.click();
    await settle();
    expect((await events.all()).filter((e) => /Shift|Mine/.test(e.title))).toEqual([]);
    expect(host.querySelector('.nx-cal-inspector input[aria-label]')).toMatchObject({ value: 'Mine' });
  });

  it('a series cut in two keeps the changes of the other window in both parts', async () => {
    await open(daily);
    const save = await edit((await vi.waitFor(() => host.querySelectorAll('.nx-cal-timed-event')))[2], 'following');
    void events.update('e', { ...location, exdates: ['2030-05-07', '2030-05-10'] });
    save.click();
    await settle();
    const parts = (await events.all()).filter((e) => /Shift|Mine/.test(e.title));
    expect(parts.sort((a, b) => a.startDate.localeCompare(b.startDate))).toMatchObject([
      { ...location, title: 'Shift', startDate: day, recurrence: { until: '2030-05-07' }, exdates: ['2030-05-07'] },
      { ...location, title: 'Mine', startDate: '2030-05-08', exdates: ['2030-05-10'] },
    ]);
  });

  it('one deleted occurrence leaves the rest of the series as it is stored', async () => {
    const card = await open(daily);
    card.click();
    (await find('.nx-cal-inspector select', 'All')).value = 'this';
    const remove = await find('.nx-cal-inspector button', 'Delete');
    void events.update('e', { ...location, exdates: ['2030-05-07'] });
    remove.click();
    await settle();
    expect(await events.get('e')).toMatchObject({ ...location, exdates: ['2030-05-07', day] });
  });

  it('a deleted calendar gives its events to the first one as they are stored now', async () => {
    await open({ ...daily, overrides: { '2030-05-07': { calendarId: 'work', title: 'Own' } } });
    const remove = (await find('.nx-cal-source-row', 'Work')).querySelector('[aria-label*="Delete"]');
    void events.update('e', location);
    void events.put({ ...event, id: 'new', title: 'Added' });
    remove.click();
    await settle();
    expect(await calendars.get('work')).toBeUndefined();
    expect(await events.get('e')).toMatchObject({
      ...location,
      calendarId: 'personal',
      overrides: { '2030-05-07': { calendarId: 'personal', title: 'Own' } },
    });
    expect(await events.get('new')).toMatchObject({ calendarId: 'personal' });
  });
});

describe('Clock in two windows', () => {
  const alarms = async () => (await ctx.scheduler.list()).filter((/** @type {any} */ job) => job.kind === 'alarm');

  it('a timer that is started twice rings once, and a deleted one stays deleted', async () => {
    await system.lifecycle.launch('nexus.clock', { tab: 'timers' });
    vi.spyOn(ctx.dialog, 'alert').mockResolvedValue(undefined);
    const timers = ctx.storage.collection('timers');
    for (const { id } of await timers.all()) await timers.delete(id);
    await timers.put({ id: 'x', name: 'Tea', totalSec: 600, remSec: 600 });
    const other = document.createElement('div');
    document.body.append(other);
    await (await import('../../src/apps/clock/index.js')).mount(other, ctx, { tab: 'timers' });
    const starts = [await find('button', 'Start', other), await find('button', 'Start')];
    for (const start of starts) start.click();
    await settle();
    expect(await alarms()).toMatchObject([{ id: (await timers.get('x')).jobId }]);

    const reset = await find('button', 'Reset');
    void timers.delete('x');
    reset.click();
    await settle();
    expect(await timers.all()).toEqual([]);
  });
});

describe('Vault in two windows', () => {
  it('the master password that was set first counts', async () => {
    await system.lifecycle.launch('nexus.vault');
    const config = ctx.storage.collection('config');
    const fill = async (/** @type {any} */ root, /** @type {string} */ password) => {
      await find('button', 'Save', root);
      for (const input of root.querySelectorAll('input')) {
        input.value = password;
        input.dispatchEvent(new Event('input'));
      }
      return find('button', 'Save', root);
    };
    const other = await secondWindow('nexus.vault');
    const late = await fill(host, 'second');
    (await fill(other, 'first')).click();
    await vi.waitFor(async () => expect(await config.get('master')).toBeTruthy(), 5000);
    const { passwordHash } = await config.get('master');
    late.click();
    await find('button', 'Unlock');
    expect((await config.get('master')).passwordHash).toEqual(passwordHash);
  });

  it('two first passwords saved at the same moment: one window opens, the other asks', async () => {
    await system.lifecycle.launch('nexus.vault');
    const hash = await ctx.crypto.hashSecret('a password');
    vi.spyOn(ctx.crypto, 'hashSecret').mockResolvedValue(hash); // both are ready at the same time
    const windows = [host, await secondWindow('nexus.vault')];
    const saves = [];
    for (const [i, root] of windows.entries()) {
      const save = await find('button', 'Save', root);
      for (const input of root.querySelectorAll('input')) {
        input.value = `password ${i}`;
        input.dispatchEvent(new Event('input'));
      }
      saves.push(save);
    }
    for (const save of saves) save.click();
    await settle();
    expect(windows.filter((root) => root.querySelector('.nx-vault-lock-screen'))).toHaveLength(1);
  });

  it('shows what the other window saves, keeps its own typed text, and two saves at once keep both fields', async () => {
    const set = (/** @type {any} */ input, /** @type {string} */ value) => {
      input.value = value;
      input.dispatchEvent(new Event('input'));
    };
    await system.lifecycle.launch('nexus.vault');
    await find('button', 'Save');
    for (const input of host.querySelectorAll('input')) set(input, 'a password');
    (await find('button', 'Save')).click();
    await vi.waitFor(() => expect(host.querySelector('.nx-vault-lock-screen')).toBeNull(), 5000);
    const other = await secondWindow('nexus.vault');
    await find('button', 'Unlock', other);
    set(other.querySelector('input'), 'a password');
    (await find('button', 'Unlock', other)).click();
    await vi.waitFor(() => expect(other.querySelector('.nx-vault-lock-screen')).toBeNull(), 5000);

    const field = (/** @type {any} */ root, /** @type {string} */ hint) =>
      vi.waitFor(() => root.querySelector(`[placeholder*="${hint}"]`) ?? Promise.reject(new Error(`no ${hint}`)));
    set(await field(other, 'GitHub'), 'typed here');
    set(await field(host, 'GitHub'), 'Shared');
    (await find('button', 'Save')).click();
    await find('.nx-vault-item', 'Shared', other);
    expect((await field(other, 'GitHub')).value).toBe('typed here');

    for (const root of [host, other]) {
      (await find('.nx-vault-item', 'Shared', root)).click();
      (await find('button', 'Edit Entry', root)).click();
    }
    set(await field(host, 'username'), 'ada');
    set(await field(other, 'https'), 'https://new.example');
    const saves = [await find('button', 'Save'), await find('button', 'Save', other)];
    for (const save of saves) save.click();
    const credentials = ctx.storage.collection('credentials');
    await vi.waitFor(async () => {
      const [entry] = await credentials.all();
      expect(entry).toMatchObject({ username: 'ada', url: 'https://new.example' });
    }, 5000);

    await credentials.delete((await credentials.all())[0].id);
    await vi.waitFor(() => expect(other.querySelector('.nx-vault-item')).toBeNull());
  });
});

describe('AI Chat in two windows', () => {
  it('a slider keeps the system prompt that the other window has just saved', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('no server')); // the list of models
    const [profile] = await system.ai.listProfiles();
    await system.ai.saveProfile({ ...profile, enabled: true });
    await system.lifecycle.launch('nexus.chat');
    const conversations = ctx.storage.collection('conversations');
    (await find('button', 'Parameters')).click();
    const slider = await find('.nx-chat-drawer input');
    const [{ id }] = await conversations.all();
    void conversations.update(id, ({ parameters }) => ({ parameters: { ...parameters, systemPrompt: 'Be short' } }));
    slider.value = '1.5';
    slider.dispatchEvent(new Event('input'));
    await settle();
    expect((await conversations.get(id)).parameters).toMatchObject({ temperature: 1.5, systemPrompt: 'Be short' });
  });
});

describe('Journal in two windows', () => {
  const text = { date: '2030-01-01', title: 'Left', content: 'left behind', mood: 3 };

  it('only one window opens the text that a closed tab left behind', async () => {
    await system.lifecycle.launch('nexus.journal');
    await ctx.storage.kv.set('draft:d', { id: 'd', owner: 'a closed window', entry: { id: 'e', base: null, text } });
    const windows = await Promise.all([secondWindow('nexus.journal'), secondWindow('nexus.journal')]);
    expect(windows.filter((w) => w.querySelector('textarea')?.value === text.content)).toHaveLength(1);
  });

  it('a save keeps a tag that comes between its last look and its write', async () => {
    await system.lifecycle.launch('nexus.journal');
    const entries = ctx.storage.collection('entries');
    await entries.put({ id: 'e', ...text, tags: [], photos: [], createdAt: 1, updatedAt: 1 });
    // This window reads the entry twice for a save: after the second time another tab writes.
    let reads = 0;
    let added = 0;
    const { collection } = ctx.storage;
    const get = async (/** @type {string} */ id) => {
      const entry = await entries.get(id);
      if (++reads === 2) await entries.update('e', { tags: [`tag ${++added}`] });
      return entry;
    };
    const mine = {
      ...ctx.storage,
      collection: (name) => (name === 'entries' ? { ...entries, get } : collection(name)),
    };
    const el = document.createElement('div');
    document.body.append(el);
    const mod = await import('../../src/apps/journal/index.js');
    await mod.mount(el, new Proxy(ctx, { get: (o, key) => (key === 'storage' ? mine : o[key]) }), {});
    (await find('button', 'Edit', el)).click();
    const area = await find('textarea', '', el);
    area.value = 'typed';
    area.dispatchEvent(new Event('input', { bubbles: true }));
    reads = 0;
    (await find('button', 'Save', el)).click();
    await settle();
    expect(added).toBe(1);
    expect(await entries.get('e')).toMatchObject({ content: 'typed', tags: ['tag 1'] });
  });
});
