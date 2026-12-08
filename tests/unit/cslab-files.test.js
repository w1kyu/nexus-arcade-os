// @vitest-environment jsdom
// Circuits and Arch Lab save and load their state through the file dialogs and ctx.fs. They
// called the VFS helpers with (ctx, name) instead of (fs, path), so Save and Load threw.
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

/** Boots the system and returns the ctx of the first mounted app, whose dialogs the test drives. */
async function boot() {
  stubBrowserGaps();
  /** @type {any} */
  let ctx;
  ({ system } = await bootAllApps({
    onMount(_manifest, result, args) {
      ctx ??= args[1];
      return result;
    },
  }));
  return { ctx: () => ctx };
}

/** @param {Element} root @param {string} text */
function button(root, text) {
  const found = [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === text);
  if (!found) throw new Error(`No button "${text}"`);
  return /** @type {HTMLButtonElement} */ (found);
}

describe('CS Lab files', () => {
  it('Circuits saves a circuit and loads it back', { timeout: 20000 }, async () => {
    const { ctx } = await boot();
    await system.lifecycle.launch('nexus.circuits');
    const root = await vi.waitFor(() => {
      const el = document.querySelector('.nx-circuits-svg');
      if (!el) throw new Error('not mounted');
      return /** @type {Element} */ (el.closest('.nx-circuits-app') ?? document.body);
    });
    const path = `${system.vfs.home}/Documents/half-adder.csstate`;
    ctx().dialog.saveFile = vi.fn(async () => path);
    ctx().dialog.openFile = vi.fn(async () => path);
    const gates = () => document.querySelectorAll('.nx-circuits-svg > g').length;
    const before = gates();
    expect(before).toBeGreaterThan(0);

    button(root, 'Save State').click();
    await vi.waitFor(async () => expect(await system.vfs.exists(path)).toBe(true));
    const saved = JSON.parse(await system.vfs.readText(path));
    expect(saved.components).toHaveLength(before);

    button(root, 'Clear').click();
    expect(gates()).toBe(0);
    button(root, 'Load State').click();
    await vi.waitFor(() => expect(gates()).toBe(before));
  });

  it('Arch Lab saves a program and loads it back', { timeout: 20000 }, async () => {
    const { ctx } = await boot();
    await system.lifecycle.launch('nexus.archlab');
    await vi.waitFor(() => expect(document.querySelector('.nx-archlab-header')).not.toBeNull());
    const app = /** @type {Element} */ (document.querySelector('.nx-archlab-header')?.parentElement);
    button(app, 'Nexus-8 CPU Simulator').click();
    const editor = /** @type {HTMLTextAreaElement} */ (app.querySelector('textarea'));
    const path = `${system.vfs.home}/Documents/program.csstate`;
    ctx().dialog.saveFile = vi.fn(async () => path);
    ctx().dialog.openFile = vi.fn(async () => path);

    editor.value = 'MOV A, 7\nHLT';
    button(app, 'Save State').click();
    await vi.waitFor(async () => expect(await system.vfs.exists(path)).toBe(true));
    expect(JSON.parse(await system.vfs.readText(path)).asmCode).toBe('MOV A, 7\nHLT');

    editor.value = '';
    button(app, 'Load State').click();
    await vi.waitFor(() => expect(editor.value).toBe('MOV A, 7\nHLT'));
  });

  it('a file that is not a saved circuit shows an error and keeps the circuit', { timeout: 20000 }, async () => {
    const { ctx } = await boot();
    await system.lifecycle.launch('nexus.circuits');
    await vi.waitFor(() => expect(document.querySelector('.nx-circuits-svg > g')).not.toBeNull());
    const path = `${system.vfs.home}/Documents/other.csstate`;
    await system.vfs.writeFile(path, '{"asmCode":"HLT"}');
    ctx().dialog.openFile = vi.fn(async () => path);
    const notify = vi.spyOn(system.notifications, 'notify');
    const before = document.querySelectorAll('.nx-circuits-svg > g').length;
    button(document.body, 'Load State').click();
    await vi.waitFor(() => expect(notify).toHaveBeenCalled());
    expect(notify.mock.calls[0][0].body).toBe('This file is not a saved circuit.');
    expect(document.querySelectorAll('.nx-circuits-svg > g').length).toBe(before);
  });
});
