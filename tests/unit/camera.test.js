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
    { kind: 'video', stop: vi.fn() },
    { kind: 'audio', stop: vi.fn() },
  ];
  return { tracks, getTracks: () => tracks };
}

/** getUserMedia calls wait until the test resolves them, like an open permission prompt. */
function stubMediaDevices() {
  /** @type {((stream: unknown) => void)[]} */
  const pending = [];
  vi.stubGlobal('navigator', {
    ...navigator,
    mediaDevices: {
      getUserMedia: () => new Promise((resolve) => pending.push(resolve)),
      enumerateDevices: async () => [{ kind: 'videoinput', deviceId: 'cam-1', label: 'Cam 1' }],
    },
  });
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  return pending;
}

describe('Camera', () => {
  it('stops a stream that arrives after the window closed', { timeout: 20000 }, async () => {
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

  it('stops the older stream when the device changes twice quickly', { timeout: 20000 }, async () => {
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
});
