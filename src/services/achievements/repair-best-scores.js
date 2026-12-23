// @ts-check
// Until version 1.1.1 the statistic `bestScore` was the sum of all records of a game. The score
// lists of the games are right, so the best score is taken from them, once per profile.

const KV = 'kv';
/** Modes measured in milliseconds: the lowest is the best, so they have no highest score. */
const TIMES = { 'nexus.reaction': ['classic', 'aim', 'choice'] };

/** @param {import('../storage/types.js').Database} db */
export function repairBestScores(db) {
  return db.transaction(KV, 'readwrite', async (tx) => {
    const done = { scope: 'system:xp', key: 'bestScoreRepaired', value: true };
    if (await tx.get(KV, [done.scope, done.key])) return;
    const stats = await tx.get(KV, ['system:xp', 'stats']);
    for (const [app, numbers] of Object.entries(stats?.value ?? {})) {
      if (numbers?.bestScore === undefined) continue;
      const lists = await tx.getAll(KV, { range: { lower: [app, 'highscores_'], upper: [app, 'highscores_\uffff'] } });
      if (!lists.length) continue; // deleted by the user: the right value is not known
      const times = /** @type {Record<string, string[]>} */ (TIMES)[app] ?? [];
      const scores = lists
        .filter((l) => Array.isArray(l.value) && !times.includes(l.key.replace('highscores_', '')))
        .flatMap((l) => l.value.map((/** @type {any} */ entry) => entry?.score))
        .filter(Number.isFinite);
      if (scores.length) numbers.bestScore = Math.max(...scores);
      else delete numbers.bestScore;
    }
    if (stats) await tx.put(KV, stats);
    await tx.put(KV, done);
  });
}
