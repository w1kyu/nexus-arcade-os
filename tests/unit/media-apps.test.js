// @vitest-environment jsdom
// The media apps with files from the virtual disk.
import { locks } from 'node:worker_threads';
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
});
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

describe('Voice Recorder: a recording', () => {
  const dir = () => `${home}/Music/Recordings`;
  /** Every recorder of the test. The app starts one for the file and one with parts. @type {any[]} */
  let recorders;
  beforeEach(() => {
    recorders = [];
    vi.stubGlobal('navigator', Object.create(navigator, { locks: { value: locks } })); // jsdom has none
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }) },
    });
    vi.stubGlobal(
      'MediaRecorder',
      class {
        mimeType = 'audio/webm';
        constructor() {
          recorders.push(this);
        }
        start(/** @type {number} */ timeslice) {
          this.timeslice = timeslice;
        }
        pause() {}
        resume() {}
        stop() {
          this.ondataavailable?.({ data: new Blob([this.timeslice ? 'rest' : 'whole']) });
          setTimeout(() => this.onstop?.());
        }
      },
    );
  });
  const record = async () => {
    await launch('nexus.recorder');
    (await find('.nx-recorder-record')).click();
    await vi.waitFor(() => expect(recorders).toHaveLength(2));
  };
  const files = async () => ((await system.vfs.exists(dir())) ? system.vfs.list(dir()) : []);
  const kept = async () => Object.keys(await system.kv('nexus.recorder').entries()).filter((k) => /^draft:/.test(k));

  it('is there with its bookmarks after a reload in the middle of it', async () => {
    await record();
    const parts = recorders.find((r) => r.timeslice);
    parts.ondataavailable({ data: new Blob(['one ']) });
    parts.ondataavailable({ data: new Blob(['two']) });
    (await find('button', 'Bookmark')).click();
    await vi.waitFor(async () => expect(await kept()).toHaveLength(3));

    // The reload: the stored drafts belong to a page that is gone.
    const kv = system.kv('nexus.recorder');
    const left = await kv.entries();
    for (const r of recorders) r.stop = () => {};
    for (const { id } of system.lifecycle.list()) await system.lifecycle.close(id, { force: true });
    await kv.clear();
    for (const [key, value] of Object.entries(left)) await kv.set(key, { ...value, owner: 'gone' });
    mounted.clear();
    await launch('nexus.recorder');
    await find('.nx-recorder-item', 'Recording_');
    const [file] = await files();
    expect(await system.vfs.readText(file.path)).toBe('one two');
    (await find('.nx-recorder-item')).click();
    await find('.nx-recorder-trim-panel button', '00:00.');
    await vi.waitFor(async () => expect(await kept()).toEqual([]));
  });

  it('is saved once, without the parts, when it ends normally', async () => {
    await record();
    recorders.find((r) => r.timeslice).ondataavailable({ data: new Blob(['one ']) });
    await vi.waitFor(async () => expect(await kept()).toHaveLength(1));
    (await find('button[title="Stop"]')).click();
    await find('.nx-recorder-item', 'Recording_');
    const list = await files();
    expect(list).toHaveLength(1);
    expect(await system.vfs.readText(list[0].path)).toBe('whole');
    await vi.waitFor(async () => expect(await kept()).toEqual([]));
  });

  it('stores no part that was still being read when the file was saved', async () => {
    await record();
    let read = (/** @type {ArrayBuffer} */ _) => {};
    const slow = { size: 4, arrayBuffer: () => new Promise((resolve) => (read = resolve)) };
    const { ondataavailable } = recorders.find((r) => r.timeslice);
    ondataavailable({ data: new Blob(['one ']) });
    await vi.waitFor(async () => expect(await kept()).toHaveLength(1));
    const stored = ondataavailable({ data: slow });
    (await find('button[title="Stop"]')).click();
    await vi.waitFor(async () => expect(await kept()).toEqual([]));
    read(new ArrayBuffer(4));
    await stored;
    // Closing writes the drafts that still wait.
    for (const { id } of system.lifecycle.list()) await system.lifecycle.close(id, { force: true });
    await system.kv('nexus.recorder').set('last', true);
    expect(await kept()).toEqual([]);
  });

  it('keeps its bookmarks when it gets another name', async () => {
    await record();
    (await find('button', 'Bookmark')).click();
    (await find('button[title="Stop"]')).click();
    await find('.nx-recorder-item', 'Recording_');
    for (const { id } of system.lifecycle.list()) await system.lifecycle.close(id, { force: true });
    await system.vfs.rename((await files())[0].path, 'Interview.webm');
    mounted.clear();
    await launch('nexus.recorder');
    (await find('.nx-recorder-item', 'Interview')).click();
    await find('.nx-recorder-trim-panel button', '00:00.');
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

/** Every picture loads. */
const stubImage = () =>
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

/** Puts pictures into the Pictures folder and lets jsdom "read" and "write" them. @param {string[]} names */
async function pictures(...names) {
  for (const name of names) {
    await system.vfs.writeFile(`${home}/Pictures/${name}`, new Blob(['x']), { createParents: true });
  }
  stubImage();
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done, type) => done(new Blob(['y'], { type })));
}

