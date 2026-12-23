// @vitest-environment jsdom
// The app context is strict in dev and tests: a member that does not exist throws instead of
// reading as undefined. Nine media apps once wrote to `ctx.vfs` (it is `ctx.fs`), so nothing
// they saved ever reached the file system and no test noticed.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { STRICT_NAMESPACES } from '../../src/kernel/context.js';
import { bootAllApps, stubBrowserGaps } from '../helpers/all-apps.js';

let system;
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await system?.stop();
  system = undefined;
  document.body.innerHTML = '';
});

/** Boots the system and returns the ctx that 2048 gets at mount. */
async function realContext() {
  stubBrowserGaps();
  /** @type {any} */
  let ctx;
  ({ system } = await bootAllApps({
    onMount(_manifest, result, args) {
      ctx ??= args[1];
      return result;
    },
  }));
  await system.lifecycle.launch('nexus.2048');
  return ctx;
}

/** Every .js file under dir. */
function sources(dir) {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.js'))
    .map((f) => join(dir, f));
}

describe('strict app context', () => {
  it('throws on a member that does not exist and names it', { timeout: 20000 }, async () => {
    const ctx = await realContext();
    expect(() => ctx.vfs).toThrow(/ctx\.vfs does not exist/);
    expect(() => ctx.params).toThrow(/ctx\.params does not exist/);
    expect(() => ctx.fs.write).toThrow(/ctx\.fs\.write does not exist/);
    expect(() => ctx.i18n.lang).toThrow(/ctx\.i18n\.lang does not exist/);
    expect(typeof ctx.fs.home).toBe('string');
    expect(typeof ctx.fs.writeFile).toBe('function');
    // `await ctx` and JSON.stringify probe these; they must not throw.
    expect(ctx.then).toBeUndefined();
    expect(ctx.fs.then).toBeUndefined();
  });

  it('Camera saves a photo into Pictures', { timeout: 20000 }, async () => {
    const ctx = await realContext();
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) =>
      done(new Blob(['jpeg'], { type: 'image/jpeg' })),
    );
    // jsdom has no camera: without a stream and a picture Camera saves nothing.
    const track = { stop() {}, getSettings: () => ({}) };
    const stream = { getTracks: () => [track], getVideoTracks: () => [track] };
    const mediaDevices = { getUserMedia: async () => stream, enumerateDevices: async () => [] };
    vi.stubGlobal('navigator', { ...navigator, mediaDevices });
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    vi.spyOn(HTMLVideoElement.prototype, 'videoWidth', 'get').mockReturnValue(640);
    const id = await system.lifecycle.launch('nexus.camera');
    const shutter = /** @type {HTMLButtonElement} */ (document.querySelector('.nx-camera-shutter'));
    await vi.waitFor(() => expect(document.querySelector('.nx-camera video')).toHaveProperty('srcObject', stream));
    shutter.click();
    await vi.waitFor(async () => {
      const names = (await ctx.fs.list(`${ctx.fs.home}/Pictures`)).map((e) => e.name);
      expect(names.some((n) => /^Photo_.*\.jpg$/.test(n))).toBe(true);
    });
    await system.lifecycle.close(id, { force: true });
  });

  it('every ctx.<namespace>.<member> in app code exists', { timeout: 20000 }, async () => {
    const ctx = await realContext();
    const missing = [];
    const files = [...sources('src/apps'), ...sources('src/games')];
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      for (const m of text.matchAll(/\bctx\??\.(\w+)\??\.(\w+)/g)) {
        const [, ns, member] = m;
        if (!STRICT_NAMESPACES.includes(ns)) continue;
        try {
          if (!(member in ctx[ns])) missing.push(`${file}: ctx.${ns}.${member}`);
        } catch {
          missing.push(`${file}: ctx.${ns}.${member}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });
});
