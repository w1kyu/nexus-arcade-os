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
}, 20000);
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
});
