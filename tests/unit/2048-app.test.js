// @vitest-environment jsdom
// The 2048 window adds the points of each move to its score display. moveBoard() reports them as
// `scoreGained`; reading another field made the score NaN after the first move.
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

describe('2048 window', () => {
  it('keeps a numeric score that grows by the merged tiles', { timeout: 20000 }, async () => {
    stubBrowserGaps();
    ({ system } = await bootAllApps());
    // The first merge unlocks an achievement; its writes must finish before afterEach closes the database.
    const unlocked = [];
    system.bus.on('achievement:unlocked', (e) => unlocked.push(e.id));
    await system.lifecycle.launch('nexus.2048');
    await vi.waitFor(() => expect(document.querySelector('.nx-2048-app .nx-val-score')).not.toBeNull());
    const scoreEl = /** @type {HTMLElement} */ (document.querySelector('.nx-2048-app .nx-val-score'));
    const values = () =>
      [...document.querySelectorAll('.nx-2048-app .nx-2048-cell')].map((c) => Number(c.textContent) || 0);

    let merged = false;
    for (let i = 0; i < 40 && !merged; i++) {
      const before = values().reduce((a, b) => a + b, 0);
      const tilesBefore = values().filter(Boolean).length;
      const scoreBefore = Number(scoreEl.textContent);
      const code = ['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown'][i % 4];
      window.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 0));
      expect(scoreEl.textContent, `after ${code}`).toMatch(/^\d+$/);
      // A move that changed the board spawns one tile; no more tiles than before means a merge.
      const tilesAfter = values().filter(Boolean).length;
      if (values().reduce((a, b) => a + b, 0) !== before && tilesAfter <= tilesBefore) {
        merged = true;
        expect(Number(scoreEl.textContent)).toBeGreaterThan(scoreBefore);
      }
    }
    expect(merged).toBe(true);
    await vi.waitFor(() => expect(unlocked).toContain('2048_first_merge'));
  });
});
