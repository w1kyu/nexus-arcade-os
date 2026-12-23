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
async function importFiles(label, ...files) {
  const picker = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});
  click(label);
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

it.each([
  ['nexus.music', 'Import Files', 'Music', '01.mp3'],
  ['nexus.photos', 'Import Photos', 'Pictures', 'IMG_01.png'],
])('%s keeps a file when another one with the same name is imported', async (appId, label, folder, name) => {
  class FakeImage {
    set src(_url) {
      queueMicrotask(() => /** @type {any} */ (this).onload?.());
    }
  }
  vi.stubGlobal('Image', FakeImage);
  await system.lifecycle.launch(appId);
  await importFiles(label, new File(['one'], name));
  await importFiles(label, new File(['two'], name));
  const files = (await system.vfs.list(`${system.vfs.home}/${folder}`)).filter((n) => n.name.includes('01'));
  const texts = await Promise.all(files.map((n) => system.vfs.readText(n.path)));
  expect(texts.sort()).toEqual(['one', 'two']);
});
