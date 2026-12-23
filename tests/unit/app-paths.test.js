// @vitest-environment jsdom
// Home folders are /home/<user>/Documents and /home/<user>/Pictures (ctx.fs.home). Apps that
// wrote to /home/documents/… failed: that folder does not exist.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bootAllApps, stubBrowserGaps } from '../helpers/all-apps.js';

const APPS = join(import.meta.dirname, '../../src/apps');

let system;
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await system?.stop();
  system = undefined;
  document.body.innerHTML = '';
});

describe('app file paths', () => {
  it('no app hard-codes a folder directly under /home', () => {
    const hits = [];
    for (const dir of readdirSync(APPS, { withFileTypes: true })) {
      if (!dir.isDirectory()) continue;
      for (const file of readdirSync(join(APPS, dir.name), { recursive: true })) {
        if (!String(file).endsWith('.js')) continue;
        const text = readFileSync(join(APPS, dir.name, String(file)), 'utf8');
        text.split('\n').forEach((line, i) => {
          if (/['"`]\/home\/(documents|pictures|music|videos|downloads|desktop)\b/i.test(line))
            hits.push(`${dir.name}/${file}:${i + 1}`);
        });
      }
    }
    expect(hits).toEqual([]);
  });

  it('Turing Machine saves its state to the Documents folder', { timeout: 20000 }, async () => {
    stubBrowserGaps();
    // The bare host has no file dialog: accept the suggested name in the Documents folder.
    ({ system } = await bootAllApps({
      onMount: (m, result, [, ctx]) => {
        ctx.dialog.saveFile = async ({ suggestedName }) => `${ctx.fs.home}/Documents/${suggestedName}`;
        return result;
      },
    }));
    await system.lifecycle.launch('nexus.turing');
    const save = await vi.waitFor(() => {
      const el = document.querySelector('button[title="Save State"]');
      if (!el) throw new Error('not mounted');
      return /** @type {HTMLButtonElement} */ (el);
    });
    save.click();
    await vi.waitFor(async () => {
      const files = await system.vfs.list(`${system.vfs.home}/Documents`);
      expect(files.map((f) => f.name).filter((n) => n.startsWith('turing_'))).toHaveLength(1);
    });
  });
});
