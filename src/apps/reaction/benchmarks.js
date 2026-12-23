// @ts-check
// Human benchmark percentile benchmarks and statistical distributions

/** Tests scored in milliseconds, where the lowest score is the best. */
export const LOWER_IS_BETTER = ['classic', 'aim', 'choice'];

/**
 * Computes human population percentile (0 to 100) based on typical human cognitive data.
 * @param {'classic' | 'aim' | 'sequence' | 'number' | 'visual' | 'choice'} testType
 * @param {number} score Lower is better for time tests (classic, aim, choice), higher is better for memory tests
 * @returns {{ percentile: number, tier: string }} `tier` is a key of `tiers` in i18n/
 */
export function getBenchmarkPercentile(testType, score) {
  let percentile = 50;
  let tier = 'average';

  if (testType === 'classic' || testType === 'choice') {
    // Score in milliseconds (median ~250ms for classic, ~350ms for choice)
    const median = testType === 'classic' ? 250 : 350;
    const stdDev = testType === 'classic' ? 40 : 55;

    // Z-score where lower is better
    const z = (median - score) / stdDev;
    percentile = Math.max(1, Math.min(99, Math.round(50 + 50 * Math.tanh(z * 0.8))));

    if (score < median - 1.8 * stdDev) tier = 'godlike';
    else if (score < median - stdDev) tier = 'master';
    else if (score < median) tier = 'aboveAverage';
    else if (score < median + stdDev) tier = 'typical';
    else tier = 'developing';
  } else if (testType === 'aim') {
    // Score in ms per target (median ~450ms)
    const median = 450;
    const z = (median - score) / 70;
    percentile = Math.max(1, Math.min(99, Math.round(50 + 50 * Math.tanh(z * 0.8))));

    if (score < 340) tier = 'sharpshooter';
    else if (score < 400) tier = 'marksman';
    else if (score < 480) tier = 'average';
    else tier = 'developing';
  } else if (testType === 'sequence' || testType === 'visual') {
    // Score is level reached (median ~7-8)
    const median = 8;
    const z = (score - median) / 2.5;
    percentile = Math.max(1, Math.min(99, Math.round(50 + 50 * Math.tanh(z * 0.8))));

    if (score >= 14) tier = 'grandmaster';
    else if (score >= 11) tier = 'superior';
    else if (score >= 8) tier = 'average';
    else tier = 'developing';
  } else if (testType === 'number') {
    // Score is digits remembered (median ~7, Miller's Law 7±2)
    const median = 7;
    const z = (score - median) / 1.8;
    percentile = Math.max(1, Math.min(99, Math.round(50 + 50 * Math.tanh(z * 0.8))));

    if (score >= 11) tier = 'eidetic';
    else if (score >= 9) tier = 'excellent';
    else if (score >= 7) tier = 'average';
    else tier = 'developing';
  }

  return { percentile, tier };
}
