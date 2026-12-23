// @ts-check
// Events in the command palette.
/** @typedef {import('./model.js').CalendarEvent} CalendarEvent */

/** @type {import('../../kernel/types').SearchProvider} */
export default async function search(query, ctx) {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const eventsCol = /** @type {import('../../kernel/types').Collection<CalendarEvent>} */ (
    ctx.storage.collection('events')
  );
  const all = await eventsCol.all();
  return all
    .filter(
      (ev) =>
        ev.title.toLowerCase().includes(q) ||
        ev.location.toLowerCase().includes(q) ||
        ev.description.toLowerCase().includes(q),
    )
    .slice(0, 8)
    .map((ev) => ({
      id: `cal:${ev.id}`,
      title: ev.title,
      subtitle: `${ev.startDate} ${ev.allDay ? '' : ev.startTime}${ev.location ? ` · ${ev.location}` : ''}`,
      icon: 'calendar',
      run: () =>
        ctx.commands.execute('shell.launchApp', {
          appId: 'nexus.calendar',
          args: { focusDate: ev.startDate, selectEventId: ev.id },
        }),
    }));
}
