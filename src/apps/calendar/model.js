// @ts-check
// Calendar data model: RFC 5545 .ics import/export (VEVENT, RRULE, EXDATE, VALARM),
// recurrence expansion with single-instance / this-and-following exceptions,
// German public holidays by federal state (including Hesse / Easter-based),
// and natural-language quick event parsing.
import { formatLocalDate } from '../../ui/dates.js';
import { WINDOWS_ZONES } from './windows-zones.js';

/**
 * @typedef {object} CalendarRecurrence
 * @property {'daily' | 'weekly' | 'monthly' | 'yearly'} freq
 * @property {number} [interval]
 * @property {string[]} [byDay]  // ['MO','TU','WE','TH','FR','SA','SU'], or ['2TU','-1FR'] in a month
 * @property {number[]} [byMonthDay]  // days of a month, -1 is the last one
 * @property {number[]} [bySetPos]    // which of the days in a month that match, -1 is the last one
 * @property {string} [weekStart]     // 'SU'; without it, a week starts on Monday
 * @property {string} [until]    // YYYY-MM-DD
 * @property {number} [count]
 */

/**
 * @typedef {object} CalendarOverride
 * @property {string} [calendarId]
 * @property {string} [title]
 * @property {string} [location]
 * @property {string} [description]
 * @property {string} [startDate]
 * @property {string} [endDate]
 * @property {string} [startTime]
 * @property {string} [endTime]
 * @property {boolean} [allDay]
 * @property {number[]} [reminders]
 */

/**
 * @typedef {object} CalendarEvent
 * @property {string} id
 * @property {string} calendarId
 * @property {string} title
 * @property {string} location
 * @property {string} description
 * @property {boolean} allDay
 * @property {string} startDate        // YYYY-MM-DD
 * @property {string} endDate          // YYYY-MM-DD (inclusive)
 * @property {string} startTime        // HH:MM (when !allDay)
 * @property {string} endTime          // HH:MM (when !allDay)
 * @property {string} timeZone         // e.g. 'Europe/Berlin'
 * @property {string} [color]
 * @property {CalendarRecurrence | null} recurrence
 * @property {string[]} exdates        // YYYY-MM-DD dates excluded from recurrence
 * @property {Record<string, CalendarOverride>} overrides // keyed by original occurrence YYYY-MM-DD
 * @property {number[]} reminders      // minutes before start (e.g. [15, 60])
 * @property {number} createdAt
 * @property {number} updatedAt
 */

/**
 * @typedef {object} CalendarSource
 * @property {string} id
 * @property {string} name
 * @property {string} color
 * @property {boolean} visible
 */

/**
 * @typedef {object} ExpandedOccurrence
 * @property {string} occurrenceId     // `${event.id}@${occurrenceDate}`
 * @property {string} eventId
 * @property {string} occurrenceDate   // original recurrence date YYYY-MM-DD
 * @property {string} calendarId
 * @property {string} title
 * @property {string} location
 * @property {string} description
 * @property {boolean} allDay
 * @property {string} startDate
 * @property {string} endDate
 * @property {string} startTime
 * @property {string} endTime
 * @property {string} color
 * @property {boolean} isRecurring
 * @property {'event' | 'task' | 'holiday' | 'timetable'} kind
 * @property {number[]} [reminders]
 * @property {CalendarEvent} [rawEvent]
 */

const DAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

/**
 * Parses `YYYY-MM-DD` into a local Date at noon.
 * @param {string} dateStr
 * @returns {Date}
 */
export function parseLocalDate(dateStr) {
  const [y, m, d] = dateStr.split('-').map((n) => Number.parseInt(n, 10));
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
}

/**
 * Adds `days` to a Date.
 * @param {Date} d
 * @param {number} days
 * @returns {Date}
 */
export function addDays(d, days) {
  const next = new Date(d.getTime());
  next.setDate(next.getDate() + days);
  return next;
}

/** Moves `YYYY-MM-DD` by `days`. @param {string} date @param {number} days */
const shiftDate = (date, days) => formatLocalDate(addDays(parseLocalDate(date), days));

/** Days from one `YYYY-MM-DD` to another. @param {string} from @param {string} to */
const daysBetween = (from, to) =>
  Math.round((parseLocalDate(to).getTime() - parseLocalDate(from).getTime()) / 86400000);

/**
 * Minutes on the clock, without daylight saving time: the difference of two is the length that the user sees.
 * @param {string} date  YYYY-MM-DD
 * @param {string} time  HH:MM, also 24:00
 */
export function toClock(date, time) {
  const [y, m, d] = date.split('-').map(Number);
  const [hours, mins] = time.split(':').map(Number);
  return Date.UTC(y, m - 1, d, hours || 0, mins || 0) / 60000;
}

/** The date and the time of {@link toClock}. @param {number} mins @returns {[date: string, time: string]} */
export function fromClock(mins) {
  const iso = new Date(mins * 60000).toISOString();
  return [iso.slice(0, 10), iso.slice(11, 16)];
}

/**
 * Puts the end of an event after its start: 22:00-01:00 ends on the next day, and so does 24:00 (as 00:00).
 * @template {Pick<CalendarEvent, 'allDay' | 'startDate' | 'endDate' | 'startTime' | 'endTime'>} T
 * @param {T} event
 * @returns {T}
 */
export function withValidEnd(event) {
  const { allDay, startDate, startTime, endTime } = event;
  const endDate = event.endDate > startDate ? event.endDate : startDate;
  const end = toClock(endDate, endTime);
  if (allDay || Number.isNaN(end)) return { ...event, endDate };
  const [date, time] = fromClock(end < toClock(startDate, startTime) ? end + 1440 : end);
  return { ...event, endDate: date, endTime: time };
}

/** An event that ends at 00:00 is not on that day any more. @param {ExpandedOccurrence} occ @param {string} date */
export function occursOn(occ, date) {
  if (occ.startDate > date || occ.endDate < date) return false;
  return occ.allDay || occ.startDate === date || occ.endDate > date || occ.endTime !== '00:00';
}

/**
 * Returns the start of the week for `d`.
 * @param {Date} d
 * @param {number} weekStart  0 = Sunday, 1 = Monday
 * @returns {Date}
 */
export function startOfWeek(d, weekStart = 1) {
  const cur = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12, 0, 0, 0);
  const dow = cur.getDay();
  const diff = (dow - weekStart + 7) % 7;
  cur.setDate(cur.getDate() - diff);
  return cur;
}

/**
 * Computes the ISO 8601 week number for a Date.
 * @param {Date} d
 * @returns {number}
 */
