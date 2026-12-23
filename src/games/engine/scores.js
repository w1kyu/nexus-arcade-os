// @ts-check
// High scores leaderboard, statistics, and achievement integration services

/**
 * @typedef {object} HighScoreEntry
 * @property {number} score
 * @property {string} name
 * @property {number} timestamp
 * @property {string} [mode]
 * @property {Record<string, any>} [details]
 */

/**
 * Runs `change`, which reads a record and writes it back, while no other game or browser tab changes it.
 * @template T
 * @param {string} name @param {() => Promise<T>} change @returns {Promise<T>}
 */
export function alone(name, change) {
  const locks = globalThis.navigator?.locks; // missing on a page without HTTPS
  return locks ? locks.request(`nexus-games:${name}`, change) : change();
}

export class GameScoreService {
  /**
   * @param {string} appId e.g. 'nexus.snake'
   * @param {import('../../kernel/types').AppContext} [ctx]
   * @param {object} [options]
   * @param {string[]} [options.lowerIsBetter] modes where the lowest score is best (times in ms)
   */
  constructor(appId, ctx, { lowerIsBetter = [] } = {}) {
    this.appId = appId;
    this.ctx = ctx;
    this.lowerIsBetter = new Set(lowerIsBetter);
  }

  /**
   * Returns storage key for mode
   * @param {string} [mode]
   */
  _key(mode = 'classic') {
    return `highscores_${mode}`;
  }

  /**
   * Gets top 10 scores for a given mode, best first (submitScore stores them in that order)
   * @param {string} [mode]
   * @returns {Promise<HighScoreEntry[]>}
   */
  async getLeaderboard(mode = 'classic') {
    const key = this._key(mode);
    let scores = null;
    if (this.ctx?.storage?.kv) {
      scores = await this.ctx.storage.kv.get(key);
    } else if (typeof localStorage !== 'undefined') {
      try {
        const item = localStorage.getItem(`${this.appId}:${key}`);
        scores = item ? JSON.parse(item) : null;
      } catch {
        scores = null;
      }
    }
    return Array.isArray(scores) ? scores : [];
  }

  /**
   * Adds a new score entry, keeps the top 10 sorted best first.
   * Returns { rank: number, isNewHigh: boolean } (rank is 1-indexed, or 0 if not in top 10).
   * @param {number} score
   * @param {string} [mode]
   * @param {object} [options]
   * @param {string} [options.name]
   * @param {Record<string, any>} [options.details]
   */
  async submitScore(score, mode = 'classic', { name = 'Player', details } = {}) {
    const lower = this.lowerIsBetter.has(mode);
    /** @param {HighScoreEntry} a @param {HighScoreEntry} b */
    const bestFirst = (a, b) => (lower ? a.score - b.score : b.score - a.score);
    const entry = {
      score,
      name,
      timestamp: Date.now(),
      mode,
      details,
    };
    const key = this._key(mode);
    const { best, top10 } = await alone(`${this.appId}:${key}`, async () => {
      // Sorting first also repairs a list stored in the wrong order by an older version.
      const list = (await this.getLeaderboard(mode)).sort(bestFirst);
      const best = list[0]?.score;
      const top10 = [...list, entry].sort(bestFirst).slice(0, 10);
      if (this.ctx?.storage?.kv) {
        await this.ctx.storage.kv.set(key, top10);
      } else if (typeof localStorage !== 'undefined') {
        try {
          localStorage.setItem(`${this.appId}:${key}`, JSON.stringify(top10));
        } catch {
          // Ignore quota
        }
      }
      return { best, top10 };
    });
    const isNewHigh = best === undefined ? score > 0 || lower : lower ? score < best : score > best;
    const rank = top10.indexOf(entry) + 1;

    // Update games played and best score stats (a time is no best score: the lowest one is best).
    // They come before the XP, whose event tells open views to show the new values.
    if (this.ctx?.achievements?.stat) {
      await this.ctx.achievements.stat('gamesPlayed', 1);
      if (isNewHigh && !lower) await this.ctx.achievements.best?.('bestScore', score);
    }

    // Award XP based on score (capped at 50 XP per run); a time earns the minimum, as slower is not better
    if (this.ctx?.achievements?.award) {
      const xpEarned = lower ? 5 : Math.min(50, Math.max(5, Math.floor(score / 50)));
      await this.ctx.achievements.award(xpEarned);
    }

    return { rank, isNewHigh, top10 };
  }

  /**
   * Records session time
   * @param {number} seconds
   */
  async recordTime(seconds) {
    if (this.ctx?.achievements?.stat) {
      await this.ctx.achievements.stat('totalPlaySeconds', Math.floor(seconds));
    }
  }

  /**
   * Unlocks an achievement
   * @param {string} id
   */
  async unlockAchievement(id) {
    if (this.ctx?.achievements?.unlock) {
      await this.ctx.achievements.unlock(id);
    }
  }

  /**
   * Updates progress on an achievement
   * @param {string} id
   * @param {number} value
   */
  async progressAchievement(id, value) {
    if (this.ctx?.achievements?.progress) {
      await this.ctx.achievements.progress(id, value);
    }
  }
}
