// @vitest-environment jsdom
// A file from somewhere else must not run scripts when an app shows it.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateTocHtml } from '../../src/apps/write/model.js';
import { bootAllApps, stubBrowserGaps } from '../helpers/all-apps.js';

const EVIL = '<img src="x" onerror="window.pwned = 1">';

let system;
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await system?.stop();
  system = undefined;
  document.body.innerHTML = '';
});

describe('hostile files', () => {
  it('Write drops scripts but keeps the formatting', { timeout: 20000 }, async () => {
    stubBrowserGaps();
    ({ system } = await bootAllApps());
    const dir = `${system.vfs.home}/Documents`;
    const html = `<p style="color: red">text</p>${EVIL}<style>* { display: none }</style>`;
    const files = {
      'a.html': html,
      'a.md': `text\n\n${EVIL}`,
      'a.ndoc': JSON.stringify({ title: 'a', content: html }),
      'a.txt': `text ${EVIL}`,
    };
    for (const [name, data] of Object.entries(files)) {
      const path = `${dir}/${name}`;
      await system.vfs.writeFile(path, data);
      await system.lifecycle.launch('nexus.write', { path });
      const page = await vi.waitFor(() => {
        const el = document.querySelector('.nx-write-page');
        if (!el?.textContent?.includes('text')) throw new Error(`${name} not shown`);
        return /** @type {HTMLElement} */ (el);
      });
      expect(page.querySelector('[onerror], style'), name).toBeNull();
      if (name === 'a.ndoc') expect(page.querySelector('p')?.style.color).toBe('red');
      if (name === 'a.txt') expect(page.textContent).toContain(EVIL);
      for (const { id } of system.lifecycle.list()) await system.lifecycle.close(id, { force: true });
    }
  });

  it('Write escapes headings in the table of contents', () => {
    expect(generateTocHtml([{ id: 'h"1', level: 1, text: EVIL }])).not.toContain('<img');
  });

  it.each([
    [
      'Automata',
      'nexus.automata',
      {
        isDfa: true,
        alphabet: [],
        states: [{ id: 'q0', label: 'q0', x: 0, y: 0, isStart: true, isFinal: true }],
        transitions: [{ from: 'q0', to: 'q0', symbol: EVIL }],
      },
    ],
    ['Data Structures', 'nexus.datastructures', { type: 'stack', model: { items: [], size: EVIL } }],
  ])('%s escapes the text of a loaded state file', { timeout: 20000 }, async (_name, appId, data) => {
    stubBrowserGaps();
    ({ system } = await bootAllApps({
      onMount(_manifest, result, args) {
        args[1].dialog.openFile = async () => path;
        return result;
      },
    }));
    const path = `${system.vfs.home}/Documents/a.csstate`;
    await system.vfs.writeFile(path, JSON.stringify(data));
    await system.lifecycle.launch(appId);
    const load = await vi.waitFor(() => {
      const el = document.querySelector('button[title="Load State"]');
      if (!el) throw new Error('not mounted');
      return /** @type {HTMLButtonElement} */ (el);
    });
    load.click();
    await vi.waitFor(() => expect(document.body.innerHTML).toContain('onerror'));
    expect(document.querySelector('[onerror]')).toBeNull();
  });

  it('Arcade escapes the high scores of a restored backup', { timeout: 20000 }, async () => {
    stubBrowserGaps();
    ({ system } = await bootAllApps());
    const { GameScoreService } = await import('../../src/games/engine/scores.js');
    const key = new GameScoreService('nexus.snake')._key('classic');
    await system.kv('nexus.arcade').set(key, [{ score: EVIL }]);
    await system.lifecycle.launch('nexus.arcade');
    await vi.waitFor(() => expect(document.body.innerHTML).toContain('onerror'));
    expect(document.querySelector('[onerror]')).toBeNull();
  });
});
