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

  async function openCamera() {
    stubBrowserGaps();
    const pending = stubMediaDevices();
    const start = vi.fn();
    const stop = vi.fn();
    /** @type {any[]} */
    const recorders = [];
    vi.stubGlobal('MediaStream', class {});
    vi.stubGlobal(
      'MediaRecorder',
      class {
        start = start;
        stop = stop; // the real stop event arrives later
        constructor() {
          recorders.push(this);
        }
      },
    );
    ({ system } = await bootAllApps());
    const id = await system.lifecycle.launch('nexus.camera');
    const camera = fakeStream();
    pending[0](camera);
    await vi.waitFor(() => expect(document.querySelector('.nx-camera select option')?.textContent).toBe('Cam 1'));
    const mode = (text) =>
      [...document.querySelectorAll('.nx-camera button')].find((b) => b.textContent === text).click();
    const shutter = document.querySelector('.nx-camera-shutter');
    const mic = { stop: vi.fn() };
    const grant = () => pending.at(-1)({ getTracks: () => [mic], getAudioTracks: () => [mic] });
    return { id, camera, mode, shutter, mic, grant, start, stop, recorders };
  }

  it.each(['Photo', 'Scan QR', 'close'])('releases the microphone immediately on %s', async (next) => {
    const { id, camera, mode, shutter, mic, grant, start, stop } = await openCamera();
    mode('Scan QR');
    mode('Photo');
    mode('Video');
    expect(asked).toHaveLength(1);
    shutter.click();
    grant();
    await vi.waitFor(() => expect(start).toHaveBeenCalledOnce());
    if (next === 'close') await system.lifecycle.close(id, { force: true });
    else mode(next);
    expect(stop).toHaveBeenCalledOnce();
    expect(mic.stop).toHaveBeenCalledOnce();
    expect(camera.tracks[0].stop).toHaveBeenCalledTimes(next === 'close' ? 1 : 0);
    expect(shutter.classList.contains('is-recording')).toBe(false);
  });

  it.each(['close', 'return to Video'])('discards a late microphone grant after %s', async (action) => {
    const { id, mode, shutter, grant, mic, start } = await openCamera();
    mode('Video');
    shutter.click();
    if (action === 'close') await system.lifecycle.close(id, { force: true });
    else {
      mode('Scan QR');
      mode('Video');
    }
    grant();
    await vi.waitFor(() => expect(mic.stop).toHaveBeenCalledOnce());
    expect(start).not.toHaveBeenCalled();
  });

  it('releases the microphone and the filter stream if recording cannot start', async () => {
    const { mode, shutter, grant, mic, start } = await openCamera();
    const filtered = fakeStream();
    document.querySelector('.nx-camera canvas').captureStream = () => filtered;
    const filter = document.querySelector('.nx-camera-topbar select[aria-label="Filter"]');
    filter.value = 'mirror';
    filter.dispatchEvent(new Event('change'));
    start.mockImplementation(() => {
      throw new DOMException('Unsupported');
    });
    mode('Video');
    shutter.click();
    grant();
    await vi.waitFor(() => expect(mic.stop).toHaveBeenCalledOnce());
    expect(filtered.tracks[0].stop).toHaveBeenCalledOnce();
    expect(filter.disabled).toBe(false);
  });

  it('keeps both clips when two recordings end in the same second', async () => {
    const { mode, shutter, grant, recorders } = await openCamera();
    mode('Video');
    for (const count of [1, 2]) {
      shutter.click();
      grant();
      await vi.waitFor(() => expect(recorders).toHaveLength(count));
      shutter.click();
    }
    recorders.forEach((r, i) => r.ondataavailable({ data: new Blob([`clip ${i}`], { type: 'video/webm' }) }));
    vi.useFakeTimers({ toFake: ['Date'] }); // the same time stamp for both
    await Promise.all(recorders.map((r) => r.onstop()));
    vi.useRealTimers();
    const clips = await system.vfs.list(`${system.vfs.home}/Videos`);
    expect(clips.filter((f) => f.name.startsWith('VideoClip_'))).toHaveLength(2);
  });

  it('updates the controls and accessible labels when the language changes', async () => {
    const { shutter } = await openCamera();
    await system.i18n.setLocale('de');
    expect(document.querySelector('.nx-camera select').getAttribute('aria-label')).toBe('Kamera');
    expect(document.querySelector('.nx-camera-toolbar').textContent).toContain('Foto');
    expect(document.querySelector('.nx-camera-topbar').textContent).toContain('Graustufen');
    expect(shutter.title).toBe('Aufnehmen');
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