export function getISOWeekNumber(d) {
  const target = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dayNum = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  return Math.ceil(((target.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}

/**
 * Computes Easter Sunday for a given year using the Anonymous Gregorian (Meeus/Jones/Butcher) algorithm.
 * @param {number} year
 * @returns {Date}
 */
export function computeEasterSunday(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day, 12, 0, 0, 0);
}

/**
 * Computes German public holidays for `year` and federal state (`stateCode`, default `'HE'` Hesse).
 * @param {number} year
 * @param {string} [stateCode='HE']
 * @returns {Array<{ date: string, titleDe: string, titleEn: string, stateCode: string }>}
 */
export function computeGermanHolidays(year, stateCode = 'HE') {
  const st = stateCode.toUpperCase();
  const easter = computeEasterSunday(year);
  /** @type {Array<{ date: string, titleDe: string, titleEn: string, stateCode: string }>} */
  const list = [];

  const push = (/** @type {string} */ date, /** @type {string} */ titleDe, /** @type {string} */ titleEn) => {
    list.push({ date, titleDe, titleEn, stateCode: st });
  };

  // Nationwide holidays (all 16 states)
  push(`${year}-01-01`, 'Neujahr', "New Year's Day");
  push(formatLocalDate(addDays(easter, -2)), 'Karfreitag', 'Good Friday');
  push(formatLocalDate(addDays(easter, 1)), 'Ostermontag', 'Easter Monday');
  push(`${year}-05-01`, 'Tag der Arbeit', 'Labour Day');
  push(formatLocalDate(addDays(easter, 39)), 'Christi Himmelfahrt', 'Ascension Day');
  push(formatLocalDate(addDays(easter, 50)), 'Pfingstmontag', 'Whit Monday');
  push(`${year}-10-03`, 'Tag der Deutschen Einheit', 'German Unity Day');
  push(`${year}-12-25`, '1. Weihnachtstag', 'Christmas Day');
  push(`${year}-12-26`, '2. Weihnachtstag', "St. Stephen's Day");

  // State-specific holidays
  if (['BW', 'BY', 'ST'].includes(st)) {
    push(`${year}-01-06`, 'Heilige Drei Könige', 'Epiphany');
  }
  if (['BE', 'MV'].includes(st)) {
    push(`${year}-03-08`, 'Internationaler Frauentag', "International Women's Day");
  }
  if (st === 'BB') {
    push(formatLocalDate(easter), 'Ostersonntag', 'Easter Sunday');
    push(formatLocalDate(addDays(easter, 49)), 'Pfingstsonntag', 'Whit Sunday');
  }
  if (['BW', 'BY', 'HE', 'NW', 'RP', 'SL'].includes(st)) {
    push(formatLocalDate(addDays(easter, 60)), 'Fronleichnam', 'Corpus Christi');
  }
  if (['BY', 'SL'].includes(st)) {
    push(`${year}-08-15`, 'Mariä Himmelfahrt', 'Assumption Day');
  }
  if (st === 'TH') {
    push(`${year}-09-20`, 'Weltkindertag', "World Children's Day");
  }
  if (['BB', 'HB', 'HH', 'MV', 'NI', 'SH', 'SN', 'ST', 'TH'].includes(st)) {
    push(`${year}-10-31`, 'Reformationstag', 'Reformation Day');
  }
  if (['BW', 'BY', 'NW', 'RP', 'SL'].includes(st)) {
    push(`${year}-11-01`, 'Allerheiligen', "All Saints' Day");
  }
  if (st === 'SN') {
    // Buß- und Bettag: Wednesday before Nov 23
    const nov22 = new Date(year, 10, 22, 12, 0, 0, 0);
    const dow = nov22.getDay();
    const diff = (dow - 3 + 7) % 7;
    push(formatLocalDate(addDays(nov22, -diff)), 'Buß- und Bettag', 'Repentance and Prayer Day');
  }

  return list.sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Whether `d` is on one of the weekdays (`TU` every, `2TU` the second of the month, `-1TU` the last) and days.
 * @param {Date} d
 * @param {CalendarRecurrence} rec
 */
function matchesDay(d, { byDay, byMonthDay }) {
  const left = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate() - d.getDate();
  const nth = ['', Math.ceil(d.getDate() / 7), -Math.floor(left / 7) - 1];
  return (
    (!byDay?.length || nth.some((n) => byDay.includes(`${n}${DAY_CODES[d.getDay()]}`))) &&
    (!byMonthDay?.length || byMonthDay.includes(d.getDate()) || byMonthDay.includes(-left - 1))
  );
}

/** Moves weekdays by `days`. @param {string[]} byDay @param {number} days */
const shiftByDay = (byDay, days) =>
  byDay.map((day) => day.slice(0, -2) + DAY_CODES[(DAY_CODES.indexOf(day.slice(-2)) + (days % 7) + 7) % 7]);

/**
 * The dates on which a recurring event starts, before `exdates` and `overrides`.
 * @param {CalendarEvent} ev
 * @param {Date} from       earlier dates may be left out
 * @param {string} toStr    YYYY-MM-DD
 * @returns {Generator<string>}
 */
function* recurrenceDates(ev, from, toStr) {
  const rec = /** @type {CalendarRecurrence} */ (ev.recurrence);
  const start = parseLocalDate(ev.startDate);
  const until = rec.until && rec.until < toStr ? rec.until : toStr;
  const last = parseLocalDate(until);
  const interval = Math.max(1, rec.interval || 1);
  const hasDays = Boolean(rec.byDay?.length || rec.byMonthDay?.length);
  const weekly = rec.freq === 'weekly';
  // Steps are days, or months for monthly and yearly events.
  const inMonths = rec.freq === 'monthly' || rec.freq === 'yearly';
  const step = interval * (weekly ? 7 : rec.freq === 'yearly' ? 12 : 1);
  const first = !hasDays
    ? start
    : inMonths
      ? new Date(start.getFullYear(), start.getMonth(), 1, 12)
      : weekly
        ? startOfWeek(start, DAY_CODES.indexOf(rec.weekStart ?? 'MO'))
        : start;
  const passed = inMonths
    ? (from.getFullYear() - first.getFullYear()) * 12 + from.getMonth() - first.getMonth()
    : Math.floor((from.getTime() - first.getTime()) / 86400000);

  let count = 0;
  // A count runs from the start; without one, the steps before `from` do not matter.
  for (let k = rec.count ? 0 : Math.max(0, Math.floor(passed / step) - 1); ; k++) {
    const base = inMonths
      ? new Date(first.getFullYear(), first.getMonth() + k * step, first.getDate(), 12)
      : addDays(first, k * step);
    if (!(base <= last)) return; // also ends on an invalid date
    if (inMonths && base.getDate() !== first.getDate()) continue; // RFC 5545: a month without this day is skipped
    const span = !hasDays ? 1 : inMonths ? 31 : weekly ? 7 : 1;
    const dates = Array.from({ length: span }, (_, i) => addDays(base, i))
      .filter((d) => (weekly || d.getMonth() === base.getMonth()) && matchesDay(d, rec))
      .filter((_, i, { length }) => !rec.bySetPos || rec.bySetPos.some((n) => n === i + 1 || n === i - length));
    for (const d of dates) {
      const date = formatLocalDate(d);
      if (date < ev.startDate) continue;
      if (date > until || (rec.count && count >= rec.count)) return;
      count++;
      yield date;
    }
  }
}

/**
 * Expands calendar events (including recurring rules, `exdates`, and `overrides`) within `[rangeStartStr, rangeEndStr]`.
 * @param {CalendarEvent[]} events
 * @param {string} rangeStartStr  YYYY-MM-DD
 * @param {string} rangeEndStr    YYYY-MM-DD
 * @param {Record<string, { color: string, visible: boolean }>} [calendarMap]
 * @returns {ExpandedOccurrence[]}
 */
export function expandEventsInRange(events, rangeStartStr, rangeEndStr, calendarMap = {}) {
  /** @type {ExpandedOccurrence[]} */
  const out = [];

  for (const ev of events) {
    const exdateSet = new Set(ev.exdates ?? []);
    const overrides = ev.overrides ?? {};

    const durationDays = Math.max(0, daysBetween(ev.startDate, ev.endDate || ev.startDate));

    const timesOf = (/** @type {string} */ date) => {
      const own = ev.recurrence ? (overrides[date] ?? {}) : {};
      const startDate = own.startDate ?? date;
      return withValidEnd({
        allDay: own.allDay ?? ev.allDay,
        startDate,
        endDate: own.endDate ?? shiftDate(startDate, durationDays),
        startTime: own.startTime ?? (ev.startTime || '09:00'),
        endTime: own.endTime ?? (ev.endTime || '10:00'),
      });
    };
    const inRange = (/** @type {string} */ date) => {
      const { startDate, endDate } = timesOf(date);
      return endDate >= rangeStartStr && startDate <= rangeEndStr;
    };
    /** @type {Iterable<string>} */
    let dates = [ev.startDate];
    if (ev.recurrence) {
      // An occurrence can be moved into the range from a date outside of it.
      const moved = Object.keys(overrides).filter(inRange).sort();
      const from = [shiftDate(rangeStartStr, -durationDays - 1), ...moved].sort()[0];
      const to = [rangeEndStr, ...moved].sort().at(-1) ?? rangeEndStr;
      dates = recurrenceDates(ev, parseLocalDate(from), to);
    }
    for (const date of dates) {
      if (exdateSet.has(date) || !inRange(date)) continue;
      const own = ev.recurrence ? (overrides[date] ?? {}) : {};
      const calendarId = own.calendarId ?? ev.calendarId;
      const calMeta = calendarMap[calendarId];
      if (calMeta && !calMeta.visible) continue;
      out.push({
        occurrenceId: `${ev.id}@${date}`,
        eventId: ev.id,
        occurrenceDate: date,
        calendarId,
        title: own.title ?? ev.title,
        location: own.location ?? ev.location,
        description: own.description ?? ev.description,
        ...timesOf(date),
        color: ev.color || calMeta?.color || 'cyan',
        reminders: own.reminders ?? ev.reminders ?? [],
        isRecurring: Boolean(ev.recurrence),
        kind: 'event',
        rawEvent: ev,
      });
    }
  }

  return out.sort((a, b) => {
    if (a.startDate !== b.startDate) return a.startDate.localeCompare(b.startDate);
    if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
    return a.startTime.localeCompare(b.startTime);
  });
}

/**
 * Columns for cards that overlap in time, so that none covers another: in input order, for each card its column
 * and how many columns share the width.
 * @param {{ start: number, end: number }[]} spans
 * @returns {{ column: number, columns: number }[]}
 */
export function sideBySide(spans) {
  const places = spans.map(() => ({ column: 0, columns: 1 }));
  /** The end of the last card in each column. @type {number[]} */
  let ends = [];
  /** @type {typeof places} */
  let group = [];
  const order = spans.map((_, i) => i).sort((a, b) => spans[a].start - spans[b].start || spans[b].end - spans[a].end);
  for (const i of order) {
    const { start, end } = spans[i];
    if (ends.every((last) => last <= start)) [ends, group] = [[], []];
    const free = ends.findIndex((last) => last <= start);
    places[i].column = free < 0 ? ends.length : free;
    ends[places[i].column] = end;
    group.push(places[i]);
    for (const place of group) place.columns = ends.length;
  }
  return places;
}

/**
 * The fields of `after` that differ from `before`.
 * @template {object} T
 * @param {Record<string, any>} before
 * @param {T} after
 * @returns {Partial<T>}
 */
export function changedFields(before, after) {
  return /** @type {Partial<T>} */ (
    Object.fromEntries(Object.entries(after).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(before[k])))
  );
}

/**
 * How a series with one date a month follows its occurrence from `from` to `to`: to the same day of the month, or
 * to the same weekday of it ("the second Tuesday"). Null for a rule that moves by days.
 * @param {CalendarRecurrence} rec
 * @param {string} from
 * @param {string} to
 */
function monthlyMove({ byDay, byMonthDay, bySetPos, ...rest }, from, to) {
  const isWeekday = byDay?.length === 1 && byDay[0].length > 2 && !byMonthDay && !bySetPos;
  if (
    (rest.freq !== 'monthly' && rest.freq !== 'yearly') ||
    (byDay?.length && !isWeekday && !byMonthDay && !bySetPos)
  ) {
    return null;
  }
  const target = parseLocalDate(to);
  const left = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate() - target.getDate();
  const nth = Math.ceil(target.getDate() / 7);
  // Not each month has a fifth one.
  const position = nth > 4 || (byDay?.[0].startsWith('-') && left < 7) ? -1 : nth;
  const day = isWeekday ? { byDay: [`${position}${DAY_CODES[target.getDay()]}`] } : { byMonthDay: [target.getDate()] };
  const old = parseLocalDate(from);
  const months = (target.getFullYear() - old.getFullYear()) * 12 + target.getMonth() - old.getMonth();
  return {
    recurrence: { ...rest, ...(isWeekday ? day : {}) },
    /** The new date of an occurrence; null in a month without the day. @param {string} date @param {number} [later] months */
    move(date, later = 0) {
      const at = parseLocalDate(date);
      const first = new Date(at.getFullYear(), at.getMonth() + months + later, 1, 12);
      const found = Array.from({ length: 31 }, (_, i) => addDays(first, i)).find(
        (d) => d.getMonth() === first.getMonth() && matchesDay(d, { ...rest, ...day }),
      );
      return found ? formatLocalDate(found) : null;
    },
  };
}

/**
 * Changes a whole series, seen from its occurrence on `occurrenceDate`: a new date for this one moves all
 * the others by as many days (or to the same day of their month), together with the exceptions.
 * @param {CalendarEvent} event
 * @param {string} occurrenceDate
 * @param {Partial<CalendarEvent>} patch
 * @returns {CalendarEvent}
 */
function editSeries(event, occurrenceDate, patch) {
  const { startDate, endDate, ...fields } = patch;
  const { [occurrenceDate]: own = {}, ...others } = event.overrides ?? {};
  const duration = daysBetween(event.startDate, event.endDate || event.startDate);
  const shownStart = own.startDate ?? occurrenceDate;
  const shownEnd = own.endDate ?? shiftDate(shownStart, duration);
  if (patch.recurrence === null) {
    const single = { ...event, ...own, startDate: shownStart, endDate: shownEnd, ...patch };
    return { ...single, exdates: [], overrides: {} };
  }

  const old = /** @type {CalendarRecurrence} */ (event.recurrence);
  const rule = patch.recurrence ?? old;
  const redated = startDate !== undefined || endDate !== undefined;
  const days = startDate ? daysBetween(occurrenceDate, startDate) : 0;
  if (startDate && days && ((rule.byMonthDay?.length ?? 0) > 1 || (rule.bySetPos?.length ?? 0) > 1)) {
    // "The 1st and the 15th" have no common way to move: only this occurrence gets the date.
    const dated = { ...own, startDate, endDate: endDate ?? shiftDate(startDate, daysBetween(shownStart, shownEnd)) };
    return editSeries({ ...event, overrides: { ...others, [occurrenceDate]: dated } }, occurrenceDate, fields);
  }
  const monthly = startDate && days && rule.freq === old.freq ? monthlyMove(rule, occurrenceDate, startDate) : null;
  // shortcut: two numbered weekdays (1MO,3MO; only from an import) move by days, wrong where the month begins between.
  const move = monthly?.move ?? ((/** @type {string} */ date) => shiftDate(date, days));
  let first = move(event.startDate);
  // The first month can be one without the new day.
  for (let k = 1; !first && k < 100; k++) {
    first = move(event.startDate, k * (rule.interval || 1) * (rule.freq === 'yearly' ? 12 : 1));
  }
  first ??= startDate ?? event.startDate;
  // The new values are for this occurrence too, also where it had its own.
  const kept = Object.entries(own).filter(([k]) => !(k in patch) && !(redated && /Date$/.test(k)));
  const overrides = Object.entries({
    ...others,
    ...(kept.length ? { [occurrenceDate]: Object.fromEntries(kept) } : {}),
  });
  const recurrence = { ...(monthly?.recurrence ?? rule) };
  if (recurrence.byDay && !monthly) recurrence.byDay = shiftByDay(recurrence.byDay, days);
  if (old.until && !patch.recurrence) {
    const dates = monthly ? [...recurrenceDates(event, parseLocalDate(event.startDate), old.until)] : [];
    recurrence.until = dates.map((date) => move(date)).findLast(Boolean) ?? shiftDate(old.until, days);
  }
  return {
    ...event,
    ...fields,
    startDate: first,
    endDate: shiftDate(first, redated ? daysBetween(startDate ?? shownStart, endDate ?? shownEnd) : duration),
    recurrence,
    exdates: (event.exdates ?? []).flatMap((date) => move(date) ?? []),
    overrides: Object.fromEntries(
      overrides.flatMap(([date, ov]) => {
        const to = move(date);
        if (!to) return [];
        const by = daysBetween(date, to);
        return [
          [
            to,
            {
              ...ov,
              ...(ov.startDate ? { startDate: shiftDate(ov.startDate, by) } : {}),
              ...(ov.endDate ? { endDate: shiftDate(ov.endDate, by) } : {}),
            },
          ],
        ];
      }),
    ),
  };
}

/**
 * Cuts a series in two: before `occurrenceDate`, and from it on. The first part is null when it would be empty.
 * @param {CalendarEvent} event
 * @param {string} occurrenceDate
 * @returns {{ before: CalendarEvent | null, after: CalendarEvent }}
 */
function splitSeries(event, occurrenceDate) {
  const { count, ...rule } = /** @type {CalendarRecurrence} */ (event.recurrence);
  const until = shiftDate(occurrenceDate, -1);
  const past = [...recurrenceDates(event, parseLocalDate(event.startDate), until)].length;
  const later = (/** @type {string} */ date) => date >= occurrenceDate;
  const changesWhere = (/** @type {(date: string) => boolean} */ test) => ({
    exdates: (event.exdates ?? []).filter(test),
    overrides: Object.fromEntries(Object.entries(event.overrides ?? {}).filter(([date]) => test(date))),
  });
  return {
    before: past ? { ...event, ...changesWhere((date) => !later(date)), recurrence: { ...rule, until } } : null,
    after: {
      ...event,
      startDate: occurrenceDate,
      endDate: shiftDate(occurrenceDate, daysBetween(event.startDate, event.endDate || event.startDate)),
      recurrence: count ? { ...rule, count: count - past } : rule,
      ...changesWhere(later),
    },
  };
}

/**
 * Applies a scoped edit to a recurring event:
 * - `'this'`: stores an override for `occurrenceDate` on `event.overrides[occurrenceDate]`
 * - `'following'`: ends `event` before `occurrenceDate` and returns the rest as a new event
 * - `'all'`: changes the series
 *
 * @param {CalendarEvent} event
 * @param {string} occurrenceDate
 * @param {Partial<CalendarEvent>} patch  only what changed for this occurrence
 * @param {'this' | 'following' | 'all'} scope
 * @returns {{ updated: CalendarEvent, created: CalendarEvent | null }}
 */
export function applyRecurringEdit(event, occurrenceDate, patch, scope) {
  const updatedAt = Date.now();
  if (!event.recurrence) return { updated: { ...event, ...patch, updatedAt }, created: null };

  if (scope === 'this') {
    // Not the repeat rule: that is one for the whole series.
    const { calendarId, title, location, description, startDate, endDate, startTime, endTime, allDay, reminders } =
      patch;
    const own = { calendarId, title, location, description, startDate, endDate, startTime, endTime, allDay, reminders };
    const overrides = { ...(event.overrides ?? {}) };
    overrides[occurrenceDate] = {
      ...(overrides[occurrenceDate] ?? {}),
      ...Object.fromEntries(Object.entries(own).filter(([, value]) => value !== undefined)),
    };
    return { updated: { ...event, overrides, updatedAt }, created: null };
  }

  const { before, after } = splitSeries(event, occurrenceDate);
  if (scope === 'all' || !before) {
    return { updated: { ...editSeries(event, occurrenceDate, patch), updatedAt }, created: null };
  }
  const created = editSeries(after, occurrenceDate, patch);
  return {
    updated: { ...before, updatedAt },
    created: { ...created, id: crypto.randomUUID(), createdAt: updatedAt, updatedAt },
  };
}

/**
 * Deletes a single occurrence or following occurrences of a recurring event.
 * @param {CalendarEvent} event
 * @param {string} occurrenceDate
 * @param {'this' | 'following'} scope
 * @returns {CalendarEvent | null}  null when no occurrence is left
 */
export function deleteRecurringOccurrence(event, occurrenceDate, scope) {
  const updatedAt = Date.now();
  if (scope === 'this' || !event.recurrence) {
    const exdates = Array.from(new Set([...(event.exdates ?? []), occurrenceDate]));
    return { ...event, exdates, updatedAt };
  }
  const { before } = splitSeries(event, occurrenceDate);
  return before && { ...before, updatedAt };
}

/**
 * Unescapes RFC 5545 text values.
 * @param {string} val
 * @returns {string}
 */
function unescapeICSText(val) {
  return val.replace(/\\([\\;,n])/gi, (_, c) => (c.toLowerCase() === 'n' ? '\n' : c));
}

/**
 * Escapes RFC 5545 text values.
 * @param {string} val
 * @returns {string}
 */
function escapeICSText(val) {
  return String(val ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

/**
 * The time on the clock of this computer for a time in another zone.
 * @param {number} clock  {@link toClock} in that zone
 * @param {string} timeZone
 * @returns {[date: string, time: string]}
 */
function toLocalClock(clock, timeZone) {
  /** @type {Intl.DateTimeFormatOptions} */
  const digits = { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' };
  const format = new Intl.DateTimeFormat('en', { ...digits, hourCycle: 'h23', timeZone });
  /** What the clock in the zone shows. @param {number} mins since 1970 */
  const shown = (mins) => {
    const part = Object.fromEntries(format.formatToParts(mins * 60000).map(({ type, value }) => [type, value]));
    return toClock(`${part.year}-${part.month}-${part.day}`, `${part.hour}:${part.minute}`);
  };
  let mins = clock;
  // Two steps: the first one can land on the other side of a clock change.
  for (let i = 0; i < 2; i++) mins += clock - shown(mins);
  const local = new Date(mins * 60000);
  return fromClock(toClock(formatLocalDate(local), `${local.getHours()}:${local.getMinutes()}`));
}

/**
 * Parses an RFC 5545 date or date-time (`20260515`, `20260515T143000` or `20260515T143000Z`) into local time.
 * @param {string} [raw]
 * @param {string} [tzid]
 * @returns {{ date: string, time: string, allDay: boolean, zone: string, zoneDate: string, unknownZone?: boolean } | null}
 *   null when damaged
 */
function parseICSDateTime(raw = '', tzid = '') {
  const m = raw
    .trim()
    .match(/^(\d{4})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])(?:T([01]\d|2[0-4])([0-5]\d)(?:\d\d)?(Z)?)?$/i);
  if (!m) return null;
  const zoneDate = `${m[1]}-${m[2]}-${m[3]}`;
  if (!m[4]) return { date: zoneDate, time: '09:00', allDay: true, zone: '', zoneDate };
  const zone = m[6] ? 'UTC' : (WINDOWS_ZONES[tzid] ?? tzid);
  const clock = toClock(zoneDate, `${m[4]}:${m[5]}`);
  let [date, time] = fromClock(clock);
  if (zone && zone !== Intl.DateTimeFormat().resolvedOptions().timeZone) {
    try {
      [date, time] = toLocalClock(clock, zone);
    } catch {
      // shortcut: a zone that the browser does not know counts as local time; its rules (VTIMEZONE) are not read.
      return { date, time, allDay: false, zone, zoneDate, unknownZone: true };
    }
  }
  return { date, time, allDay: false, zone, zoneDate };
}

/** Minutes of an RFC 5545 duration such as `-P1DT2H30M`, or null. @param {string} [raw] */
function parseICSDuration(raw = '') {
  const m = raw.trim().match(/^([+-]?)P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:\d+S)?)?$/i);
  if (!m) return null;
  const [weeks, days, hours, mins] = m.slice(2).map((n) => Number(n ?? 0));
  return (m[1] === '-' ? -1 : 1) * ((weeks * 7 + days) * 1440 + hours * 60 + mins);
}

/**
 * Parses an RRULE for an event that starts at `start`.
 * @param {string} raw
 * @param {NonNullable<ReturnType<typeof parseICSDateTime>>} start
 * @returns {CalendarRecurrence | null}  null for a rule that Calendar cannot follow: a wrong series is worse than one date
 */
function parseICSRule(raw, start) {
  /** @type {Record<string, string>} */
  const parts = Object.fromEntries(
    raw
      .toUpperCase()
      .split(';')
      .filter((part) => part.trim())
      .map((part) => part.trim().split('=')),
  );
  const { FREQ, INTERVAL, COUNT, UNTIL, WKST, BYMONTH, BYDAY, BYMONTHDAY, BYSETPOS, ...others } = parts;
  let freq = FREQ?.toLowerCase();
  if (freq !== 'daily' && freq !== 'weekly' && freq !== 'monthly' && freq !== 'yearly') return null;

  const list = (/** @type {string | undefined} */ value) => value?.split(',').map((part) => part.trim());
  const count = Number(COUNT);
  const until = parseICSDateTime(UNTIL);
  const inMonths = freq === 'monthly' || freq === 'yearly';
  const zoneShift = daysBetween(start.zoneDate, start.date);
  let byDay = list(BYDAY)?.map((day) => day.replace('+', ''));
  let byMonthDay = list(BYMONTHDAY)?.map(Number);
  let bySetPos = list(BYSETPOS)?.map(Number);
  // The day of the start is what a rule without BYMONTHDAY means.
  const isStartDay = !byDay && String(byMonthDay) === String(Number(start.zoneDate.slice(8)));
  if (isStartDay && (freq === 'monthly' || BYMONTH)) byMonthDay = undefined;
  // Outlook writes the second Tuesday as BYDAY=TU;BYSETPOS=2.
  if (byDay?.length === 1 && byDay[0].length === 2 && !byMonthDay && /^-?[1-5]$/.test(BYSETPOS ?? '')) {
    [byDay, bySetPos] = [[BYSETPOS + byDay[0]], undefined];
  }
  const isUnsupported =
    Object.keys(others).length ||
    (COUNT && !(count > 0)) ||
    (UNTIL && !until) ||
    byDay?.some((day) => !/^(-?[1-5])?(SU|MO|TU|WE|TH|FR|SA)$/.test(day)) ||
    [...(byMonthDay ?? []), ...(bySetPos ?? [])].some((n) => !Number.isInteger(n) || !n || Math.abs(n) > 31) ||
    ((byMonthDay || bySetPos) && (!inMonths || zoneShift)) ||
    (bySetPos && !byDay && !byMonthDay) ||
    (!inMonths && byDay?.some((day) => day.length > 2)) ||
    (BYMONTH && (freq !== 'yearly' || Number(BYMONTH) !== Number(start.zoneDate.slice(5, 7)))) ||
    // Without BYMONTH these count in the whole year; the first four of a weekday are the same as in its month.
    (freq === 'yearly' && !BYMONTH && (byMonthDay || bySetPos || byDay?.some((day) => !/[1-4]/.test(day))));
  if (isUnsupported) return null;

  const interval = Math.max(1, Number.parseInt(INTERVAL ?? '', 10) || 1);
  if (freq === 'daily' && byDay && interval === 1) freq = 'weekly';
  /** @type {CalendarRecurrence} */
  const rec = { freq };
  if (INTERVAL) rec.interval = interval;
  // The weekdays are those of the zone in the file.
  if (byDay) rec.byDay = shiftByDay(byDay, zoneShift);
  if (byMonthDay) rec.byMonthDay = byMonthDay;
  if (bySetPos) rec.bySetPos = bySetPos;
  if (WKST && WKST !== 'MO' && DAY_CODES.includes(WKST)) rec.weekStart = WKST;
  if (count > 0) rec.count = count;
  if (until) {
    // An occurrence that starts later on the last day is not in the series.
    const isTooLate = !until.allDay && !start.allDay && until.time < start.time;
    rec.until = isTooLate ? shiftDate(until.date, -1) : until.date;
  }
  return rec;
}

/**
 * What an import left out: a repeat rule, a damaged date, a cancelled event, an unknown time zone, a reminder.
 * @typedef {{ kind: 'rule' | 'date' | 'cancelled' | 'zone' | 'alarm', name: string }} ICSProblem
 */

/**
 * Builds an event from the properties of a VEVENT.
 * @param {ICSProperty[]} props
 * @param {string} calendarId
 * @param {ICSProblem[]} problems
 * @param {string} untitled
 * @returns {{ event: CalendarEvent, recurrenceDate: string | null, isCancelled: boolean, extra: CalendarEvent[] } | null}
 *   null without a valid start; `extra` are the dates of RDATE
 */
function buildICSEvent(props, calendarId, problems, untitled) {
  const find = (/** @type {string} */ name) => props.find((prop) => prop.name === name);
  const text = (/** @type {string} */ name) => unescapeICSText(find(name)?.value ?? '');
  const title = text('SUMMARY') || untitled;
  const report = (/** @type {ICSProblem['kind']} */ kind) => problems.push({ kind, name: title });
  /** @param {string} name */
  const datesOf = (name) =>
    props
      .filter((prop) => prop.name === name)
      .flatMap((prop) => prop.value.split(',').map((raw) => parseICSDateTime(raw, prop.tzid)))
      .filter((at) => (at?.unknownZone && report('zone'), at ?? void report('date')));
  const [start] = datesOf('DTSTART');
  if (!start && !find('DTSTART')) report('date');
  const [recurrenceId] = datesOf('RECURRENCE-ID');
  // Without its date, a changed occurrence would replace the whole series.
  if (!start || (find('RECURRENCE-ID') && !recurrenceId)) return null;
  const allDay = start.allDay || /;VALUE=DATE(;|$)/i.test(find('DTSTART')?.params ?? '');

  const [end] = datesOf('DTEND');
  const length = parseICSDuration(find('DURATION')?.value) ?? (allDay ? 1440 : 0);
  let [endDate, endTime] = end
    ? [end.date, end.time]
    : fromClock(toClock(start.date, start.time) + Math.max(0, length));
  // The end of an all-day event is the day after its last one.
  if (allDay) [endDate, endTime] = [shiftDate(endDate, -1), '10:00'];

  /** The date of the series for a date in the file. @param {NonNullable<ReturnType<typeof parseICSDateTime>>} at */
  const seriesDate = (at) =>
    at.zone === start.zone ? shiftDate(at.zoneDate, daysBetween(start.zoneDate, start.date)) : at.date;
  const recurrenceDate = recurrenceId ? seriesDate(recurrenceId) : null;

  const rules = recurrenceDate ? [] : props.filter((prop) => /^(RRULE|EXRULE)$/.test(prop.name));
  const recurrence = rules.length === 1 && rules[0].name === 'RRULE' ? parseICSRule(rules[0].value, start) : null;
  // shortcut: "this and all later ones" (Outlook) changes one occurrence only; split the series when files need it.
  const isRange = /;RANGE=/i.test(find('RECURRENCE-ID')?.params ?? '');
  if (isRange || (rules.length && !recurrence)) report('rule');

  /** Minutes before the start, or null. @param {ICSProperty} trigger */
  const minutesBefore = ({ value, params, tzid }) => {
    const duration = parseICSDuration(value);
    if (duration !== null) return /;RELATED=END/i.test(params) ? null : 0 - duration;
    const at = rules.length ? null : parseICSDateTime(value, tzid);
    return at && toClock(start.date, start.time) - toClock(at.date, at.time);
  };
  const alarms = props.filter((prop) => prop.name === 'TRIGGER').map(minutesBefore);
  const reminders = [...new Set(alarms.filter((mins) => mins !== null && mins >= 0))].map(Number);
  if (alarms.some((mins) => mins === null || mins < 0)) report('alarm');

  // Without a UID, the same event has the same id again: a second import must not double it.
  const uid = find('UID')?.value.trim() || `ics:${start.date}T${start.time}:${title}`;
  const now = Date.now();
  const event = withValidEnd({
    id: uid,
    calendarId: text('X-NEXUS-CALENDAR') || calendarId,
    title,
    location: text('LOCATION'),
    description: text('DESCRIPTION'),
    allDay,
    startDate: start.date,
    endDate,
    startTime: start.time,
    endTime,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Berlin',
    recurrence,
    exdates: datesOf('EXDATE').flatMap((at) => (at ? [seriesDate(at)] : [])),
    overrides: {},
    reminders,
    createdAt: now,
    updatedAt: now,
  });

  // An additional date is an event of its own: it follows no rule.
  const minutes = toClock(event.endDate, event.endTime) - toClock(event.startDate, event.startTime);
  /** @type {Map<string, CalendarEvent>} */
  const extra = new Map();
  for (const at of datesOf('RDATE')) {
    if (!at) continue;
    const { date } = at;
    const time = at.allDay ? event.startTime : at.time;
    const known = recurrence ? [...recurrenceDates(event, parseLocalDate(date), date)] : [event.startDate];
    if (event.exdates.includes(seriesDate(at)) || (time === event.startTime && known.includes(date))) continue;
    const [lastDate, lastTime] = fromClock(toClock(date, time) + minutes);
    const id = `${uid}@${date}${time === event.startTime ? '' : `T${time}`}`;
    const own = { id, startDate: date, startTime: time, endDate: lastDate, endTime: lastTime };
    extra.set(id, { ...event, ...own, recurrence: null, exdates: [], overrides: {} });
  }
  const isCancelled = text('STATUS').trim().toUpperCase() === 'CANCELLED';
  return { event, recurrenceDate, isCancelled, extra: [...extra.values()] };
}

/** @typedef {{ name: string, value: string, tzid: string, params: string }} ICSProperty */

/**
 * Parses an RFC 5545 `.ics` string into `CalendarEvent` objects (VEVENT, RRULE, EXDATE, RECURRENCE-ID, VALARM).
 * @param {string} icsText
 * @param {string} [defaultCalendarId='personal']
 * @param {ICSProblem[]} [problems]  gets what was left out
 * @param {string} [untitled]  the title of an event without one
 * @returns {CalendarEvent[]}
 */
export function parseICS(icsText, defaultCalendarId = 'personal', problems = [], untitled = 'Untitled') {
  // Unfold lines per RFC 5545 §3.1
  const lines = String(icsText ?? '')
    .replace(/\r?\n[ \t]/g, '')
    .split(/\r?\n/);

  /** @type {NonNullable<ReturnType<typeof buildICSEvent>>[]} */
  const found = [];
  /** @type {ICSProperty[] | null} */
  let props = null;
  /** The properties of the open VALARM. @type {ICSProperty[] | null} */
  let alarm = null;
  for (const line of lines) {
    // A parameter in quotes can contain a colon.
    const m = line.trim().match(/^([\w-]+)((?:;(?:"[^"]*"|[^":])*)?):(.*)$/);
    if (!m) continue;
    const name = m[1].toUpperCase();
    const component = m[3].trim().toUpperCase();
    if (name === 'BEGIN' && component === 'VEVENT') props = [];
    else if (name === 'END' && component === 'VEVENT') {
      const built = props && buildICSEvent(props, defaultCalendarId, problems, untitled);
      if (built) found.push(built);
      props = null;
    } else if (name === 'BEGIN' && component === 'VALARM') alarm = [];
    else if (name === 'END' && component === 'VALARM') {
      // Apple writes an alarm with the action NONE for "no reminder". An alarm has its own DESCRIPTION and DURATION.
      const isNone = alarm?.some((prop) => prop.name === 'ACTION' && prop.value.trim().toUpperCase() === 'NONE');
      if (!isNone) props?.push(...(alarm ?? []).filter((prop) => prop.name === 'TRIGGER'));
      alarm = null;
    } else if (name !== 'BEGIN' && name !== 'END') {
      const tzid = m[2].match(/;TZID=("[^"]*"|[^;]*)/i)?.[1].replaceAll('"', '') ?? '';
      (alarm ?? props)?.push({ name, value: m[3], tzid, params: m[2] });
    }
  }

  /** @type {Map<string, CalendarEvent>} */
  const events = new Map();
  /** @type {Set<string>} */
  const cancelled = new Set();
  for (const { event, recurrenceDate, isCancelled, extra } of found) {
    if (recurrenceDate) continue;
    if (isCancelled) {
      cancelled.add(event.id);
      problems.push({ kind: 'cancelled', name: event.title });
    } else for (const ev of [event, ...extra]) events.set(ev.id, ev);
  }
  for (const { event, recurrenceDate, isCancelled } of found) {
    if (!recurrenceDate || cancelled.has(event.id)) continue;
    const series = events.get(event.id);
    const ownId = `${event.id}@${recurrenceDate}`;
    if (!series?.recurrence || events.has(ownId)) {
      const id = !series?.recurrence && series?.startDate === recurrenceDate ? event.id : ownId;
      if (!isCancelled) events.set(id, { ...event, id });
      else if (!events.delete(id)) problems.push({ kind: 'cancelled', name: event.title });
      continue;
    }
    if (isCancelled) {
      series.exdates.push(recurrenceDate);
      continue;
    }
    const { calendarId, title, location, description, allDay, startDate, endDate, startTime, endTime, reminders } =
      event;
    const duration = daysBetween(series.startDate, series.endDate);
    series.overrides[recurrenceDate] = changedFields(
      { ...series, startDate: recurrenceDate, endDate: shiftDate(recurrenceDate, duration) },
      { calendarId, title, location, description, allDay, startDate, endDate, startTime, endTime, reminders },
    );
  }
  return [...events.values()];
}

