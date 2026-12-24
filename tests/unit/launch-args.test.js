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
});
afterEach(async () => {
  await new Promise((r) => setTimeout(r, 200)); // apps reload 150 ms after a change
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await system?.stop();
  document.body.innerHTML = '';
});

const launch = (appId, args) => system.lifecycle.launch(appId, args);
const run = (command, args) => system.commands.execute(command, args);
/** Reopens an app as a browser reload does: null says that the app gave no state. */
async function reload(id) {
  const { appId, args } = system.lifecycle.get(id);
  const restoredState = structuredClone(system.lifecycle.appState(id) ?? null);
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
  await vi.waitFor(() => expect(title()).toBe('New event'));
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

it('Tasks: a click on a reminder opens its task, open or not', async () => {
  const { putTask } = await import('../../src/apps/tasks/store.js');
  let id = await launch('nexus.tasks');
  const { ctx } = apps['nexus.tasks'];
  const [one, two] = await ctx.storage.collection('tasks').all();
  const due = new Date(Date.now() + 2 * 86_400_000).toLocaleDateString('sv');
  for (const task of [one, two])
    await putTask(ctx, { ...task, completed: false, dueDate: due, reminderMinutesBefore: 5 });
  const click = async (task) => {
    const { command, args } = (await system.scheduler.list('nexus.tasks')).find((job) => job.title === task.title);
    await system.openNotification({ app: 'nexus.tasks', command, args });
  };
  await click(one);
  await vi.waitFor(() => expect(system.lifecycle.appState(id).selectedId).toBe(one.id));
  await system.lifecycle.close(id, { force: true });
  await click(two);
  ({ id } = system.lifecycle.list().find((w) => w.appId === 'nexus.tasks'));
  expect(system.lifecycle.appState(id).selectedId).toBe(two.id);
});

it('Calendar: the search finds an event and opens it, open or not', async () => {
  const id = await launch('nexus.calendar');
  const events = await apps['nexus.calendar'].ctx.storage.collection('events').all();
  const wanted = events.find((e) => e.title === 'Study group at Library');
  const title = () => /** @type {any} */ (apps['nexus.calendar'].host.querySelector('.nx-cal-inspector input'))?.value;
  const choose = async () => {
    const found = (await system.search.query('study group')).find((r) => r.title === wanted.title);
    expect(found?.app).toBe('nexus.calendar');
    await found.run();
    await vi.waitFor(() => expect(title()).toBe(wanted.title));
  };
  await choose();
  expect(system.lifecycle.appState(id).cursorDate).toBe(wanted.startDate);
  await system.lifecycle.close(id, { force: true });
  await choose();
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

it('Music: `music scan` adds the files of the Music folder in an open window', async () => {
  await launch('nexus.music');
  await launch('nexus.terminal');
  const { host, ctx } = apps['nexus.music'];
  await ctx.fs.writeFile(`${ctx.fs.home}/Music/Tune.mp3`, 'x', { createParents: true });
  const io = { args: ['scan'], out() {}, err() {} };
  expect(await apps['nexus.terminal'].ctx.system.apps.runTerminal('nexus.music', 'music', io)).toBe(0);
  await vi.waitFor(() => expect(host.textContent).toContain('Tune'));
});

it('Music: the commands control the player, and open Music when nothing can be played', async () => {
  const { getSharedAudioEngine } = await import('../../src/apps/music/player.js');
  const engine = getSharedAudioEngine();
  await run('music.toggle');
  expect(apps['nexus.music']).toBeTruthy();
  engine.queue = [/** @type {any} */ ({ id: 'a' })];
  for (const [command, action] of /** @type {const} */ ([
    ['music.toggle', 'togglePlay'],
    ['music.next', 'next'],
    ['music.prev', 'previous'],
  ])) {
    const spy = vi.spyOn(engine, action).mockImplementation(async () => {});
    await run(command);
    expect(spy, command).toHaveBeenCalledOnce();
  }
  engine.queue = [];
});

it('Music: the widget shows the player and opens Music', async () => {
  const { mount } = await import('../../src/apps/music/widget.js');
  const box = document.body.appendChild(document.createElement('div'));
  const execute = vi.fn();
  const widget = mount(box, /** @type {any} */ ({ i18n: { t: (key) => key }, commands: { execute } }));
  /** @type {HTMLElement} */ (box.querySelector('.nx-music-widget-meta')).click();
  expect(execute).toHaveBeenCalledWith('shell.launchApp', { appId: 'nexus.music' });
  widget.unmount();
});

it('Beat Lab and Synth: the command opens the app, then acts on the open window', async () => {
  await run('beatlab.toggle');
  const beat = apps['nexus.beatlab'];
  expect(beat.host.textContent).not.toContain('Stop');
  await run('beatlab.toggle');
  await vi.waitFor(() => expect(beat.host.textContent).toContain('Stop'));
  await run('beatlab.toggle');
  await vi.waitFor(() => expect(beat.host.textContent).not.toContain('Stop'));

  await run('synth.allNotesOff');
  const synth = apps['nexus.synth'];
  await run('synth.allNotesOff');
  expect(apps['nexus.synth']).toBe(synth); // no second window
});

it('Photos: the slideshow command starts it, a reload does not start it again', async () => {
  vi.stubGlobal(
    'Image',
    class {
      set src(_url) {
        queueMicrotask(() => /** @type {any} */ (this).onerror()); // jsdom loads no images
      }
    },
  );
  const interval = vi.spyOn(globalThis, 'setInterval');
  const slides = () => interval.mock.calls.filter(([, ms]) => ms === 4000).length;
  await launch('nexus.notes');
  const { fs } = apps['nexus.notes'].ctx;
  await fs.writeFile(`${fs.home}/Pictures/a.png`, 'x', { createParents: true });
  const id = await run('photos.slideshow');
  await vi.waitFor(() => expect(slides()).toBe(1));
  await reload(id);
  await new Promise((r) => setTimeout(r, 100));
  expect(slides()).toBe(1);
});

const ofNew = { intent: { action: 'open', data: { action: 'new' } } };
const shared = { intent: { action: 'share', type: 'text/plain', data: 'shared text' } };
const dialogs = () => document.querySelectorAll('[role="dialog"]').length;
const count = (name) => (app) => app.ctx.storage.collection(name).count();
it.each([
  ['nexus.habits', ofNew, dialogs],
  ['nexus.exams', ofNew, dialogs],
  ['nexus.bookmarks', ofNew, dialogs],
  ['nexus.timetable', ofNew, dialogs],
  ['nexus.budget', { intent: { action: 'open', data: { action: 'split' } } }, dialogs],
  ['nexus.vault', { intent: { action: 'open', data: { action: 'generator' } } }, dialogs],
  ['nexus.flashcards', { intent: { action: 'open', data: { action: 'study' } } }, (app) => app.host.innerHTML.length],
  ['nexus.focus', { intent: { action: 'open', data: { action: 'start', minutes: 7 } } }, (app) => app.host.innerHTML],
  ['nexus.snippets', { action: 'new' }, count('snippets')],
  ['nexus.calendar', { createNew: true }, count('events')],
  ['nexus.tasks', shared, count('tasks')],
  ['nexus.notes', shared, async (app) => (await app.ctx.fs.walk(app.ctx.fs.home)).length],
  [
    'nexus.editor',
    shared,
    (app) => app.host.querySelector('.nx-edit-host')?.shadowRoot?.querySelector('.cm-content')?.textContent,
  ],
  ['nexus.chat', { newChat: true }, count('conversations')],
])('%s: a reload while it still starts does not repeat what it was launched for', async (appId, args, look) => {
  /** What there is to see after a start with these arguments. */
  const start = async (launchArgs, isDone = (/** @type {unknown} */ _seen) => true) => {
    const id = await launch(appId, launchArgs);
    let seen;
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 100));
      seen = await look(apps[appId]);
      if (isDone(seen)) break; // a busy computer needs longer
    }
    await system.lifecycle.close(id, { force: true });
    for (const dialog of document.querySelectorAll('[role="dialog"]')) dialog.remove(); // they fade out
    return seen;
  };
  await start({}); // makes the samples
  const plain = await start({});
  expect(await start(args, (seen) => seen !== plain)).not.toEqual(plain);
  const next = await start({}); // with what it made
  expect(await start({ ...args, restoredState: null })).toEqual(next);
});

