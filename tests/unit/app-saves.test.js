// @vitest-environment jsdom
// A save must keep the other files, and say so when it fails.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { bootAllApps, stubBrowserGaps } from '../helpers/all-apps.js';

let system;
/** @type {any} */
let ctx;
/** @type {HTMLElement} */
let host;
beforeEach(async () => {
  stubBrowserGaps();
  ({ system } = await bootAllApps({ onMount: (_m, result, args) => (([host, ctx] = args), result) }));
}, 20000);
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await system?.stop();
  document.body.innerHTML = '';
});

const click = (text) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)?.click();

/** Imports files through the browser's file picker. */
async function importSongs(...files) {
  const picker = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});
  click('Import Files');
  const input = /** @type {any} */ (picker.mock.contexts.at(-1));
  Object.defineProperty(input, 'files', { value: files });
  await input.onchange();
}

it.each([
  ['nexus.beatlab', 'Save', /^“Project_.*nbeat” could not be saved/],
  ['nexus.beatlab', 'Export WAV', /^“Beat_.*wav” could not be saved/],
  ['nexus.synth', 'Save', /^“Preset_.*nsynth” could not be saved/],
])('%s: %s tells that it failed', async (appId, label, message) => {
  await system.lifecycle.launch(appId);
  ctx.dialog.alert = vi.fn(async () => {});
  vi.spyOn(ctx.fs, 'writeFile').mockRejectedValue(new Error('No space left'));
  click(label);
  await vi.waitFor(() => expect(ctx.dialog.alert).toHaveBeenCalledWith(expect.stringMatching(message)));
});

it('Music keeps a song when another one with the same name is imported', async () => {
  await system.lifecycle.launch('nexus.music');
  await importSongs(new File(['one'], '01.mp3'));
  await importSongs(new File(['two'], '01.mp3'));
  const songs = (await system.vfs.list(`${system.vfs.home}/Music`)).filter((n) => n.name.startsWith('01'));
  const texts = await Promise.all(songs.map((n) => system.vfs.readText(n.path)));
  expect(texts.sort()).toEqual(['one', 'two']);
});
