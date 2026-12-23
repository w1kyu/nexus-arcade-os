// @vitest-environment jsdom
// What an app was launched for must also arrive when its window is already open.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { bootAllApps, stubBrowserGaps } from '../helpers/all-apps.js';

let system;
/** The element and context of each app's newest window. @type {Record<string, { host: HTMLElement, ctx: any }>} */
let apps;
beforeEach(async () => {
  stubBrowserGaps();
  apps = {};
  ({ system } = await bootAllApps({
    onMount: (m, result, [host, ctx]) => ((apps[m.id] = { host, ctx }), result),
  }));
  system.commands.register({
    id: 'shell.launchApp',
    title: 'Launch',
    run: ({ appId, args }) => system.lifecycle.launch(appId, args),
  });
  document.execCommand = () => false; // CodeMirror reads the selection with it, jsdom has none
}, 20000);
afterEach(async () => {
  await new Promise((r) => setTimeout(r, 200)); // apps reload 150 ms after a change
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await system?.stop();
  document.body.innerHTML = '';
});

const launch = (appId, args) => system.lifecycle.launch(appId, args);
const run = (command, args) => system.commands.execute(command, args);
/** Reopens an app as a browser reload does. */
async function reload(id) {
  const { appId, args } = system.lifecycle.get(id);
  const restoredState = structuredClone(system.lifecycle.appState(id));
  await system.lifecycle.close(id, { force: true });
  return launch(appId, { ...args, restoredState });
}

it('Calendar: "New event" and a reminder reach the open window, and a reload does not repeat them', async () => {
  const id = await launch('nexus.calendar');
  const { host, ctx } = apps['nexus.calendar'];
  const events = ctx.storage.collection('events');
  const before = await events.count();
  const title = () => /** @type {any} */ (host.querySelector('.nx-cal-inspector input'))?.value;

  await run('calendar.newEvent');
  await vi.waitFor(() => expect(title()).toBe('New Event'));
  expect(await events.count()).toBe(before + 1);

  const wanted = (await events.all()).find((e) => e.title === 'Study group at Library');
  await run('shell.launchApp', {
    appId: 'nexus.calendar',
    args: { focusDate: wanted.startDate, selectEventId: wanted.id },
  });
  await vi.waitFor(() => expect(title()).toBe('Study group at Library'));

  await system.lifecycle.close(id, { force: true });
  const fresh = await run('calendar.newEvent');
  const count = await apps['nexus.calendar'].ctx.storage.collection('events').count();
  await reload(fresh);
  expect(await apps['nexus.calendar'].ctx.storage.collection('events').count()).toBe(count);
});

it('Tasks: "New task" goes to the box for a new task, also from the statistics', async () => {
  await launch('nexus.tasks', { restoredState: { nav: 'stats' } });
  const { host } = apps['nexus.tasks'];
  await run('tasks.new');
  await vi.waitFor(() => expect(host.querySelector('.nx-tasks-quickadd input')).toBe(document.activeElement));
  expect(document.activeElement).not.toBe(document.body);
});

it('Focus: a task from Tasks is chosen in the open window and stays after a reload', async () => {
  await launch('nexus.tasks');
  const [one, two] = await apps['nexus.tasks'].ctx.storage.collection('tasks').all();
  const id = await launch('nexus.focus', { taskId: one.id, taskTitle: one.title });
  await launch('nexus.focus', { taskId: two.id, taskTitle: two.title });
  await vi.waitFor(() => expect(system.lifecycle.appState(id).selectedTaskId).toBe(two.id));
  expect(system.lifecycle.appState(await reload(id)).selectedTaskId).toBe(two.id);
});

it('Edit: "New file" opens one more tab and keeps the unsaved text', async () => {
  const id = await launch('nexus.editor', { intent: { action: 'share', type: 'text/plain', data: 'unsaved' } });
  await run('editor.new');
  await vi.waitFor(() => expect(system.lifecycle.appState(id).tabs).toHaveLength(2));
  const texts = [...apps['nexus.editor'].host.querySelectorAll('.nx-edit-pane *')]
    .map((el) => el.shadowRoot?.querySelector('.cm-content')?.textContent)
    .filter((text) => text !== undefined);
  expect(texts).toEqual(['unsaved', '']);
});

it('Notes: a path opens that note in the open window', async () => {
  const id = await launch('nexus.notes');
  const path = await run('notes.create', { title: 'Wanted', content: 'text' });
  await launch('nexus.notes', { path });
  await vi.waitFor(() => expect(system.lifecycle.appState(id).activePath).toBe(path));
});

it('Settings: a page opens in the open window', async () => {
  const id = await launch('nexus.settings');
  await launch('nexus.settings', { page: 'about' });
  await vi.waitFor(() => expect(system.lifecycle.appState(id).page).toBe('about'));
});

it('App Center: shows the app it was launched for, open or not', async () => {
  const id = await launch('nexus.appcenter', { app: 'nexus.notes' });
  expect(system.lifecycle.appState(id).app).toBe('nexus.notes');
  await launch('nexus.appcenter', { app: 'nexus.tasks' });
  expect(system.lifecycle.appState(id).app).toBe('nexus.tasks');
});
