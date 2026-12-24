// @vitest-environment jsdom
// Camera asks for the camera when it opens. The browser prompt can stay open for a long time;
// if the window closes first, the stream that arrives later must be stopped at once.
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
function fakeStream() {
  const tracks = [
    { kind: 'video', stop: vi.fn(), getSettings: () => ({ deviceId: 'cam-1' }) },
    { kind: 'audio', stop: vi.fn(), getSettings: () => ({}) },
  ];
  return { tracks, getTracks: () => tracks, getVideoTracks: () => [tracks[0]] };
}

/** What the app asked for. @type {MediaStreamConstraints[]} */
const asked = [];

/** getUserMedia calls wait until the test resolves them, like an open permission prompt. */
function stubMediaDevices() {
  /** @type {((stream: unknown) => void)[]} */
  const pending = [];
  asked.length = 0;
  vi.stubGlobal('navigator', {
    ...navigator,
    mediaDevices: {
      getUserMedia: (constraints) => (asked.push(constraints), new Promise((resolve) => pending.push(resolve))),
      enumerateDevices: async () => [{ kind: 'videoinput', deviceId: 'cam-1', label: 'Cam 1' }],
    },
  });
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  return pending;
}

describe('Camera', () => {
  it('stops a stream that arrives after the window closed', async () => {
    stubBrowserGaps();
    const pending = stubMediaDevices();
    ({ system } = await bootAllApps());
    const id = await system.lifecycle.launch('nexus.camera');
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    await system.lifecycle.close(id, { force: true });

    const stream = fakeStream();
    pending[0](stream);
    await new Promise((r) => setTimeout(r, 10));
    for (const track of stream.tracks) expect(track.stop, track.kind).toHaveBeenCalled();
  });

  it('stops the older stream when the device changes twice quickly', async () => {
    stubBrowserGaps();
    const pending = stubMediaDevices();
    ({ system } = await bootAllApps());
    const id = await system.lifecycle.launch('nexus.camera');
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    const select = /** @type {HTMLSelectElement} */ (document.querySelector('.nx-camera-topbar select'));
    select.append(new Option('Cam 2', 'cam-2'));
    select.value = 'cam-2';
    select.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(pending).toHaveLength(2));

    const late = fakeStream();
    const current = fakeStream();
    pending[1](current);
    await new Promise((r) => setTimeout(r, 10));
    pending[0](late);
    await new Promise((r) => setTimeout(r, 10));
    for (const track of late.tracks) expect(track.stop, `late ${track.kind}`).toHaveBeenCalled();
    for (const track of current.tracks) expect(track.stop, `current ${track.kind}`).not.toHaveBeenCalled();

    await system.lifecycle.close(id, { force: true });
    for (const track of current.tracks) expect(track.stop, `current ${track.kind}`).toHaveBeenCalled();
  });

  it('asks for the microphone only for a video, and its preview is silent', { timeout: 20000 }, async () => {
    stubBrowserGaps();
    const pending = stubMediaDevices();
    ({ system } = await bootAllApps());
    await system.lifecycle.launch('nexus.camera');
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    expect(asked[0].audio).toBeUndefined();
    expect(/** @type {HTMLVideoElement} */ (document.querySelector('.nx-camera video')).muted).toBe(true);
    pending[0](fakeStream());
    await vi.waitFor(() => expect(document.querySelector('.nx-camera select option')?.textContent).toBe('Cam 1'));

    const click = (text) =>
      /** @type {HTMLElement} */ (
        [...document.querySelectorAll('.nx-camera button')].find((b) => b.textContent === text)
      );
    click('Video').click();
    /** @type {HTMLElement} */ (document.querySelector('.nx-camera-shutter')).click();
    expect(asked[1]).toEqual({ audio: true });
  });

  it('takes no picture of a camera that was unplugged, and says so', { timeout: 20000 }, async () => {
    stubBrowserGaps();
    const pending = stubMediaDevices();
    const clear = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(/** @type {any} */ ({ clearRect: clear }));
    vi.spyOn(HTMLVideoElement.prototype, 'videoWidth', 'get').mockReturnValue(0);
    /** @type {any} */
    let show;
    const onMount = (m, result, [, ctx]) => ((show = vi.spyOn(ctx.notifications, 'show')), result);
    ({ system } = await bootAllApps({ onMount }));
    await system.lifecycle.launch('nexus.camera');
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    const stream = fakeStream();
    pending[0](stream);
    await vi.waitFor(() => expect(document.querySelector('.nx-camera select option')?.textContent).toBe('Cam 1'));
    /** @type {any} */ (stream.tracks[0]).onended();
    expect(show).toHaveBeenCalledWith({ title: 'Camera', body: expect.stringContaining('No camera can be used') });
    expect(/** @type {HTMLVideoElement} */ (document.querySelector('.nx-camera video')).srcObject).toBeNull();
    expect(clear).toHaveBeenCalled();
    /** @type {HTMLElement} */ (document.querySelector('.nx-camera-shutter')).click();
    await vi.waitFor(() => expect(pending).toHaveLength(2)); // it asks for the camera again
  });

  it('says in the language of the user why there is no picture', { timeout: 20000 }, async () => {
    stubBrowserGaps();
    const denied = async () => {
      await new Promise((r) => setTimeout(r, 5));
      throw new DOMException('Permission denied', 'NotAllowedError');
    };
    vi.stubGlobal('navigator', { ...navigator, mediaDevices: { getUserMedia: denied } });
    /** @type {any} */
    let show;
    const onMount = (m, result, [, ctx]) => ((show = vi.spyOn(ctx.notifications, 'show')), result);
    ({ system } = await bootAllApps({ languages: ['de'], onMount }));
    await system.lifecycle.launch('nexus.camera');
    await vi.waitFor(() =>
      expect(show).toHaveBeenCalledWith({ title: 'Kamera', body: expect.stringContaining('Die Kamera ist gesperrt') }),
    );
  });
});
