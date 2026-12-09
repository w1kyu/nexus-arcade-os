// @vitest-environment jsdom
// Object URLs keep their blob in memory until they are revoked. Music, Recorder, Photos and the
// lock screen must release the ones they no longer show.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AudioEngine } from '../../src/apps/music/player.js';
import { avatar } from '../../src/shell/lock/lock.js';
import { bootAllApps, stubBrowserGaps } from '../helpers/all-apps.js';

let system;
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await system?.stop();
  system = undefined;
  document.body.innerHTML = '';
});

/** Counts object URLs that were created and not revoked. */
function trackUrls() {
  /** @type {Set<string>} */
  const live = new Set();
  let n = 0;
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
    const url = `blob:test/${++n}`;
    live.add(url);
    return url;
  });
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url) => void live.delete(url));
  return live;
}

const blob = () => new Blob(['x'], { type: 'audio/webm' });

describe('object URLs are revoked', () => {
  it('Music keeps one URL for the current track', async () => {
    const live = trackUrls();
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    const engine = new AudioEngine();
    engine._initWebAudio = () => {};
    engine.setQueue([
      { id: 'a', title: 'A', blob: blob() },
      { id: 'b', title: 'B', blob: blob() },
      { id: 'c', title: 'C', blob: blob() },
    ]);
    await engine.playIndex(0);
    await engine.playIndex(1);
    await engine.playIndex(2);
    expect(live.size).toBe(1);
  });

  it('Recorder releases the played recording on the next pick and on close', { timeout: 20000 }, async () => {
    stubBrowserGaps();
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    ({ system } = await bootAllApps());
    const dir = `${system.vfs.home}/Music/Recordings`;
    await system.vfs.writeFile(`${dir}/one.webm`, blob(), { createParents: true });
    await system.vfs.writeFile(`${dir}/two.webm`, blob(), { createParents: true });
    const live = trackUrls();
    const id = await system.lifecycle.launch('nexus.recorder');
    await vi.waitFor(() => expect(document.querySelectorAll('.nx-recorder-item')).toHaveLength(2));
    /** @type {HTMLElement} */ (document.querySelectorAll('.nx-recorder-item')[0]).click();
    /** @type {HTMLElement} */ (document.querySelectorAll('.nx-recorder-item')[1]).click();
    expect(live.size).toBe(1);
    await system.lifecycle.close(id, { force: true });
    expect(live.size).toBe(0);
  });

  it('Photos releases its URLs on close', { timeout: 20000 }, async () => {
    stubBrowserGaps();
    ({ system } = await bootAllApps());
    const dir = `${system.vfs.home}/Pictures`;
    await system.vfs.writeFile(`${dir}/a.png`, new Blob(['x'], { type: 'image/png' }), { createParents: true });
    const live = trackUrls();
    const id = await system.lifecycle.launch('nexus.photos');
    await vi.waitFor(() => expect(live.size).toBeGreaterThan(0));
    await system.lifecycle.close(id, { force: true });
    expect(live.size).toBe(0);
  });

  it('Video releases its playlist URLs on close', { timeout: 20000 }, async () => {
    stubBrowserGaps();
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
    ({ system } = await bootAllApps());
    const dir = `${system.vfs.home}/Videos`;
    await system.vfs.writeFile(`${dir}/a.webm`, new Blob(['x'], { type: 'video/webm' }), { createParents: true });
    const live = trackUrls();
    const id = await system.lifecycle.launch('nexus.video');
    await vi.waitFor(() => expect(live.size).toBeGreaterThan(0));
    await system.lifecycle.close(id, { force: true });
    expect(live.size).toBe(0);
  });

  it('the lock screen avatar releases its URL once the image loaded', () => {
    const live = trackUrls();
    const el = avatar(
      /** @type {any} */ ({ avatar: { kind: 'image', image: new Blob(['x'], { type: 'image/png' }) } }),
      96,
    );
    el.querySelector('img')?.dispatchEvent(new Event('load'));
    expect(live.size).toBe(0);
  });
});