/**
 * Formats a local date (`YYYY-MM-DD`) and time (`HH:MM`) as RFC 5545 token.
 * @param {string} dateStr
 * @param {string} [timeStr]
 * @param {boolean} [allDay]
 * @returns {string}
 */
function formatICSDateTime(dateStr, timeStr = '09:00', allDay = false) {
  const ymd = dateStr.replace(/-/g, '');
  if (allDay) return ymd;
  const hm = (timeStr || '09:00').replace(/:/g, '').padEnd(4, '0').slice(0, 4);
  return `${ymd}T${hm}00`;
}

/**
 * Folds a line after 75 octets (RFC 5545), never inside of a character.
 * @param {string} line
 */
function foldICSLine(line) {
  const encoder = new TextEncoder();
  let folded = '';
  let octets = 0;
  for (const char of line) {
    const { length } = encoder.encode(char);
    if (octets + length > 75) {
      folded += '\r\n ';
      octets = 1;
    }
    folded += char;
    octets += length;
  }
  return folded;
}

/**
 * Serializes `CalendarEvent[]` into an RFC 5545 `.ics` calendar string.
 * @param {CalendarEvent[]} events
 * @returns {string}
 */
export function serializeICS(events) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Nexus Arcade OS//Nexus Calendar 1.0//EN',
    'CALSCALE:GREGORIAN',
  ];

  // A changed occurrence is an event of its own with the UID of the series (RFC 5545, RECURRENCE-ID).
  const all = events.flatMap((event) => {
    const duration = daysBetween(event.startDate, event.endDate || event.startDate);
    const changed = Object.entries(event.recurrence ? (event.overrides ?? {}) : {})
      .filter(([date]) => !event.exdates?.includes(date))
      .map(([date, own]) => {
        const startDate = own.startDate ?? date;
        const endDate = shiftDate(startDate, duration);
        const recurrenceId = formatICSDateTime(date, event.startTime, event.allDay);
        const single = { ...event, startDate, endDate, ...own, recurrence: null, exdates: [] };
        return { ...single, recurrenceId: `RECURRENCE-ID${event.allDay ? ';VALUE=DATE' : ''}:${recurrenceId}` };
      });
    return [{ ...event, recurrenceId: '' }, ...changed];
  });
  for (const ev of all.map(withValidEnd)) {
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${ev.id}`);
    lines.push(`DTSTAMP:${new Date(ev.updatedAt || 0).toISOString().replace(/[-:]|\.\d+/g, '')}`);
    if (ev.recurrenceId) lines.push(ev.recurrenceId);
    lines.push(`X-NEXUS-CALENDAR:${escapeICSText(ev.calendarId)}`);
    lines.push(`SUMMARY:${escapeICSText(ev.title)}`);
    if (ev.description) lines.push(`DESCRIPTION:${escapeICSText(ev.description)}`);
    if (ev.location) lines.push(`LOCATION:${escapeICSText(ev.location)}`);

    if (ev.allDay) {
      lines.push(`DTSTART;VALUE=DATE:${formatICSDateTime(ev.startDate, '00:00', true)}`);
      const exclusiveEnd = formatLocalDate(addDays(parseLocalDate(ev.endDate || ev.startDate), 1));
      lines.push(`DTEND;VALUE=DATE:${formatICSDateTime(exclusiveEnd, '00:00', true)}`);
    } else {
      lines.push(`DTSTART:${formatICSDateTime(ev.startDate, ev.startTime, false)}`);
      lines.push(`DTEND:${formatICSDateTime(ev.endDate || ev.startDate, ev.endTime, false)}`);
    }

    if (ev.recurrence) {
      const rparts = [`FREQ=${ev.recurrence.freq.toUpperCase()}`];
      if (ev.recurrence.interval && ev.recurrence.interval > 1) {
        rparts.push(`INTERVAL=${ev.recurrence.interval}`);
      }
      // Without the month, a yearly rule would count its days in the whole year.
      if (ev.recurrence.freq === 'yearly' && (ev.recurrence.byDay?.length || ev.recurrence.byMonthDay)) {
        rparts.push(`BYMONTH=${Number(ev.startDate.slice(5, 7))}`);
      }
      if (ev.recurrence.byDay && ev.recurrence.byDay.length) {
        rparts.push(`BYDAY=${ev.recurrence.byDay.join(',')}`);
      }
      if (ev.recurrence.byMonthDay) rparts.push(`BYMONTHDAY=${ev.recurrence.byMonthDay.join(',')}`);
      if (ev.recurrence.bySetPos) rparts.push(`BYSETPOS=${ev.recurrence.bySetPos.join(',')}`);
      if (ev.recurrence.weekStart) rparts.push(`WKST=${ev.recurrence.weekStart}`);
      if (ev.recurrence.until) {
        rparts.push(`UNTIL=${formatICSDateTime(ev.recurrence.until, '23:59', ev.allDay)}`);
      } else if (ev.recurrence.count) {
        rparts.push(`COUNT=${ev.recurrence.count}`);
      }
      lines.push(`RRULE:${rparts.join(';')}`);
    }

    if (ev.exdates && ev.exdates.length) {
      const formattedEx = ev.exdates.map((d) =>
        ev.allDay ? formatICSDateTime(d, '00:00', true) : formatICSDateTime(d, ev.startTime, false),
      );
      lines.push(`EXDATE${ev.allDay ? ';VALUE=DATE' : ''}:${formattedEx.join(',')}`);
    }

    for (const remMin of ev.reminders ?? []) {
      lines.push('BEGIN:VALARM');
      lines.push('ACTION:DISPLAY');
      lines.push(`DESCRIPTION:${escapeICSText(ev.title)}`);
      lines.push(`TRIGGER:-PT${Math.max(0, remMin)}M`);
      lines.push('END:VALARM');
    }

    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return `${lines.map(foldICSLine).join('\r\n')}\r\n`;
}

/**
 * Natural-language quick add parser for calendar events in EN & DE.
 * Example: `"Lunch with Max tomorrow 12:30-13:30 @Mensa"` or `"Vorlesung morgen 14:00"`
 * @param {string} rawInput
 * @param {Date} [now]
 * @param {string} [untitled]  the title when the text has only a time
 */
export function parseEventQuickAdd(rawInput, now = new Date(), untitled = 'New event') {
  let working = String(rawInput ?? '').trim();
  let startDate = formatLocalDate(now);
  let startTime = '09:00';
  let endTime = '10:00';
  let allDay = false;
  let location = '';

  // Extract `@location` at end
  const locMatch = working.match(/\s+@([^@#]+)$/);
  if (locMatch) {
    location = locMatch[1].trim();
    working = working.slice(0, locMatch.index).trim();
  }

  // Time range `12:30-14:00` or single time `14:00` / `14 Uhr`
  const rangeMatch = working.match(/(?:^|\s)([01]?\d|2[0-3]):([0-5]\d)\s*-\s*([01]?\d|2[0-3]):([0-5]\d)(?=\s|$)/);
  if (rangeMatch) {
    startTime = `${rangeMatch[1].padStart(2, '0')}:${rangeMatch[2]}`;
    endTime = `${rangeMatch[3].padStart(2, '0')}:${rangeMatch[4]}`;
    working = working.replace(rangeMatch[0], ' ');
  } else {
    const timeMatch = working.match(/(?:^|\s)([01]?\d|2[0-3])(?::([0-5]\d))?\s*(?:uhr|h|am|pm)?(?=\s|$)/i);
    if (timeMatch && (timeMatch[2] !== undefined || /uhr|am|pm/i.test(timeMatch[0]))) {
      let hr = Number.parseInt(timeMatch[1], 10);
      const min = timeMatch[2] ? Number.parseInt(timeMatch[2], 10) : 0;
      if (/pm/i.test(timeMatch[0]) && hr < 12) hr += 12;
      startTime = `${String(hr).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
      endTime = `${String((hr + 1) % 24).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
      working = working.replace(timeMatch[0], ' ');
    }
  }

  // Relative date tokens
  const datePatterns = [
    { re: /(?:^|\s)(today|heute)(?=\s|$)/i, offset: 0 },
    { re: /(?:^|\s)(tomorrow|morgen)(?=\s|$)/i, offset: 1 },
    { re: /(?:^|\s)(übermorgen|day after tomorrow)(?=\s|$)/i, offset: 2 },
  ];
  for (const dp of datePatterns) {
    const m = working.match(dp.re);
    if (m) {
      startDate = formatLocalDate(addDays(now, dp.offset));
      working = working.replace(m[0], ' ');
      break;
    }
  }

  const weekdayMap = /** @type {Record<string, number>} */ ({
    sunday: 0,
    sonntag: 0,
    monday: 1,
    montag: 1,
    tuesday: 2,
    dienstag: 2,
    wednesday: 3,
    mittwoch: 3,
    thursday: 4,
    donnerstag: 4,
    friday: 5,
    freitag: 5,
    saturday: 6,
    samstag: 6,
  });
  const wdRe =
    /(?:^|\s)(sunday|sonntag|monday|montag|tuesday|dienstag|wednesday|mittwoch|thursday|donnerstag|friday|freitag|saturday|samstag)(?=\s|$)/i;
  const wdMatch = working.match(wdRe);
  if (wdMatch) {
    const targetDow = weekdayMap[wdMatch[1].toLowerCase()];
    const curDow = now.getDay();
    let delta = (targetDow - curDow + 7) % 7;
    if (delta === 0) delta = 7;
    startDate = formatLocalDate(addDays(now, delta));
    working = working.replace(wdMatch[0], ' ');
  }

  const isoMatch = working.match(/(?:^|\s)(\d{4}-\d{2}-\d{2})(?=\s|$)/);
  if (isoMatch) {
    startDate = isoMatch[1];
    working = working.replace(isoMatch[0], ' ');
  }

  const title = working.replace(/\s+/g, ' ').trim() || untitled;
  return withValidEnd({
    title,
    startDate,
    endDate: startDate,
    startTime,
    endTime,
    allDay,
    location,
  });
}
