// Two browser tabs of one profile share the XP, the statistics and the achievements: what is
// earned in one of them must not undo what is earned in the other.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createEventBus } from '../../src/kernel/bus.js';
import { createLogger } from '../../src/kernel/logger.js';
import { connectOsAchievements } from '../../src/kernel/os-achievements.js';
import { ACHIEVEMENTS_STORE_SCHEMA, createAchievements } from '../../src/services/achievements/achievements.js';
import { repairBestScores } from '../../src/services/achievements/repair-best-scores.js';
import { createKeyValue, KV_STORE_SCHEMA } from '../../src/services/storage/collections.js';
import { createIdbEngine } from '../../src/services/storage/engine-idb.js';

const GAME = 'nexus.snake';
const text = { en: 'x', de: 'x' };
let n = 0;
/** @type {any} */
let db;
beforeEach(async () => {
  db = await createIdbEngine().open(`tabs-${++n}`, { ...ACHIEVEMENTS_STORE_SCHEMA, ...KV_STORE_SCHEMA });
});

async function openTab() {
  const bus = createEventBus();
  const onUnlock = vi.fn();
  const kv = (scope) => createKeyValue({ db, scope, bus });
  const achievements = createAchievements({ db, bus, log: createLogger(), store: kv('system:xp'), onUnlock });
  achievements.register(GAME, [
    { id: 'first', title: text, description: text },
    { id: 'hundred', title: text, description: text, goal: 100 },
  ]);
  await achievements.load();
  return { bus, kv, achievements, onUnlock };
}
const twoTabs = () => Promise.all([openTab(), openTab()]);

describe('repairBestScores', () => {
  it('replaces added-up best scores by the best one of the score lists, once', async () => {
    const kv = (scope) => createKeyValue({ db, scope, bus: createEventBus() });
    const list = (...scores) => scores.map((score) => ({ score }));
    await kv(GAME).set('highscores_classic', list(300, 100));
    await kv(GAME).set('highscores_survival', list(500));
    await kv('nexus.reaction').set('highscores_classic', list(240, 310)); // times: the lowest is best
    await kv('nexus.typing').set('highscores_time', list(240));
    await kv('nexus.typing').set('highscores_words', 'damaged');
    await kv('system:xp').set('stats', {
      [GAME]: { bestScore: 900, gamesPlayed: 3 },
      'nexus.reaction': { bestScore: 550, gamesPlayed: 2 },
      'nexus.typing': { bestScore: 400 },
      'nexus.pong': { bestScore: 77 }, // its lists were deleted: nothing to compute from
    });
    await repairBestScores(db);
    const repaired = {
      [GAME]: { bestScore: 500, gamesPlayed: 3 },
      'nexus.reaction': { gamesPlayed: 2 },
      'nexus.typing': { bestScore: 240 },
      'nexus.pong': { bestScore: 77 },
    };
    expect(await kv('system:xp').get('stats')).toEqual(repaired);
    await kv(GAME).set('highscores_classic', list(1));
    await repairBestScores(db);
    expect(await kv('system:xp').get('stats')).toEqual(repaired);
  });
});

describe('achievements in two tabs', () => {
  it('keeps the XP and the statistics of both', async () => {
    const [a, b] = await twoTabs();
    await Promise.all([a, b, a, b].map((tab) => tab.achievements.award(GAME, 10)));
    await Promise.all([a, b, a, b].map((tab) => tab.achievements.stat(GAME, 'gamesPlayed')));
    const { achievements } = await openTab();
    expect(achievements.level().xp).toBe(40);
    expect(achievements.stats(GAME)).toEqual({ gamesPlayed: 4 });
  });

  it('keeps the best score of both, not their sum', async () => {
    const [a, b] = await twoTabs();
    await Promise.all([a.achievements.best(GAME, 'bestScore', 700), b.achievements.best(GAME, 'bestScore', 200)]);
    expect((await openTab()).achievements.stats(GAME)).toEqual({ bestScore: 700 });
  });

  it('unlocks and rewards an achievement once', async () => {
    const [a, b] = await twoTabs();
    expect((await Promise.all([a, b].map((t) => t.achievements.unlock(GAME, 'first')))).sort()).toEqual([false, true]);
    await Promise.all([a, b].map((t) => t.achievements.progress(GAME, 'hundred', 100)));
    expect(a.onUnlock.mock.calls.length + b.onUnlock.mock.calls.length).toBe(2);
    expect((await openTab()).achievements.level().xp).toBe(50);
  });

  it('never lowers progress', async () => {
    const [a, b] = await twoTabs();
    await Promise.all([a.achievements.progress(GAME, 'hundred', 60), b.achievements.progress(GAME, 'hundred', 20)]);
    expect((await a.achievements.list(GAME))[1].progress).toBe(60);
  });

  it('counts the apps opened in both', async () => {
    const [a, b] = await twoTabs();
    for (const tab of [a, b])
      connectOsAchievements({ bus: tab.bus, achievements: tab.achievements, kv: tab.kv('system:os-stats') });
    a.bus.emit('app:launched', { appId: 'nexus.notes' });
    b.bus.emit('app:launched', { appId: 'nexus.files' });
    await vi.waitFor(async () => {
      const { achievements } = await openTab();
      expect(achievements.stats('system')).toEqual({ appsLaunched: 2 });
    });
    expect(await a.kv('system:os-stats').get('openedApps')).toHaveLength(2);
  });
});
