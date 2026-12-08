// Reaction Trainer scores its time tests in milliseconds: the fastest time is the best, so the
// leaderboard (and Arcade's "best" from its first entry) must sort those modes ascending.
import { describe, expect, it } from 'vitest';
import { LOWER_IS_BETTER } from '../../src/apps/reaction/benchmarks.js';
import { GameScoreService } from '../../src/games/engine/scores.js';

function fakeCtx() {
  const store = new Map();
  const xp = [];
  return {
    xp,
    ctx: /** @type {any} */ ({
      storage: { kv: { get: async (k) => store.get(k), set: async (k, v) => store.set(k, v) } },
      achievements: { award: async (n) => xp.push(n), stat: async () => {}, unlock: async () => {} },
    }),
  };
}

describe('Reaction Trainer leaderboard', () => {
  it.each(['classic', 'aim', 'choice'])('keeps the fastest %s time as best', async (mode) => {
    const { ctx } = fakeCtx();
    const scores = new GameScoreService('nexus.reaction', ctx, { lowerIsBetter: LOWER_IS_BETTER });
    expect((await scores.submitScore(300, mode)).isNewHigh).toBe(true);
    const faster = await scores.submitScore(200, mode);
    expect(faster.isNewHigh).toBe(true);
    expect(faster.rank).toBe(1);
    const slower = await scores.submitScore(400, mode);
    expect(slower.isNewHigh).toBe(false);
    expect(slower.rank).toBe(3);
    expect((await scores.getLeaderboard(mode)).map((e) => e.score)).toEqual([200, 300, 400]);
    // A service without the option (Arcade's card) still reads the fastest time first.
    expect((await new GameScoreService('nexus.reaction', ctx).getLeaderboard(mode))[0].score).toBe(200);
  });

  it('keeps the highest level as best in the memory tests', async () => {
    const { ctx } = fakeCtx();
    const scores = new GameScoreService('nexus.reaction', ctx, { lowerIsBetter: LOWER_IS_BETTER });
    await scores.submitScore(5, 'sequence');
    expect((await scores.submitScore(9, 'sequence')).isNewHigh).toBe(true);
    expect((await scores.getLeaderboard('sequence')).map((e) => e.score)).toEqual([9, 5]);
  });

  it('does not give more XP for a slower time', async () => {
    const { ctx, xp } = fakeCtx();
    const scores = new GameScoreService('nexus.reaction', ctx, { lowerIsBetter: LOWER_IS_BETTER });
    await scores.submitScore(200, 'classic');
    await scores.submitScore(2000, 'classic');
    expect(xp[1]).toBeLessThanOrEqual(xp[0]);
  });
});
