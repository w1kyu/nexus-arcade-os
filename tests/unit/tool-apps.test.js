// @vitest-environment jsdom
// The tool apps (PDF, Code, Diff, the CS labs, the recorders …) must keep the work in their window
// and say when something fails.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bootAllApps, stubBrowserGaps } from '../helpers/all-apps.js';

let system;
/** What the newest window of an app got and returned. @type {Map<string, { host: HTMLElement, ctx: any, result: any }>} */
let mounted;
let dir;
beforeEach(async () => {
  stubBrowserGaps();
  mounted = new Map();
  ({ system } = await bootAllApps({
    onMount: (m, result, [host, ctx]) => (mounted.set(m.id, { host, ctx, result }), result),
  }));
  dir = `${system.vfs.home}/Documents`;
}, 20000);
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await system?.stop();
  document.body.innerHTML = '';
});

/** Starts an app and returns its window content, ctx, mount result and instance id. */
async function open(appId, args = {}) {
  const id = await system.lifecycle.launch(appId, args);
  return { id, .../** @type {any} */ (mounted.get(appId)) };
}

describe('PDF Tools', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'Image',
      class {
        naturalWidth = 40;
        naturalHeight = 30;
        set src(url) {
          const ok = atob(url.split(',')[1]) === 'image';
          queueMicrotask(() => /** @type {any} */ (this)[ok ? 'onload' : 'onerror']());
        }
      },
    );
  });
  const names = (state) => state.pages.map((p) => p.name);

  it('adds images in the given order, asks before it closes, and has the pages after a reload', async () => {
    const paths = [`${dir}/b.png`, `${dir}/a.png`];
    for (const path of paths) await system.vfs.writeFile(path, 'image');
    const { id, result } = await open('nexus.pdf', { paths });
    await vi.waitFor(() => expect(names(result.saveState())).toEqual(['b.png', 'a.png']));

    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    expect(await system.lifecycle.close(id)).toBe(false);
    const restoredState = structuredClone(result.saveState());
    await system.lifecycle.close(id, { force: true });
    const again = await open('nexus.pdf', { paths, restoredState });
    expect(names(again.result.saveState())).toEqual(['b.png', 'a.png']);
    expect(again.host.querySelectorAll('.nx-pdf-page-card')).toHaveLength(2);
  });

  it('says that a file is not an image', async () => {
    const alert = vi.fn();
    vi.stubGlobal('alert', alert);
    await system.vfs.writeFile(`${dir}/a.png`, 'no');
    await open('nexus.pdf', { path: `${dir}/a.png` });
    await vi.waitFor(() => expect(alert).toHaveBeenCalledWith(expect.stringContaining('“a.png” cannot be opened')));
  });
});