it('Assistant: a reload keeps the text, but does not ask the AI again', async () => {
  await launch('nexus.assistant');
  const { ai } = apps['nexus.assistant'].ctx;
  vi.spyOn(ai, 'isAvailable').mockReturnValue(true);
  const chat = vi.spyOn(ai, 'chat').mockResolvedValue(/** @type {any} */ ({ text: 'answer' }));
  const id = await launch('nexus.assistant', { text: 'my text', action: 'explain' });
  await vi.waitFor(() => expect(chat).toHaveBeenCalledOnce());
  const again = await reload(id);
  const input = () => /** @type {HTMLTextAreaElement} */ (apps['nexus.assistant'].host.querySelector('textarea'));
  expect(input().value).toBe('my text');
  const save = vi.spyOn(apps['nexus.assistant'].ctx.window, 'stateChanged');
  input().value = 'typed';
  input().dispatchEvent(new Event('input'));
  expect(save).toHaveBeenCalled();
  await reload(again);
  expect(input().value).toBe('typed');
  expect(chat).toHaveBeenCalledOnce();
});

it('Terminal: "Open Terminal here" does not add one more tab at each reload', async () => {
  const { fs } = (await launch('nexus.notes'), apps['nexus.notes'].ctx);
  const cwd = `${fs.home}/Pictures`;
  const id = await launch('nexus.terminal', { cwd });
  expect(system.lifecycle.appState(id).tabs).toEqual([{ cwd }]);
  expect(system.lifecycle.appState(await reload(id)).tabs).toEqual([{ cwd }]);
});

