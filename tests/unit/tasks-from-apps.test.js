// @vitest-environment jsdom
// Other apps add tasks and log time. That must work while Tasks is closed, and only once while it is open.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { bootAllApps, stubBrowserGaps } from '../helpers/all-apps.js';
import { executeToolCall } from '../../src/services/ai/tools.js';

let system;
/** @type {Map<string, any>} */
let contexts;
beforeEach(async () => {
  stubBrowserGaps();
  contexts = new Map();
  ({ system } = await bootAllApps({ onMount: (m, result, args) => (contexts.set(m.id, args[1]), result) }));
}, 20000);
afterEach(async () => {
  await new Promise((r) => setTimeout(r, 200));
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await system?.stop();
  document.body.innerHTML = '';
});

const button = (text) =>
  vi.waitFor(() => {
    const found = [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === text);
    if (!found) throw new Error(`no button "${text}"`);
    return found;
  });
/** What Tasks has stored, looked at after the fact. */
async function tasks(filter) {
  if (!contexts.has('nexus.tasks')) await system.lifecycle.launch('nexus.tasks');
  return (await contexts.get('nexus.tasks').storage.collection('tasks').all()).filter((x) => filter.test(x.title));
}

it.each(['closed', 'open'])('a checklist item from Notes becomes one task while Tasks is %s', async (state) => {
  const path = `${system.vfs.home}/Documents/Notes/Plan.md`;
  await system.vfs.writeFile(path, '- [ ] buy milk', { createParents: true });
  if (state === 'open') await system.lifecycle.launch('nexus.tasks');
  await system.lifecycle.launch('nexus.notes', { path });
  (await button('+ buy milk')).click();
  await new Promise((r) => setTimeout(r, 500));
  expect(await tasks(/buy milk/)).toMatchObject([{ title: 'buy milk', noteLinks: [path] }]);
});

it('the study plan of Exams ends up in Tasks, with its days', async () => {
  await system.lifecycle.launch('nexus.exams');
  (await button('Generate Tasks Study Plan')).click();
  await new Promise((r) => setTimeout(r, 300));
  const plan = await tasks(/^\[/);
  expect(plan.length).toBeGreaterThan(1);
  expect(new Set(plan.map((x) => x.dueDate)).size).toBeGreaterThan(1);

  // A second press adds nothing and keeps what was changed in Tasks.
  const store = contexts.get('nexus.tasks').storage.collection('tasks');
  await store.put({ ...plan[0], dueDate: '2030-01-02', completed: true });
  (await button('Generate Tasks Study Plan')).click();
  await new Promise((r) => setTimeout(r, 300));
  expect(await tasks(/^\[/)).toHaveLength(plan.length);
  expect(await store.get(plan[0].id)).toMatchObject({ dueDate: '2030-01-02', completed: true });
});

it('a task from the assistant keeps its date and priority', async () => {
  await system.lifecycle.launch('nexus.chat');
  const args = { title: 'Call the bank', priority: 'high', dueDate: '2030-01-02' };
  expect((await executeToolCall(contexts.get('nexus.chat'), 'create_task', args)).success).toBe(true);
  expect(await tasks(/bank/)).toMatchObject([{ dueDate: '2030-01-02', priority: 2 }]);
});

it('time from Focus is logged while Tasks is closed', async () => {
  const id = await system.lifecycle.launch('nexus.tasks');
  const [task] = await tasks(/./);
  await system.lifecycle.close(id, { force: true });
  const before = task.trackedMinutes;
  await system.lifecycle.launch('nexus.focus', { restoredState: { selectedTaskId: task.id } });
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  (await button('Start')).click();
  vi.advanceTimersByTime(12 * 60_000);
  (await button('Finish / Next')).click(); // ends the work phase
  vi.useRealTimers();
  await new Promise((r) => setTimeout(r, 300));
  const after = (await tasks(/./)).find((x) => x.id === task.id);
  expect(after.trackedMinutes).toBe(before + 12);
});