it('Photos: Overwrite goes into the edited picture, and asks when another app changed it', async () => {
  await pictures('a.png', 'b.png');
  const read = (name) => system.vfs.readText(`${home}/Pictures/${name}`);
  const every = vi.spyOn(globalThis, 'setInterval');
  await launch('nexus.photos');
  await find('.nx-photos-thumb-name', 'b.png');
  (await find('.nx-photos-thumb-card', 'a.png')).click();
  (await find('button[title="Slideshow"]')).click();
  const nextPicture = /** @type {() => void} */ (every.mock.calls.find(([, ms]) => ms === 4000)?.[0]);
  const edit = async () => {
    document.querySelector('.nx-photos-canvas')?.remove();
    (await find('button[title="Edit Photo"]')).click();
    await find('.nx-photos-canvas');
  };
  await edit();
  nextPicture();
  (await find('button', 'Overwrite')).click();
  await vi.waitFor(async () => expect([await read('a.png'), await read('b.png')]).toEqual(['y', 'x']));

  await vi.waitFor(async () => expect((await find('.nx-photos-viewer-topbar span')).textContent).toBe('a.png'));
  await edit();
  await system.vfs.writeFile(`${home}/Pictures/a.png`, 'newer');
  dialog.confirm = vi.fn(async () => false);
  (await find('button', 'Overwrite')).click();
  await vi.waitFor(() => expect(dialog.confirm).toHaveBeenCalledWith(expect.stringContaining('“a.png” was changed')));
  expect(await read('a.png')).toBe('newer');
});

