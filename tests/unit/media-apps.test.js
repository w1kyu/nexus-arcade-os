// @vitest-environment jsdom
// The media apps with files from the virtual disk.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bootAllApps, stubBrowserGaps } from '../helpers/all-apps.js';

let system;
/** @type {Map<string, any>} */
let mounted;
/** @type {any} */
let dialog;
let home;
beforeEach(async () => {
  stubBrowserGaps();
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockReturnValue(undefined);
  URL.createObjectURL = vi.fn(() => 'blob:x');
  URL.revokeObjectURL = vi.fn();
  mounted = new Map();
  const onMount = (m, result, [, ctx]) => ((dialog = ctx.dialog), mounted.set(m.id, result), result);
  ({ system } = await bootAllApps({ onMount }));
  home = system.vfs.home;
}, 20000);
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await system?.stop();
  document.body.innerHTML = '';
});

/** Starts an app, with a file as Files does it, and waits until it has mounted. */
async function launch(appId, path) {
  await system.lifecycle.launch(appId, path ? { intent: { action: 'open', path } } : {});
  await vi.waitFor(() => expect(mounted.has(appId)).toBe(true));
  return mounted.get(appId);
}

/** @param {string} selector @param {string} [text] @returns {Promise<any>} the element, once it is there */
const find = (selector, text = '') =>
  vi.waitFor(() => {
    const el = [...document.querySelectorAll(selector)].find((e) => e.textContent?.includes(text));
    if (!el) throw new Error(`${selector} "${text}" not found`);
    return el;
  });

describe('Voice Recorder', () => {
  const rate = 1000;
  class FakeAudioBuffer {
    constructor({ numberOfChannels, length, sampleRate }) {
      Object.assign(this, { numberOfChannels, length, sampleRate, duration: length / sampleRate });
      this.data = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
    }
    getChannelData(c) {
      return this.data[c];
    }
    copyToChannel(source, c) {
      this.data[c].set(source);
    }
  }
  beforeEach(async () => {
    vi.stubGlobal('AudioBuffer', FakeAudioBuffer);
    vi.stubGlobal(
      'OfflineAudioContext',
      class {
        async decodeAudioData() {
          const audio = new FakeAudioBuffer({ numberOfChannels: 1, length: 3 * rate, sampleRate: rate });
          audio.data[0].fill(0.5, rate); // silent in the first second
          return audio;
        }
      },
    );
    await system.vfs.writeFile(`${home}/Music/Recordings/Gespräch.webm`, new Blob(['x']), { createParents: true });
    await launch('nexus.recorder');
    (await find('.nx-recorder-item')).click();
  });

  it('Trim saves the part as a new file, also with a German comma', async () => {
    const answers = ['0,5', '1.7'];
    dialog.prompt = vi.fn(async () => answers.shift());
    (await find('button', 'Trim')).click();
    const part = await vi.waitFor(() =>
      system.vfs.readFile(`${home}/Music/Recordings/Gespräch_trim.wav`, { as: 'blob' }),
    );
    expect(part.size).toBe(44 + 1.2 * rate * 2);
    const samples = new DataView(await part.arrayBuffer());
    expect(samples.getInt16(44 + 499 * 2, true)).toBe(0);
    expect(samples.getInt16(44 + 500 * 2, true)).toBeGreaterThan(16000);
    expect(await system.vfs.readText(`${home}/Music/Recordings/Gespräch.webm`)).toBe('x');
  });

  it('“Download WAV” gives a WAV file', async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockReturnValue(undefined);
    (await find('button', 'Download WAV')).click();
    await vi.waitFor(() => expect(click).toHaveBeenCalled());
    const link = /** @type {HTMLAnchorElement} */ (click.mock.contexts[0]);
    expect(link.download).toBe('Gespräch.wav');
    const blob = /** @type {any} */ (URL.createObjectURL).mock.calls.at(-1)[0];
    expect(await blob.slice(0, 4).text()).toBe('RIFF');
  });
});