it('Help: a reload shows the page that was open last', async () => {
  const id = await launch('nexus.help', { intent: { action: 'open', data: { page: 'app/nexus.notes' } } });
  const { host } = apps['nexus.help'];
  host.querySelector('[data-page="app/nexus.tasks"]').click();
  await vi.waitFor(() => expect(system.lifecycle.appState(id).page).toBe('app/nexus.tasks'));
  expect(system.lifecycle.appState(await reload(id)).page).toBe('app/nexus.tasks');
});

it('Notes: a reload shows the note that was open last, not the one it was launched with', async () => {
  await launch('nexus.notes');
  const { fs } = apps['nexus.notes'].ctx;
  const path = await run('notes.create', { title: 'First', content: 'text' });
  const outside = `${fs.home}/Documents/Outside.md`;
  await fs.writeFile(outside, 'text', { createParents: true });
  const id = await launch('nexus.notes', { path: outside });
  await vi.waitFor(() => expect(system.lifecycle.appState(id).activePath).toBe(outside));
  expect(system.lifecycle.appState(await reload(id)).activePath).toBe(outside);
  const [open] = system.lifecycle.list().filter((w) => w.appId === 'nexus.notes');
  await launch('nexus.notes', { path });
  await vi.waitFor(() => expect(system.lifecycle.appState(open.id).activePath).toBe(path));
  expect(system.lifecycle.appState(await reload(open.id)).activePath).toBe(path);
});

it('Edit: a reload does not open the file or the new tab again that it was launched with', async () => {
  await launch('nexus.notes');
  const { fs } = apps['nexus.notes'].ctx;
  const [one, two] = ['one', 'two'].map((name) => `${fs.home}/Documents/${name}.txt`);
  for (const path of [one, two]) await fs.writeFile(path, 'text', { createParents: true });
  let id = await launch('nexus.editor', { path: one });
  await launch('nexus.editor', { path: two });
  const state = () => {
    const { tabs, active } = system.lifecycle.appState(id);
    return [tabs.map((tab) => tab.path), tabs.find((tab) => tab.id === active)?.path];
  };
  await vi.waitFor(() => expect(state()).toEqual([[one, two], two]));
  id = await reload(id);
  expect(state()).toEqual([[one, two], two]);
  await system.lifecycle.close(id, { force: true });

  id = await launch('nexus.editor', { newFile: true });
  apps['nexus.editor'].host.querySelector('.nx-edit-tab-close').click();
  await vi.waitFor(() => expect(state()).toEqual([[], undefined]));
  id = await reload(id);
  expect(state()).toEqual([[], undefined]);
});

it('Photos: a picture from Files that was closed stays closed after a reload', async () => {
  vi.stubGlobal(
    'Image',
    class {
      set src(_url) {
        queueMicrotask(() => /** @type {any} */ (this).onerror()); // jsdom loads no images
      }
    },
  );
  await launch('nexus.notes');
  const { fs } = apps['nexus.notes'].ctx;
  const path = `${fs.home}/Pictures/a.png`;
  await fs.writeFile(path, 'x', { createParents: true });
  const viewer = () => /** @type {HTMLElement} */ (apps['nexus.photos'].host.querySelector('.nx-photos-viewer'));
  let id = await launch('nexus.photos', { path });
  await vi.waitFor(() => expect(viewer().style.display).toBe('flex'));
  id = await reload(id);
  await vi.waitFor(() => expect(viewer().style.display).toBe('flex'));
  /** @type {HTMLElement} */ (viewer().querySelector('.nx-photos-viewer-topbar button:last-child')).click();
  await reload(id);
  await vi.waitFor(() => expect(apps['nexus.photos'].host.textContent).toContain('a.png'));
  expect(viewer().style.display).not.toBe('flex');
});
