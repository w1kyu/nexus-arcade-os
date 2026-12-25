// @vitest-environment jsdom
// Terminal commands change the data of apps that are closed. The result must be the same as in the
// app's window: with reminders, the next recurring task and the shared snapshot.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bootAllApps, stubBrowserGaps } from '../helpers/all-apps.js';
import { addDays } from '../../src/apps/tasks/model.js';
import { formatLocalDate } from '../../src/ui/dates.js';

let system;
/** @type {any} the Terminal's context */
let os;
/** @type {Map<string, any>} */
let contexts;
beforeEach(async () => {
  stubBrowserGaps();
  contexts = new Map();
  ({ system } = await bootAllApps({ onMount: (m, result, args) => (contexts.set(m.id, args[1]), result) }));
  await system.lifecycle.launch('nexus.terminal');
  os = contexts.get('nexus.terminal');
});
afterEach(async () => {
  await new Promise((r) => setTimeout(r, 200));
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await system?.stop();
  document.body.innerHTML = '';
});

async function run(app, name, ...args) {
  let out = '';
  const write = (/** @type {string} */ s) => void (out += s);
  const status = await os.system.apps.runTerminal(app, name, { args, out: write, err: write });
  return { status, out };
}
/** The records of an app, read through its own window after the fact. */
async function records(app, collection) {
  if (!contexts.has(app)) await system.lifecycle.launch(app);
  return contexts.get(app).storage.collection(collection);
}
const inDays = (/** @type {number} */ n) => formatLocalDate(addDays(new Date(), n));
const jobs = (/** @type {string} */ app) => system.scheduler.list(app);

it('an app command knows that it writes to the screen', async () => {
  await os.fs.writeFile(`${os.fs.home}/a.txt`, 'old');
  await os.fs.writeFile(`${os.fs.home}/b.txt`, 'new');
  const type = (/** @type {string} */ line) => {
    const field = /** @type {any} */ (document.querySelector('.nx-term-field'));
    field.value = line;
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  };
  const parts = () => [...document.querySelectorAll('.nx-term-output span')].map((el) => el.textContent);
  type('diff ~/a.txt ~/b.txt');
  await vi.waitFor(() => expect(parts()).toEqual(expect.arrayContaining(['-old', '+new'])));
  type('diff ~/a.txt ~/b.txt > ~/c.txt');
  await vi.waitFor(async () => expect(await os.fs.readText(`${os.fs.home}/c.txt`)).toBe('-old\n+new\n'));
});

describe('cal-events', () => {
  it('sets the reminder of a new event', async () => {
    const day = inDays(3);
    expect((await run('nexus.calendar', 'cal-events', 'add', 'Dentist', day, '14:00')).status).toBe(0);
    expect(await jobs('nexus.calendar')).toMatchObject([
      { title: 'Dentist', nextAt: new Date(`${day}T13:45`).getTime() },
    ]);
  });
});

describe('tasks', () => {
  /** A task of the test: Tasks also has two examples of its own after the first start. */
  const mine = async (title) => (await (await records('nexus.tasks', 'tasks')).all()).filter((x) => x.title === title);
  const idOf = (out) => /** @type {RegExpMatchArray} */ (out.match(/\((\w{6})\)/))[1];

  it('done makes the next recurring task and moves the reminder', async () => {
    const [day, next] = [inDays(2), inDays(9)]; // before the first command: midnight can come in between
    const added = await run('nexus.tasks', 'tasks', 'add', 'Water plants', day, '10:00', 'every week');
    expect(await jobs('nexus.tasks')).toMatchObject([
      { title: 'Water plants', nextAt: new Date(`${day}T10:00`).getTime() },
    ]);
    expect((await run('nexus.tasks', 'tasks', 'done', idOf(added.out))).status).toBe(0);
    expect((await mine('Water plants')).sort((a, b) => a.dueDate.localeCompare(b.dueDate))).toMatchObject([
      { dueDate: day, completed: true, status: 'done' },
      { dueDate: next, completed: false, status: 'todo' },
    ]);
    expect(await jobs('nexus.tasks')).toMatchObject([{ nextAt: new Date(`${next}T10:00`).getTime() }]);
  });

  it('done needs the id of exactly one open task', async () => {
    const tasks = await records('nexus.tasks', 'tasks');
    const example = { ...(await tasks.all())[0], recurrence: null };
    await tasks.put({ ...example, id: 'aa-1', title: 'One' });
    await tasks.put({ ...example, id: 'aa-2', title: 'Two' });
    const open = async () => (await tasks.all()).filter((x) => !x.completed).length;
    const before = await open();
    expect((await run('nexus.tasks', 'tasks', 'done')).status).toBe(1);
    expect((await run('nexus.tasks', 'tasks', 'done', 'aa')).status).toBe(1);
    expect(await open()).toBe(before);
    expect((await run('nexus.tasks', 'tasks', 'done', 'aa-1')).status).toBe(0);
    expect((await run('nexus.tasks', 'tasks', 'done', 'aa-1')).status).toBe(1); // it is done already
    expect(await open()).toBe(before - 1);
  });

  it('done and tracked time keep what a window saves meanwhile', async () => {
    const tasks = await records('nexus.tasks', 'tasks');
    const example = { ...(await tasks.all())[0], recurrence: null, dueDate: inDays(2), dueTime: '10:00' };
    await tasks.put({ ...example, id: 'task-1', title: 'Old', reminderMinutesBefore: 0, schedulerJobId: 'none' });
    // Not "aa": the example tasks have random hex ids, and `done` takes the start of an id.
    const { cancel } = system.scheduler;
    vi.spyOn(system.scheduler, 'cancel').mockImplementation(async (/** @type {any[]} */ ...args) => {
      await tasks.update('task-1', { title: 'New' });
      return cancel(...args);
    });
    const track = () => system.commands.execute('tasks.track', { taskId: 'task-1', minutes: 5 });
    await Promise.all([track(), track()]);
    expect(await tasks.get('task-1')).toMatchObject({ trackedMinutes: (example.trackedMinutes ?? 0) + 10 });
    expect((await run('nexus.tasks', 'tasks', 'done', 'task-1')).status).toBe(0);
    expect(await tasks.get('task-1')).toMatchObject({ title: 'New', completed: true });
  });

  it('add uses the @project, and says so when there is none with this name', async () => {
    const projects = await records('nexus.tasks', 'projects');
    await projects.put({ id: 'p1', name: 'Garden', color: 'cyan', columns: [], createdAt: 1 });
    await run('nexus.tasks', 'tasks', 'add', 'Mow', '@garden');
    expect(await mine('Mow')).toMatchObject([{ projectId: 'p1' }]);
    expect((await run('nexus.tasks', 'tasks', 'add', 'Paint', '@nowhere')).out).toContain('nowhere');
    expect(await mine('Paint')).toMatchObject([{ projectId: 'inbox' }]);
  });
});

