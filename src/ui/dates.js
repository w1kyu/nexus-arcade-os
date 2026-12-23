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
