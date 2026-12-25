// @vitest-environment jsdom
// The Hub shows what the games recorded, also while it stays open.
import { afterEach, expect, it, vi } from 'vitest';
import { GameScoreService } from '../../src/games/engine/scores.js';
import { bootAllApps, stubBrowserGaps } from '../helpers/all-apps.js';

let system;
afterEach(async () => {
  await new Promise((r) => setTimeout(r, 200));
  vi.unstubAllGlobals();
  await system?.stop();
  document.body.innerHTML = '';
});

const card = (name) =>
  [...document.querySelectorAll('.nx-game-card')].find((c) => c.querySelector('.nx-card-name')?.textContent === name);
const numbers = (name) => [...(card(name)?.querySelectorAll('.nx-card-stats strong') ?? [])].map((e) => e.textContent);

it('Arcade Hub shows the best score, the games played and the level', { timeout: 20000 }, async () => {
  stubBrowserGaps();
  /** @type {Record<string, any>} */
  const ctxs = {};
  ({ system } = await bootAllApps({ onMount: (m, result, args) => ((ctxs[m.id] = args[1]), result) }));
  await system.lifecycle.launch('nexus.snake');
  const scores = new GameScoreService('nexus.snake', ctxs['nexus.snake']);
  await scores.submitScore(300, 'survival');
  await system.lifecycle.launch('nexus.arcade');
  await vi.waitFor(() => expect(numbers('Snake Evolution')).toEqual(['300', '1']));

  await scores.submitScore(5000, 'classic'); // 50 XP
  await scores.submitScore(20, 'classic');
  await scores.submitScore(5000, 'classic');
  await vi.waitFor(() => expect(numbers('Snake Evolution')).toEqual(['5000', '4']));
  expect(document.querySelector('.nx-profile-xp-text')?.textContent).toContain(
    String(system.achievements.level().current),
  );
  expect(document.querySelector('.nx-profile-level')?.textContent).toContain('2');
});