it('a finished task that is dropped on Done again keeps its completion time', async () => {
  const tasks = await records('nexus.tasks', 'tasks');
  const example = { ...(await tasks.all())[0], recurrence: null, dueDate: null };
  await tasks.put({
    ...example,
    id: 'old',
    title: 'My old task',
    projectId: 'inbox',
    status: 'done',
    completed: true,
    completedAt: 1000,
  });
  const win = await vi.waitFor(() => {
    const el = document.querySelector('.nx-tasks');
    if (!el) throw new Error('not shown yet');
    return el;
  });
  /** @type {HTMLElement} */ (win.querySelectorAll('.nx-tasks-controls .nx-btn-group button')[1]).click();
  const drop = async (/** @type {string} */ id) => {
    const column = await vi.waitFor(() => {
      const el = win.querySelector(`[data-column="${id}"]`);
      if (!el || !win.textContent?.includes('My old task')) throw new Error('not shown yet');
      return el;
    });
    const event = Object.assign(new Event('drop'), { dataTransfer: { getData: () => 'old' } });
    column.dispatchEvent(event);
    await new Promise((r) => setTimeout(r, 100));
    return tasks.get('old');
  };
  expect(await drop('done')).toMatchObject({ status: 'done', completed: true, completedAt: 1000 });
  expect(await drop('todo')).toMatchObject({ status: 'todo', completed: false, completedAt: null });
});

it('the Tasks widget makes the next recurring task and keeps the snapshot readable for other apps', async () => {
  const [today, tomorrow] = [inDays(0), inDays(1)]; // before the first command: midnight can come in between
  const added = await run('nexus.tasks', 'tasks', 'add', 'Backup', today, 'every day');
  expect(added.status).toBe(0);
  const { mount } = await import('../../src/apps/tasks/widget.js');
  const box = document.createElement('div');
  document.body.append(box); // a checkbox outside the page sends no change event
  await records('nexus.tasks', 'tasks');
  mount(box, contexts.get('nexus.tasks'));
  const checkbox = await vi.waitFor(() => {
    const row = [...box.querySelectorAll('li')].find((li) => li.textContent?.includes('Backup'));
    if (!row) throw new Error('not shown yet');
    return /** @type {HTMLInputElement} */ (row.querySelector('input'));
  });
  checkbox.click();
  await vi.waitFor(async () => {
    const all = (await (await records('nexus.tasks', 'tasks')).all()).filter((x) => x.title === 'Backup');
    expect(all.map((x) => [x.dueDate, x.completed]).sort()).toEqual([
      [today, true],
      [tomorrow, false],
    ]);
  });
  await new Promise((r) => setTimeout(r, 200));
  const snapshot = JSON.parse(await os.fs.readText(`${system.vfs.home}/.config/tasks-snapshot.json`));
  expect(snapshot.tasks.filter((x) => x.title === 'Backup' && !x.completed)).toHaveLength(1);
});

it('a full name wins over a longer one that comes first', async () => {
  const habits = await records('nexus.habits', 'habits');
  const credentials = await records('nexus.vault', 'credentials');
  for (const [id, name] of Object.entries({ 1: 'Zz work', 2: 'Zz' })) {
    await habits.put({ id, name, targetValue: 1, frequency: 'daily', createdAt: 1 });
    await credentials.put({ id, title: name, totpSecret: 'JBSWY3DPEHPK3PXP' });
  }
  expect((await run('nexus.habits', 'habit', 'done', 'zz')).status).toBe(0);
  const logs = await (await records('nexus.habits', 'logs')).all();
  expect(logs.filter((l) => ['1', '2'].includes(l.habitId)).map((l) => l.habitId)).toEqual(['2']);
  expect((await run('nexus.vault', 'vault', 'totp', 'zz')).out).not.toContain('work');
});

it('a word that a command does not know is an error, not a list with success', async () => {
  for (const [app, name, ...args] of [
    ['nexus.tasks', 'tasks', 'delete', 'x'],
    ['nexus.notes', 'notes', 'delete', 'x'],
    ['nexus.notes', 'notes', 'search'],
    ['nexus.focus', 'focus', 'stop'],
    ['nexus.calendar', 'cal-events', 'delete', 'x'],
    ['nexus.clipboard', 'clipboard', 'delete', 'x'],
    ['nexus.grades', 'grades', 'whatif', '2,0'],
  ]) {
    const { status, out } = await run(app, name, ...args);
    expect([name, status, out]).toEqual([name, 1, expect.stringContaining(`Usage: ${name} `)]);
  }
});
