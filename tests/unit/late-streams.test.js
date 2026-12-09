// @vitest-environment jsdom
// Recorder and Screen Recorder ask for the microphone or the screen when Record is pressed. The
// browser prompt can stay open for a long time; if the window closes first, the stream that
// arrives later must be stopped at once (the same rule as Camera, see camera.test.js).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bootAllApps, stubBrowserGaps } from '../helpers/all-apps.js';

let system;
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await system?.stop();
  system = undefined;
  document.body.innerHTML = '';
});

/** A MediaStream stand-in whose tracks record stop(). */
function fakeStream(kinds = ['audio']) {
  const tracks = kinds.map((kind) => ({ kind, stop: vi.fn(), onended: null }));
  return {
    tracks,
    getTracks: () => tracks,
    getVideoTracks: () => tracks.filter((t) => t.kind === 'video'),
    getAudioTracks: () => tracks.filter((t) => t.kind === 'audio'),
  };
}

/** Each media request waits until the test resolves it, like an open permission prompt. */
function stubMediaDevices() {
  /** @type {{ kind: string, resolve: (stream: unknown) => void }[]} */
  const pending = [];
  const ask = (kind) => () => new Promise((resolve) => pending.push({ kind, resolve }));
  vi.stubGlobal('navigator', {
    ...navigator,
    mediaDevices: { getUserMedia: ask('mic'), getDisplayMedia: ask('screen') },
  });
  vi.stubGlobal(
    'MediaRecorder',
    class {
      static isTypeSupported = () => true;
      start() {}
      stop() {}
      pause() {}
      resume() {}
    },
  );
  vi.stubGlobal(
    'MediaStream',
    class {
      constructor() {}
    },
  );
  return pending;
}

const settle = () => new Promise((r) => setTimeout(r, 10));

describe('late media streams', () => {
  it('Recorder stops a microphone stream that arrives after the window closed', { timeout: 20000 }, async () => {
    stubBrowserGaps();
    const pending = stubMediaDevices();
    ({ system } = await bootAllApps());
    const id = await system.lifecycle.launch('nexus.recorder');
    /** @type {HTMLButtonElement} */ (document.querySelector('.nx-recorder-record')).click();
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    await system.lifecycle.close(id, { force: true });

    const stream = fakeStream();
    pending[0].resolve(stream);
    await settle();
    expect(stream.tracks[0].stop).toHaveBeenCalled();
  });

  it('Screen Recorder stops a screen stream that arrives after the window closed', { timeout: 20000 }, async () => {
    stubBrowserGaps();
    const pending = stubMediaDevices();
    ({ system } = await bootAllApps());
    const id = await system.lifecycle.launch('nexus.screenrecorder');
    /** @type {HTMLButtonElement} */ (document.querySelector('.nx-screenrecorder-toolbar .is-primary')).click();
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    await system.lifecycle.close(id, { force: true });

    const stream = fakeStream(['video', 'audio']);
    pending[0].resolve(stream);
    await settle();
    for (const track of stream.tracks) expect(track.stop, track.kind).toHaveBeenCalled();
  });

  it(
    'Screen Recorder stops both streams when the window closes during the microphone prompt',
    { timeout: 20000 },
    async () => {
      stubBrowserGaps();
      const pending = stubMediaDevices();
      ({ system } = await bootAllApps());
      const id = await system.lifecycle.launch('nexus.screenrecorder');
      const mic = /** @type {HTMLInputElement} */ (document.querySelector('.nx-screenrecorder-toolbar input'));
      mic.checked = true;
      mic.dispatchEvent(new Event('change'));
      /** @type {HTMLButtonElement} */ (document.querySelector('.nx-screenrecorder-toolbar .is-primary')).click();
      await vi.waitFor(() => expect(pending).toHaveLength(1));
      const screen = fakeStream(['video']);
      pending[0].resolve(screen);
      await vi.waitFor(() => expect(pending).toHaveLength(2));
      await system.lifecycle.close(id, { force: true });

      const micStream = fakeStream();
      pending[1].resolve(micStream);
      await settle();
      expect(screen.tracks[0].stop, 'screen').toHaveBeenCalled();
      expect(micStream.tracks[0].stop, 'mic').toHaveBeenCalled();
    },
  );

  it('Recorder and Screen Recorder stop their streams when the recorder cannot start', { timeout: 20000 }, async () => {
    stubBrowserGaps();
    const pending = stubMediaDevices();
    vi.stubGlobal(
      'MediaRecorder',
      class {
        static isTypeSupported = () => true;
        constructor() {
          throw new DOMException('unsupported', 'NotSupportedError');
        }
      },
    );
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    ({ system } = await bootAllApps());
    await system.lifecycle.launch('nexus.recorder');
    await system.lifecycle.launch('nexus.screenrecorder');
    /** @type {HTMLButtonElement} */ (document.querySelector('.nx-recorder-record')).click();
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    const mic = fakeStream();
    pending[0].resolve(mic);
    await settle();
    /** @type {HTMLButtonElement} */ (document.querySelector('.nx-screenrecorder-toolbar .is-primary')).click();
    await vi.waitFor(() => expect(pending).toHaveLength(2));
    const screen = fakeStream(['video', 'audio']);
    pending[1].resolve(screen);
    await settle();
    expect(mic.tracks[0].stop, 'mic').toHaveBeenCalled();
    for (const track of screen.tracks) expect(track.stop, track.kind).toHaveBeenCalled();
  });

  it('a second Record click while the prompt is open does not ask twice', { timeout: 20000 }, async () => {
    stubBrowserGaps();
    const pending = stubMediaDevices();
    ({ system } = await bootAllApps());
    await system.lifecycle.launch('nexus.recorder');
    await system.lifecycle.launch('nexus.screenrecorder');
    const rec = /** @type {HTMLButtonElement} */ (document.querySelector('.nx-recorder-record'));
    const screen = /** @type {HTMLButtonElement} */ (document.querySelector('.nx-screenrecorder-toolbar .is-primary'));
    rec.click();
    rec.click();
    screen.click();
    screen.click();
    await settle();
    expect(pending.map((p) => p.kind)).toEqual(['mic', 'screen']);
  });
});
