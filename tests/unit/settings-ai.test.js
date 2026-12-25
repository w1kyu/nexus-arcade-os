// @vitest-environment jsdom
import { createServer } from 'node:http';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ai as page } from '../../src/apps/settings/pages/ai.js';
import { createEventBus } from '../../src/kernel/bus.js';
import { createAi } from '../../src/services/ai/ai.js';
import { appI18n } from '../helpers/i18n.js';

/** A provider on this machine that knows one key. @type {import('node:http').Server} */
let server;
/** @type {any} */
let ai;
const saved = { extraHeaders: { 'x-team': 'a' }, customModels: ['mine'], enabled: false };

beforeEach(async () => {
  server = createServer((req, res) => {
    const ok = req.headers['x-api-key'] === 'right' && req.headers['x-team'] === 'a';
    res.writeHead(ok ? 200 : 401, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    res.end(JSON.stringify({ data: [{ id: 'm1' }] }));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', () => r(undefined)));
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
  const kv = new Map();
  const { t } = await appI18n('system');
  ai = createAi({
    t,
    bus: createEventBus(),
    store: { get: async (k) => kv.get(k), set: async (k, v) => void kv.set(k, v) },
  });
  await ai.load();
  for (const { id } of await ai.listProfiles()) await ai.deleteProfile(id);
  const baseUrl = `http://127.0.0.1:${port}`;
  await ai.saveProfile({ ...saved, id: 'p', name: 'P', type: 'anthropic', baseUrl, rawApiKey: 'right' });
  const texts = await appI18n('settings');
  const rows = await page.render(/** @type {any} */ ({ ctx: { ai }, t: texts.t, toast() {}, refresh() {} }));
  document.body.replaceChildren(.../** @type {HTMLElement[]} */ (rows));
  button('Edit').click();
  await vi.waitFor(() => expect(document.querySelector('#ai-profile-key')).toBeTruthy());
});
afterEach(() => {
  document.body.innerHTML = '';
  server.close();
});

const button = (/** @type {string} */ text) =>
  /** @type {HTMLButtonElement} */ ([...document.querySelectorAll('button')].find((b) => b.textContent === text));

it('"Test Connection" uses the form and saves nothing; saving keeps the headers and models', async () => {
  const key = /** @type {HTMLInputElement} */ (document.querySelector('#ai-profile-key'));
  const result = async () => {
    button('Test Connection').click();
    await vi.waitFor(() => expect(button('Test Connection')?.disabled).toBe(false));
    return document.querySelector('#ai-test-result')?.textContent;
  };
  expect(await result()).toContain('Connection successful');
  key.value = 'wrong';
  expect(await result()).toContain('Unauthorized');
  expect(await ai.getProfile('p')).toMatchObject({ ...saved, apiKey: 'right' });

  key.value = 'other';
  button('Save Profile').click();
  await vi.waitFor(async () => expect(await ai.getProfile('p')).toMatchObject({ ...saved, apiKey: 'other' }));
});