it('Photos: Next follows the order of the gallery, and a PNG copy is a PNG file with its own name', async () => {
  await pictures('c.png', 'a.png', 'b.png');
  await system.vfs.writeFile(`${home}/Pictures/Edited_a.png`, 'keep');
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

it('Photos: a picture opened from Files keeps its place among the newest', async () => {
  await pictures('old.png');
  await new Promise((r) => setTimeout(r, 5));
  await pictures('new.png');
  await launch('nexus.photos', `${home}/Pictures/old.png`);
  await find('.nx-photos-thumb-name', 'new.png');
  const names = [...document.querySelectorAll('.nx-photos-thumb-name')].map((el) => el.textContent);
  expect(names).toEqual(['new.png', 'old.png']);
});

it('Pixel Art: Undo brings the speed back together with the times of the frames', async () => {
  await launch('nexus.pixelart');
  const state = () => JSON.parse(mounted.get('nexus.pixelart').saveState().doc);
  const speed = await find('.nx-pixelart-timeline select');
  speed.value = '4';
  speed.dispatchEvent(new Event('change'));
  expect([state().fps, state().frames[0].durationMs]).toEqual([4, 250]);
  (await find('.nx-pixelart button[title*="Undo"]')).click();
  expect([state().fps, state().frames[0].durationMs, speed.value]).toEqual([8, 125, '8']);
});

it('Photos shows the AVIF pictures of the folder', async () => {
  await pictures('a.avif');
  await launch('nexus.photos');
  expect(await find('.nx-photos-thumb-card', 'a.avif')).toBeTruthy();
});

it('Photos shows the .jfif and .ico pictures of the folder', async () => {
  await pictures('a.jfif', 'b.ico');
  await launch('nexus.photos');
  for (const name of ['a.jfif', 'b.ico']) expect(await find('.nx-photos-thumb-card', name)).toBeTruthy();
  expect((await system.vfs.stat(`${home}/Pictures/a.jfif`)).mime).toBe('image/jpeg'); // Files shows a preview
});

it('Photos and Pixel Art name the undo keys of this computer in the tooltip', async () => {
  await launch('nexus.photos');
  await launch('nexus.pixelart');
  const titles = [...document.querySelectorAll('[title*="Undo ("], [title*="Redo ("]')].map((el) => el.title);
  expect(titles).toHaveLength(3);
  for (const title of titles) expect(title).toMatch(/^(Undo|Redo) \((Ctrl\+|⌘)[ZY]\)$/);
});

it('Photos: Undo takes back each edit, a slider drag as one step, and then nothing is unsaved', async () => {
  await pictures('a.png');
  const Wide = class extends /** @type {any} */ (globalThis.Image) {
    naturalWidth = 6;
  };
  vi.stubGlobal('Image', Wide);
  await launch('nexus.photos');
  (await find('.nx-photos-thumb-card', 'a.png')).click();
  (await find('button[title="Edit Photo"]')).click();
  const canvas = await find('.nx-photos-canvas');
  const undo = await find('.nx-photos-editor button[title^="Undo"]');
  const slider = () => /** @type {any} */ (document.querySelector('input[aria-label="Brightness"]'));
  const preset = () => /** @type {any} */ (document.querySelector('select[aria-label="Look"]'));
  const state = () => [canvas.width, canvas.height, slider().value, preset().value];
  dialog.confirm = vi.fn(async () => false);
  const opened = state();
  expect([opened, undo.disabled]).toEqual([[6, 4, '0', 'original'], true]);

  (await find('button', 'Rotate 90°')).click();
  const rotated = state();
  expect(rotated).toEqual([4, 6, '0', 'original']);
  for (const value of ['10', '20', '30']) {
    slider().value = value;
    slider().dispatchEvent(new Event('input'));
  }
  slider().dispatchEvent(new Event('change'));
  const brighter = state();
  preset().value = 'bw';
  preset().dispatchEvent(new Event('change'));
  expect(state()).not.toEqual(brighter);

  undo.click();
  expect(state()).toEqual(brighter);
  canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
  expect(state()).toEqual(rotated);
  expect(await mounted.get('nexus.photos').canClose()).toBe(false);
  undo.click();
  expect([state(), undo.disabled]).toEqual([opened, true]);
  expect(await mounted.get('nexus.photos').canClose()).toBe(true);
});

it('Photos keeps the favorites that another window added', async () => {
  stubImage();
  await system.vfs.writeFile(`${home}/Pictures/a.png`, new Blob(['x']), { createParents: true });
  await launch('nexus.photos');
  const star = async () => (await find('.nx-photos-thumb-card', 'a.png')).querySelector('.nx-photos-fav').click();
  await find('.nx-photos-thumb-card', 'a.png');
  const kv = system.kv('nexus.photos');
  await kv.set('favorites', ['/other.png']);
  await star();
  await vi.waitFor(async () => expect(await kv.get('favorites')).toEqual(['/other.png', `${home}/Pictures/a.png`]));
  await star();
  await vi.waitFor(async () => expect(await kv.get('favorites')).toEqual(['/other.png']));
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

describe('Music', () => {
  /** Media elements know the length of a song, or fail for a damaged one. */
  const songs = async (/** @type {string[]} */ ...names) => {
    for (const name of names)
      await system.vfs.writeFile(`${home}/Music/${name}`, new Blob([name]), { createParents: true });
  };
  const rows = () => [...document.querySelectorAll('.nx-music-row')].map((r) => r.textContent);

  it('shows the songs of the Music folder and their length at the start', async () => {
    vi.stubGlobal(
      'Audio',
      class extends EventTarget {
        duration = 65;
        set src(_url) {
          queueMicrotask(() => /** @type {any} */ (this).onloadedmetadata?.());
        }
      },
    );
    await songs('Anna - Eins.mp3', 'Zwei.opus', 'Notiz.txt');
    await launch('nexus.music');
    await vi.waitFor(() => expect(rows()).toHaveLength(2));
    await vi.waitFor(() => expect(rows().every((text) => text?.includes('1:05'))).toBe(true));
  });

  it('an imported song is there once and stays a favourite after a restart', async () => {
    await launch('nexus.music');
    const input = document.createElement('input');
    input.click = () => {};
    const create = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag, options) =>
      tag === 'input' ? input : create(tag, options),
    );
    (await find('.nx-music button', 'Import')).click();
    vi.mocked(document.createElement).mockRestore();
    Object.defineProperty(input, 'files', { value: [new File(['x'], 'Übung.mp3')] });
    await /** @type {any} */ (input).onchange();
    (await find('.nx-music button', 'Scan')).click();
    (await find('.nx-music-row button')).click();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(rows()).toHaveLength(1);

    for (const { id } of system.lifecycle.list()) await system.lifecycle.close(id, { force: true });
    mounted.clear();
    await launch('nexus.music');
    await find('.nx-music-row', 'Übung');
    (await find('.nx-music-nav-item', 'Favorites')).click();
    expect(rows()).toHaveLength(1);
  });

  it('keeps the playlists of another window, and puts a song into a playlist and out again', async () => {
    await songs('Eins.mp3');
    await launch('nexus.music');
    const kv = system.kv('nexus.music');
    const saved = () => kv.get('playlists');
    const row = await find('.nx-music-row', 'Eins');
    await kv.set('playlists', { favorites: ['/other.mp3'], party: ['/other.mp3'] }); // the other window
    row.querySelector('button').click();
    await vi.waitFor(async () => expect((await saved()).favorites).toHaveLength(2));
    expect((await saved()).party).toEqual(['/other.mp3']);

    const toggle = async () => {
      (await find('.nx-music-row button[title="Add to playlist"]')).click();
      (await find('[role=menuitemcheckbox]', 'Party')).click();
    };
    await toggle();
    await vi.waitFor(async () => expect((await saved()).party).toHaveLength(2));
    await toggle();
    await vi.waitFor(async () => expect((await saved()).party).toEqual(['/other.mp3']));

    dialog.prompt = async () => 'neu';
    await kv.set('playlists', { ...(await saved()), third: ['/x.mp3'] });
    (await find('.nx-music-nav-item', 'New Playlist')).click();
    await vi.waitFor(async () => expect(await saved()).toMatchObject({ neu: [], third: ['/x.mp3'] }));
  });

  it('keeps the volume and the equalizer after a restart', async () => {
    const { getSharedAudioEngine } = await import('../../src/apps/music/player.js');
    const engine = getSharedAudioEngine();
    await launch('nexus.music');
    const change = (/** @type {any} */ input, /** @type {string} */ value) => {
      input.value = value;
      for (const type of ['input', 'change']) input.dispatchEvent(new Event(type));
    };
    change(await find('.nx-music input[aria-label="Volume"]'), '0.3');
    (await find('.nx-music-nav-item', 'Equalizer')).click();
    change(await find('.nx-music-eq-gain[aria-label="32 Hz"]'), '7');
    const kv = system.kv('nexus.music');
    await vi.waitFor(async () => expect((await kv.get('sound'))?.eqGains[0]).toBe(7));

    for (const { id } of system.lifecycle.list()) await system.lifecycle.close(id, { force: true });
    mounted.clear();
    engine.setVolume(0.8); // a reload makes a new player
    engine.applyEqualizerPreset('flat');
    await launch('nexus.music');
    expect((await find('.nx-music input[aria-label="Volume"]')).value).toBe('0.3');
    expect([engine.volume, engine.eqGains[0]]).toEqual([0.3, 7]);
    engine.applyEqualizerPreset('flat');
  });

  it('the built-in favorites cannot be deleted', async () => {
    await launch('nexus.music');
    (await find('.nx-music-nav-item', 'Favorites')).click();
    await find('.nx-music button', 'Play All');
    expect([...document.querySelectorAll('.nx-music button')].some((b) => b.textContent === 'Delete')).toBe(false);
  });

  it('tells repeat all, repeat one and repeat off apart', async () => {
    await launch('nexus.music');
    const button = await find('.nx-music button[aria-label^="Repeat"]');
    const looks = [0, 1, 2].map(() => {
      const look = [
        button.getAttribute('aria-label'),
        button.title,
        button.textContent,
        button.getAttribute('aria-pressed'),
        button.style.color,
      ];
      button.click();
      return look;
    });
    expect(looks).toEqual([
      ['Repeat: all tracks', 'Repeat: all tracks', '', 'true', 'var(--accent)'],
      ['Repeat: this track', 'Repeat: this track', '1', 'true', 'var(--accent)'],
      ['Repeat: off', 'Repeat: off', '', 'false', 'var(--text-3)'],
    ]);
  });

  it('tells shuffle on and off apart', async () => {
    await launch('nexus.music');
    const button = await find('.nx-music button[aria-label^="Shuffle"]');
    const looks = [0, 1].map(() => {
      const look = [
        button.getAttribute('aria-label'),
        button.title,
        button.getAttribute('aria-pressed'),
        button.style.color,
      ];
      button.click();
      return look;
    });
    expect(looks).toEqual([
      ['Shuffle: off', 'Shuffle: off', 'false', 'var(--text-3)'],
      ['Shuffle: on', 'Shuffle: on', 'true', 'var(--accent)'],
    ]);
  });

  it('stops with a message when no song of the queue can be played', async () => {
    const { AudioEngine } = await import('../../src/apps/music/player.js');
    const onError = vi.fn();
    const engine = new AudioEngine({ onError });
    const track = (/** @type {string} */ id) => ({ id, title: id, artist: '', album: '', blob: new Blob(['x']) });
    engine.setQueue([track('a'), track('b')]);
    for (let i = 0; i < 5 && engine.queue.length; i++) {
      const at = engine.currentIndex;
      const plays = vi.spyOn(engine, 'playIndex');
      engine.audioEl?.dispatchEvent(new Event('error'));
      const moved = plays.mock.calls.length > 0;
      plays.mockRestore();
      if (!moved) return expect([at, i, onError.mock.calls.length]).toEqual([1, 1, 2]);
    }
    expect.unreachable('it tries again and again');
  });

  it('shuffle plays every song once, and equalizer settings made before the first song count', async () => {
    const { AudioEngine } = await import('../../src/apps/music/player.js');
    const queue = [...'abcdef'].map((id) => ({ id, title: id, artist: '', album: '', blob: new Blob(['x']) }));
    for (let run = 0; run < 20; run++) {
      const engine = new AudioEngine();
      engine.setShuffle(true);
      engine.setQueue(queue, 2);
      const heard = [engine.currentIndex];
      for (let i = 1; i < queue.length; i++) {
        engine.next();
        heard.push(engine.currentIndex);
      }
      expect(heard.toSorted()).toEqual([0, 1, 2, 3, 4, 5]);
    }
    const engine = new AudioEngine();
    engine.applyEqualizerPreset('rock');
    const node = () => ({ gain: { value: 0 }, frequency: {}, Q: {}, connect() {} });
    vi.stubGlobal(
      'AudioContext',
      class {
        createMediaElementSource = node;
        createBiquadFilter = node;
        createGain = node;
        createAnalyser = node;
      },
    );
    engine.setVolume(0.5);
    engine._initWebAudio();
    expect([engine.audioEl?.volume, engine.gainNode?.gain.value]).toEqual([1, 0.5]); // not 0.5 × 0.5
    expect(engine.eqFilters.map((f) => f.gain.value)).toEqual([4, 3, 1, -1, -2, -1, 2, 3, 4, 4]);
  });
});

describe('Video', () => {
  /** Chooses files of the computer in the file window that `button` opens. */
  async function choose(/** @type {HTMLElement} */ button, /** @type {File[]} */ ...files) {
    const input = document.createElement('input');
    input.click = () => {};
    const create = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag, options) =>
      tag === 'input' ? input : create(tag, options),
    );
    button.click();
    vi.mocked(document.createElement).mockRestore();
    Object.defineProperty(input, 'files', { value: files });
    await /** @type {any} */ (input).onchange();
  }
  const shown = async (/** @type {number} */ seconds) => {
    const video = await find('.nx-video-element');
    Object.defineProperty(video, 'currentTime', { value: seconds, writable: true, configurable: true });
    video.dispatchEvent(new Event('timeupdate'));
    const cue = await find('.nx-video-subtitle-cue');
    return cue.style.display === 'none' ? '' : cue.textContent;
  };

  it('an imported video is still there after a restart; other files get a message', async () => {
    await launch('nexus.video');
    dialog.alert = vi.fn(async () => {});
    await choose(
      await find('.nx-video button[title="Open local video file"]'),
      new File(['x'], 'Film.mkv'),
      new File(['x'], 'a.txt'),
    );
    expect(dialog.alert.mock.calls).toEqual([[expect.stringContaining('a.txt')]]);
    await find('.nx-video-playlist-item', 'Film.mkv');

    for (const { id } of system.lifecycle.list()) await system.lifecycle.close(id, { force: true });
    mounted.clear();
    await launch('nexus.video');
    await find('.nx-video-playlist-item', 'Film.mkv');
  });

  it('plays an imported video that cannot be saved, and says so', async () => {
    vi.spyOn(system.vfs, 'writeFile').mockRejectedValue(new Error('no space'));
    await launch('nexus.video');
    dialog.alert = vi.fn(async () => {});
    await choose(await find('.nx-video button[title="Open local video file"]'), new File(['x'], 'Film.mp4'));
    expect(dialog.alert).toHaveBeenCalledWith(expect.stringContaining('Film.mp4'));
    await find('.nx-video-playlist-item', 'Film.mp4');
  });

  it('Play asks for a video when there is none', async () => {
    await launch('nexus.video');
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockReturnValue();
    (await find('.nx-video button[aria-label="Play or pause"]')).click();
    expect(click).toHaveBeenCalled();
  });

  it('offers the screenshot only while a video shows a picture', async () => {
    await launch('nexus.video');
    const button = await find('.nx-video button[title^="Screenshot"]');
    expect(button.disabled).toBe(true);
    const video = await find('.nx-video-element');
    video.dispatchEvent(new Event('loadeddata')); // a file with sound only
    expect(button.disabled).toBe(true);
    Object.defineProperty(video, 'videoWidth', { value: 640 });
    video.dispatchEvent(new Event('loadeddata'));
    expect(button.disabled).toBe(false);
  });

  it('Play says again that a damaged video cannot be opened', async () => {
    await system.vfs.writeFile(`${home}/Videos/a.webm`, new Blob(['x']), { createParents: true });
    await launch('nexus.video');
    dialog.alert = vi.fn(async () => {});
    const video = await find('.nx-video-element');
    (await find('.nx-video-playlist-item', 'a.webm')).click();
    // A browser fires the error for each new address, and not for play().
    Object.defineProperty(video, 'error', { value: { code: 4 } });
    const fail = () => {
      video.dispatchEvent(new Event('error'));
    };
    Object.defineProperty(video, 'src', { set: fail });
    (await find('.nx-video button[aria-label="Play or pause"]')).click();
    await vi.waitFor(() => expect(dialog.alert).toHaveBeenCalledWith(expect.stringContaining('a.webm')));
  });

  it('lists the other videos when one cannot be read', async () => {
    for (const name of ['a.webm', 'b.webm'])
      await system.vfs.writeFile(`${home}/Videos/${name}`, new Blob(['x']), { createParents: true });
    const readFile = system.vfs.readFile.bind(system.vfs);
    vi.spyOn(system.vfs, 'readFile').mockImplementation((path, ...rest) =>
      path.endsWith('a.webm') ? Promise.reject(new Error('damaged')) : readFile(path, ...rest),
    );
    await launch('nexus.video');
    await find('.nx-video-playlist-item', 'b.webm');
  });

  it('keeps the positions that another window stored', async () => {
    for (const name of ['a.webm', 'b.webm'])
      await system.vfs.writeFile(`${home}/Videos/${name}`, new Blob(['x']), { createParents: true });
    await launch('nexus.video');
    const kv = system.kv('nexus.video');
    const positions = () => kv.get('positions');
    (await find('.nx-video-playlist-item', 'a.webm')).click();
    await kv.set('positions', { other: 40 });
    await shown(12);
    await vi.waitFor(async () => expect(Object.values(await positions())).toEqual([40, 12]));
    await shown(14); // not stored yet: the next video must not lose it
    (await find('.nx-video-playlist-item', 'b.webm')).click();
    await vi.waitFor(async () => expect(Object.values(await positions())).toEqual([40, 14]));
  });

  it.each([['opened from Files'], ['from the Videos folder']])('a reload keeps the chosen video: %s', async (start) => {
    const opened = start.includes('Files') ? `${home}/Documents/z.webm` : null;
    await system.vfs.writeFile(`${home}/Documents/z.webm`, new Blob(['x']), { createParents: true });
    await system.vfs.writeFile(`${home}/Videos/a.webm`, new Blob(['x']), { createParents: true });
    await launch('nexus.video', opened);
    await choose(await find('.nx-video button[title="Open local video file"]'), new File(['x'], 'b.webm'));
    (await find('.nx-video-playlist-item', 'b.webm')).click();

    const [{ id, args }] = system.lifecycle.list();
    const restoredState = structuredClone(system.lifecycle.appState(id)) ?? null;
    await system.lifecycle.close(id, { force: true });
    await system.lifecycle.launch('nexus.video', { ...args, restoredState });
    await find('.nx-video-playlist-item.is-active', 'b.webm');
    await find('.nx-video-playlist-item', opened ? 'z.webm' : 'a.webm');
  });

  it('reads Latin-1 subtitles, shows cues at the same time, and forgets them for the next video', async () => {
    for (const name of ['a.webm', 'b.webm'])
      await system.vfs.writeFile(`${home}/Videos/${name}`, new Blob(['x']), { createParents: true });
    await launch('nexus.video');
    const button = await find('.nx-video button[title^="Load Subtitles"]');
    const srt = '1\n00:00:01,000 --> 00:00:03,000\nGrüße\n\n2\n00:00:02,000 --> 00:00:04,000\nZwei';
    await choose(button, new File([Uint8Array.from(srt, (c) => c.charCodeAt(0))], 'a.srt'));
    expect([await shown(1.5), await shown(2.5), await shown(5)]).toEqual(['Grüße', 'Grüße\nZwei', '']);

    dialog.alert = vi.fn(async () => {});
    await choose(button, new File(['kein Untertitel'], 'b.srt'));
    expect(dialog.alert).toHaveBeenCalledWith(expect.stringContaining('b.srt'));
    expect(await shown(1.5)).toBe('Grüße');

    (await find('.nx-video-playlist-item', 'b.webm')).click();
    expect(await shown(1.5)).toBe('');
    (await find('.nx-video-element')).dispatchEvent(new Event('error'));
    expect(dialog.alert).toHaveBeenLastCalledWith(expect.stringContaining('b.webm'));
  });
});