it('Paint: the keys from the tooltips work, and Undo keeps the active layer', async () => {
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done(new Blob(['x'])));
  vi.stubGlobal('createImageBitmap', async () => document.createElement('canvas'));
  await launch('nexus.paint');
  const press = (key, more = {}) =>
    document.querySelector('.nx-paint').dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...more }));
  const eraser = await find('button[title*="(E)"]');
  press('e');
  expect(eraser.getAttribute('aria-pressed')).toBe('true');

  const layers = () => [...document.querySelectorAll('.nx-paint-layer-item')];
  const active = () => layers().findIndex((el) => el.matches('.active'));
  (await find('button[title="Add Layer"]')).click();
  (await find('button[title="Add Layer"]')).click();
  expect([layers().length, active()]).toEqual([3, 2]);
  press('z', { ctrlKey: true });
  await vi.waitFor(() => expect(layers()).toHaveLength(2));
  expect(active()).toBe(1);
});

it('Photos: Next follows the order of the gallery, and a PNG copy is a PNG file with its own name', async () => {
  for (const name of ['c.png', 'a.png', 'b.png']) {
    await system.vfs.writeFile(`${home}/Pictures/${name}`, new Blob(['x']), { createParents: true });
  }
  await system.vfs.writeFile(`${home}/Pictures/Edited_a.png`, 'keep');
  vi.stubGlobal(
    'Image',
    class {
      set src(_) {
        setTimeout(() => this.onload?.());
      }
      naturalWidth = 4;
      naturalHeight = 4;
      decode = async () => {};
    },
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done, type) => done(new Blob(['y'], { type })));
  await launch('nexus.photos');
  await find('.nx-photos-thumb-name', 'c.png');
  const sort = await find('.nx-photos select[aria-label="Sort"]');
  sort.value = 'name';
  sort.dispatchEvent(new Event('change'));
  (await find('.nx-photos-thumb-card', 'a.png')).click();
  (await find('button[title="Edit Photo"]')).click();
  await vi.waitFor(() => expect(document.querySelector('.nx-photos-canvas')).not.toBeNull());
  (await find('button', 'Save Copy')).click();
  const copy = await vi.waitFor(() => system.vfs.readFile(`${home}/Pictures/Edited_a (2).png`, { as: 'blob' }));
  expect(copy.type).toBe('image/png');
  expect(await system.vfs.readText(`${home}/Pictures/Edited_a.png`)).toBe('keep');

  (await find('.nx-photos-nav-next')).click();
  expect((await find('.nx-photos-viewer-topbar span')).textContent).toBe('b.png');
});

it('Pixel Art: Export saves a file, Undo restores the size, and New can be drawn on', async () => {
  await launch('nexus.pixelart');
  const doc = () => JSON.parse(mounted.get('nexus.pixelart').saveState().doc);
  (await find('button', 'Export')).click();
  const gif = await find('.nx-modal button', 'Animated GIF');
  dialog.saveFile = async ({ suggestedName }) => `${home}/${suggestedName}`;
  gif.click();
  const file = await vi.waitFor(() => system.vfs.readFile(`${home}/Untitled Sprite.gif`, { as: 'blob' }));
  expect(await file.slice(0, 6).text()).toBe('GIF89a');

  const size = await find('.nx-pixelart select[aria-label="Grid size"]');
  size.value = '32';
  size.dispatchEvent(new Event('change'));
  expect([doc().width, doc().frames[0].pixels.length]).toEqual([32, 1024]);
  (await find('.nx-pixelart button[title^="Undo"]')).click();
  expect([doc().width, doc().frames[0].pixels.length, size.value]).toEqual([16, 256, '16']);

  dialog.confirm = async () => true;
  (await find('.nx-pixelart button', 'Add frame')).click();
  (await find('.nx-pixelart button', 'New')).click();
  await vi.waitFor(() => expect(doc().frames).toHaveLength(1));
  const canvas = await find('.nx-pixelart-canvas');
  canvas.setPointerCapture = () => {};
  canvas.dispatchEvent(new MouseEvent('pointerdown', { clientX: 1, clientY: 1 }));
  expect(doc().frames[0].pixels[0]).toBe(0);
});
