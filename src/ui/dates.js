// @ts-check
// Calendar days for apps. "Today" is the user's day: toISOString() gives the UTC day, which in
// Germany is still yesterday until 1:00 (2:00 in summer).

/**
 * Formats a Date as local `YYYY-MM-DD`.
 * @param {Date} [d] now by default
 * @returns {string}
 */
export function formatLocalDate(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * A stored day (`YYYY-MM-DD`) as the user's language writes it; other text stays as it is.
 * @param {Pick<import('../kernel/types').I18n, 'date'>} i18n
 * @param {string} day
 */
export function showDay(i18n, day) {
  const date = new Date(`${day}T12:00:00`);
  return Number.isNaN(date.getTime()) ? day : i18n.date(date, { dateStyle: 'medium' });
}

/**
 * Local date and time for file names: `YYYY-MM-DDTHH-MM-SS`.
 * @param {Date} [d] now by default
 */
export function fileTimestamp(d = new Date()) {
  const time = [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0'));
  return `${formatLocalDate(d)}T${time.join('-')}`;
}

/**
 * Calls `fn` when a new day starts while the window is open. A suspended window gets the call after it resumes.
 * @param {Pick<import('../kernel/types').AppContext, 'timers'>} ctx
 * @param {(before: string) => void} fn  gets the day that ended
 */
export function onNewDay(ctx, fn) {
  let day = formatLocalDate();
  ctx.timers.setInterval(() => {
    const before = day;
    day = formatLocalDate();
    if (day !== before) fn(before);
  }, 5000);
}
