// @vitest-environment jsdom
// Slideshow wallpaper: overlapping apply() calls (e.g. dragging the Dim slider) must leave one
// slideshow timer, and a slow image must not replace a newer one.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEventBus } from '../../src/kernel/bus.js';
import { createWallpaper } from '../../src/shell/desktop/wallpaper.js';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

function setup() {
  /** @type {Set<unknown>} */
  const intervals = new Set();
  const realSet = setInterval;
  const realClear = clearInterval;
  vi.stubGlobal('setInterval', (fn, ms) => {
    const id = realSet(fn, ms);
    intervals.add(id);
    return id;
  });
  vi.stubGlobal('clearInterval', (id) => {
    intervals.delete(id);
    realClear(id);
  });
  let urls = 0;
  /** @type {Set<string>} */
  const liveUrls = new Set();
  vi.stubGlobal('URL', {
    ...URL,
    createObjectURL: () => {
      const url = `blob:${++urls}`;
      liveUrls.add(url);
      return url;
    },
    revokeObjectURL: (url) => liveUrls.delete(url),
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(/** @type {any} */ ({ setTransform() {} }));
  const values = {
    wallpaper: 'slideshow',
    slideshowFolder: '/home/u/Pictures',
    slideshowMinutes: 5,
    wallpaperFit: 'fill',
    wallpaperDim: 0,
    wallpaperBlur: 0,
    batterySaver: false,
  };
  /** @type {((v: unknown, key: string) => void)[]} */
  const listeners = [];
  /** Image reads wait until the test resolves them. @type {{ path: string, resolve: (b: Blob) => void }[]} */
  const reads = [];
  const sys = {
    bus: createEventBus(),
    theme: { motion: 'full', token: () => '' },
    settings: {
      get: (_s, key) => values[key],
      onChange: (_s, _k, fn) => listeners.push(fn),
    },
    vfs: {
      list: async () => [
        { path: '/home/u/Pictures/a.png', mime: 'image/png' },
        { path: '/home/u/Pictures/b.png', mime: 'image/png' },
      ],
      readFile: (path) => new Promise((resolve) => reads.push({ path, resolve })),
    },
  };
  const layer = document.createElement('div');
  document.body.append(layer);
  const wallpaper = createWallpaper(/** @type {any} */ ({ system: () => sys, layers: { wallpaper: layer } }));
  /** @param {string} key @param {unknown} value */
  const set = (key, value) => {
    values[key] = value;
    for (const fn of listeners) fn(value, key);
  };
  return { wallpaper, intervals, liveUrls, reads, set, layer };
}

const settle = () => new Promise((r) => setTimeout(r, 20));
const blob = () => new Blob(['x'], { type: 'image/png' });

describe('slideshow wallpaper', () => {
  it('keeps one timer when the Dim slider moves during a slideshow', async () => {
    const { intervals, reads, set } = setup();
    await settle();
    for (const r of reads.splice(0)) r.resolve(blob());
    await settle();
    expect(intervals.size).toBe(1);
    // Dragging the Dim slider fires a burst of changes.
    for (const v of [0.1, 0.2, 0.3, 0.4]) set('wallpaperDim', v);
    await settle();
    for (const r of reads.splice(0)) r.resolve(blob());
    await settle();
    expect(intervals.size).toBe(1);
  });

  it('a slow image from an older apply does not replace the newer one', async () => {
    const { reads, set, layer, liveUrls } = setup();
    await settle();
    set('slideshowFolder', '/home/u/Other');
    await settle();
    expect(reads).toHaveLength(2);
    reads[1].resolve(blob()); // the newer apply's image arrives first
    await settle();
    const shown = /** @type {HTMLElement} */ (layer.querySelector('.nx-wp-image')).style.backgroundImage;
    reads[0].resolve(blob()); // the stale one arrives late
    await settle();
    expect(/** @type {HTMLElement} */ (layer.querySelector('.nx-wp-image')).style.backgroundImage).toBe(shown);
    expect(liveUrls.size).toBe(1);
  });
});
