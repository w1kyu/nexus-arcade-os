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
}, 20000);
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

describe('cal-events', () => {
  it('sets the reminder of a new event', async () => {
    const day = inDays(3);
    expect((await run('nexus.calendar', 'cal-events', 'add', 'Dentist', day, '14:00')).status).toBe(0);
    expect(await jobs('nexus.calendar')).toMatchObject([
      { title: 'Dentist', nextAt: new Date(`${day}T13:45`).getTime() },
    ]);
  });
});
