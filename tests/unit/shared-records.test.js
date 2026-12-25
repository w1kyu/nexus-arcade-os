// @vitest-environment jsdom
// Another browser tab or a terminal command may change the records an open window shows. The next
// save in that window must not write its old copy back.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bootAllApps, stubBrowserGaps } from '../helpers/all-apps.js';

let system;
/** @type {any} */
let ctx;
/** @type {HTMLElement} */
let host;
beforeEach(async () => {
  stubBrowserGaps();
  const onMount = (_m, result, args) => (([host, ctx] = args), result);
  ({ system } = await bootAllApps({ onMount }));
});
afterEach(async () => {
  await new Promise((r) => setTimeout(r, 200));
  vi.unstubAllGlobals();
  await system?.stop();
  document.body.innerHTML = '';
});

/** The innermost element with this text. */
const last = (text) =>
  /** @type {HTMLElement} */ ([...host.querySelectorAll('main *')].filter((e) => e.textContent?.includes(text)).at(-1));
const field = (value) =>
  /** @type {HTMLInputElement} */ (
    [...host.querySelectorAll('aside input')].find((i) => /** @type {any} */ (i).value === value)
  );

describe('records changed elsewhere', () => {
  it('Tasks keeps the change when the open task is edited', async () => {
    await system.lifecycle.launch('nexus.tasks');
    const tasks = ctx.storage.collection('tasks');
    const task = await vi.waitFor(async () => {
      const found = (await tasks.all()).find((x) => last(x.title));
      if (!found) throw new Error('no task shown');
      return found;
    });
    last(task.title).click();
    await vi.waitFor(() => expect(field(task.title)).toBeTruthy());
    await tasks.put({ ...task, description: 'from the other tab', updatedAt: Date.now() });
    await new Promise((r) => setTimeout(r, 300));
    const title = field(task.title);
    title.value = 'New title';
    title.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.waitFor(async () => expect((await tasks.get(task.id)).title).toBe('New title'));
    expect((await tasks.get(task.id)).description).toBe('from the other tab');
  });

  it('Calendar keeps the change when the open event is saved', async () => {
    const day = '2026-05-05';
    const event = { id: 'e1', calendarId: 'personal', title: 'Exam', allDay: false, startDate: day, endDate: day };
    Object.assign(event, { startTime: '09:00', endTime: '10:00', recurrence: null, exdates: [], overrides: {} });
    await system.lifecycle.launch('nexus.calendar', { focusDate: day });
    const events = ctx.storage.collection('events');
    await events.put({ ...event, location: '', reminders: [] });
    await vi.waitFor(() => expect(host.textContent).toContain('Exam'));
    last('Exam').click();
    await vi.waitFor(() => expect(host.querySelector('.nx-cal-inspector')).toBeTruthy());
    await events.put({ ...event, location: 'Room 5', reminders: [] });
    await new Promise((r) => setTimeout(r, 300));
    /** @type {HTMLElement} */ ([...host.querySelectorAll('button')].find((b) => b.textContent === 'Save')).click();
    await new Promise((r) => setTimeout(r, 100));
    expect((await events.get('e1')).location).toBe('Room 5');
  });

  it('Arcade Hub keeps the favorites that another window added', async () => {
    await system.lifecycle.launch('nexus.arcade');
    const star = await vi.waitFor(() => {
      const el = host.querySelector('.nx-card-favorite');
      if (!el) throw new Error('no games shown');
      return /** @type {HTMLElement} */ (el);
    });
    await ctx.storage.kv.set('arcade_favorites', ['nexus.pong']);
    star.click();
    await vi.waitFor(async () =>
      expect(await ctx.storage.kv.get('arcade_favorites')).toEqual(['nexus.pong', 'nexus.snake']),
    );
    const card = [...host.querySelectorAll('.nx-game-card')].find((c) => c.textContent?.includes('Pong'));
    const pong = card?.querySelector('.nx-card-favorite');
    await vi.waitFor(() => expect([pong?.textContent, pong?.classList.contains('favorited')]).toEqual(['★', true]));
    expect(star.isConnected).toBe(true); // the button in use keeps the focus
    star.click();
    await vi.waitFor(async () => expect(await ctx.storage.kv.get('arcade_favorites')).toEqual(['nexus.pong']));
  });

  it('the search keeps what another tab learned about the picked results', async () => {
    const store = system.kv('system:search');
    await store.set('usage', { 'app:other': { count: 3, last: 1 } });
    system.bus.emit('storage:kv-changed', { scope: 'system:search', key: 'usage', remote: true });
    await new Promise((r) => setTimeout(r, 100));
    await system.search.recordUse('app:here');
    await vi.waitFor(async () => expect(await store.get('usage')).toHaveProperty('app:here'));
    expect(await store.get('usage')).toHaveProperty('app:other');
  });

  it('the search keeps a pick that another tab saves right after one here', async () => {
    const store = system.kv('system:search');
    await system.search.recordUse('app:here');
    const other = { 'app:other': { count: 1, last: 1 } };
    await store.update('usage', (/** @type {any} */ stored) => ({ ...stored, ...other }));
    system.bus.emit('storage:kv-changed', { scope: 'system:search', key: 'usage', remote: true });
    await new Promise((r) => setTimeout(r, 100));
    await system.search.recordUse('app:here');
    expect(await store.get('usage')).toMatchObject({ ...other, 'app:here': { count: 2 } });
  });

  it('CS Lab keeps the topics that another window ticked', async () => {
    // The list of an older version, which all profiles shared, moves into this profile.
    localStorage.setItem('nexus_cslab_syllabus', '["old"]');
    await system.lifecycle.launch('nexus.cslab');
    expect(localStorage.getItem('nexus_cslab_syllabus')).toBeNull();
    const store = system.kv('nexus.cslab');
    expect(await store.get('syllabus')).toEqual(['old']);
    const box = /** @type {HTMLInputElement} */ (host.querySelector('.nx-checklist-item input'));
    await store.set('syllabus', ['from-the-other-window']);
    box.click();
    await vi.waitFor(async () => expect(await store.get('syllabus')).toHaveLength(2));
    box.click();
    await vi.waitFor(async () => expect(await store.get('syllabus')).toEqual(['from-the-other-window']));
  });

  it('CS Lab shows the shared list of an older version and keeps it when it cannot be moved', async () => {
    localStorage.setItem('nexus_cslab_syllabus', '["arch_cpu"]');
    const store = system.kv('nexus.cslab');
    await system.lifecycle.launch('nexus.cslab'); // to get the storage of the app
    await store.delete('syllabus');
    localStorage.setItem('nexus_cslab_syllabus', '["arch_cpu"]');
    await system.lifecycle.close(system.lifecycle.list()[0].id);
    const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    await system.lifecycle.launch('nexus.cslab');
    put.mockRestore();
    const boxes = () => /** @type {HTMLInputElement[]} */ ([...host.querySelectorAll('.nx-checklist-item input')]);
    expect(boxes().filter((box) => box.checked)).toHaveLength(1);
    boxes()[0].click();
    await vi.waitFor(async () => expect(await store.get('syllabus')).toHaveLength(2));
    expect(await store.get('syllabus')).toContain('arch_cpu');
    expect(localStorage.getItem('nexus_cslab_syllabus')).toBeNull(); // no other profile gets it too
  });

  it('Settings says why a PIN could not be saved, also when the disk is full', async () => {
    await system.lifecycle.launch('nexus.settings', { page: 'profiles' });
    const press = (/** @type {string} */ label) =>
      vi.waitFor(() => {
        const button = [...document.querySelectorAll('button')].find((b) => b.textContent === label);
        if (!button) throw new Error(`no button ${label}`);
        button.click();
      });
    await press('Set a PIN or password');
    const secrets = document.querySelectorAll('.nx-modal input[type=password]');
    for (const input of secrets) /** @type {HTMLInputElement} */ (input).value = '1234';
    vi.spyOn(ctx.system.profiles, 'setLock').mockRejectedValue(new DOMException('No space', 'QuotaExceededError'));
    await press('Save');
    await vi.waitFor(() => expect(document.querySelector('.nx-modal [role=alert]')?.textContent).toBe('No space'));
  });

  it('Flashcards counts the cards studied in another window for the daily limit', async () => {
    await system.lifecycle.launch('nexus.flashcards');
    const press = (label) =>
      vi.waitFor(() => {
        const el = [...host.querySelectorAll('button')].find((b) => b.textContent?.trim().startsWith(label));
        if (!el) throw new Error(`no button ${label}`);
        el.click();
      });
    const { formatLocalDate } = await import('../../src/ui/dates.js');
    await press('Start Review');
    await ctx.storage.kv.set('studied', { date: formatLocalDate(), new: 7, review: 2 });
    await press('Flip');
    await press('Good');
    await vi.waitFor(async () => expect(await ctx.storage.kv.get('studied')).toMatchObject({ new: 8, review: 2 }));
  });

  it('Exam Planner keeps the topics that another window ticked', async () => {
    await system.lifecycle.launch('nexus.exams');
    const exams = ctx.storage.collection('exams');
    const topics = ['a', 'b'].map((id) => ({ id, title: `Topic ${id}`, done: false }));
    const exam = { id: 'x', moduleName: 'Physics', date: '2030-01-01', time: '09:00', room: 'H1', type: 'written' };
    await exams.put({ ...exam, topics });
    const box = (id) => /** @type {HTMLInputElement} */ (host.querySelector(`[aria-label="Topic ${id}"]`));
    await vi.waitFor(() => expect(box('b')).toBeTruthy());
    await exams.put({ ...exam, room: 'H2', topics: [{ ...topics[0], done: true }, topics[1]] });
    await vi.waitFor(() => expect(host.textContent).toContain('H2'));
    box('b').click();
    await vi.waitFor(async () => {
      const saved = await exams.get('x');
      expect([saved.room, ...saved.topics.map((x) => x.done)]).toEqual(['H2', true, true]);
    });
  });

  it('Timetable keeps the semester that another window renamed', async () => {
    await system.lifecycle.launch('nexus.timetable');
    const semesters = ctx.storage.collection('semesters');
    const [first] = await semesters.all();
    const second = { ...first, id: 's2', name: 'Summer', active: false };
    await semesters.put(second);
    await semesters.put({ ...second, name: 'Summer 2027', endDate: '2027-09-30' });
    const select = await vi.waitFor(() => {
      const el = /** @type {HTMLSelectElement} */ (host.querySelector('select[aria-label="Active"]'));
      expect(el.textContent).toContain('Summer 2027');
      return el;
    });
    select.value = 's2';
    select.dispatchEvent(new Event('change'));
    await vi.waitFor(async () =>
      expect(await semesters.get('s2')).toMatchObject({ name: 'Summer 2027', endDate: '2027-09-30', active: true }),
    );
    expect((await semesters.get(first.id)).active).toBe(false);
  });

  it('Grade Tracker shows the module that another window changed', async () => {
    await system.lifecycle.launch('nexus.grades');
    const modules = ctx.storage.collection('modules');
    const [module] = await modules.all();
    await modules.put({ ...module, name: 'Physics' });
    await vi.waitFor(() => expect(host.textContent).toContain('Physics'));
  });

  it('Snippets shows the open snippet as another window saved it, but keeps unsaved text', async () => {
    await system.lifecycle.launch('nexus.snippets');
    const snippets = ctx.storage.collection('snippets');
    const code = /** @type {HTMLTextAreaElement} */ (host.querySelector('.nx-snippets-code'));
    const open = (await snippets.all()).find((s) => s.code === code.value);
    await snippets.put({ ...open, code: 'from the other window' });
    await vi.waitFor(() => expect(code.value).toBe('from the other window'));
    code.value = 'my text';
    await snippets.put({ ...open, code: 'once more' });
    await new Promise((r) => setTimeout(r, 100));
    expect(code.value).toBe('my text');
  });

  it.each([
    ['nexus.tasks', 'tasks', { id: 't9', title: 'New', tags: [], subtasks: [], projectId: 'inbox', priority: 4 }],
    ['nexus.calendar', 'events', { id: 'e9', calendarId: 'personal', title: 'New', startDate: '2026-05-05' }],
  ])('%s leaves the text and the focus in the quick-add box', async (app, name, record) => {
    await system.lifecycle.launch(app, { focusDate: '2026-05-05' });
    const quick = /** @type {HTMLInputElement} */ (
      await vi.waitFor(() => {
        const el = host.querySelector('.nx-tasks-quickadd input, .nx-cal-quick-input');
        if (!el) throw new Error('no quick-add box');
        return el;
      })
    );
    quick.focus();
    quick.value = 'half a sen';
    await ctx.storage.collection(name).put({ endDate: '2026-05-05', exdates: [], overrides: {}, ...record });
    await vi.waitFor(() => expect(host.querySelector('main')?.textContent).toContain('New'));
    expect(quick.isConnected).toBe(true);
    expect(document.activeElement).toBe(quick);
  });

  it('Clipboard shows a pin and a snippet that a second window made', async () => {
    document.execCommand = () => true; // jsdom has no clipboard
    await system.clipboard.writeText('a clip');
    await system.lifecycle.launch('nexus.clipboard');
    const first = host;
    await system.lifecycle.launch('nexus.clipboard');
    expect(host).not.toBe(first);
    /** @type {HTMLElement} */ (host.querySelector('[title="Pin"]')).click();
    await vi.waitFor(() => expect(host.querySelector('.nx-cb-card.is-pinned')).toBeTruthy());
    await vi.waitFor(() => expect(first.querySelector('.nx-cb-card.is-pinned')).toBeTruthy());

    const snippets = (/** @type {HTMLElement} */ window) => window.textContent?.match(/Snippets \((\d+)\)/)?.[1];
    const before = Number(snippets(first));
    await ctx.storage.collection('snippets').put({ id: 's1', title: 'New', body: 'x', createdAt: 1 });
    await vi.waitFor(() => expect(Number(snippets(first))).toBe(before + 1));
  });
});
