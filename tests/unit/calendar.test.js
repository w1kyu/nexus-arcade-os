// @ts-check
import { describe, expect, it } from 'vitest';
import { formatLocalDate } from '../../src/ui/dates.js';
import {
  applyRecurringEdit,
  computeEasterSunday,
  computeGermanHolidays,
  deleteRecurringOccurrence,
  expandEventsInRange,
  occursOn,
  parseEventQuickAdd,
  parseICS,
  serializeICS,
  toClock,
} from '../../src/apps/calendar/model.js';

/** A repeating event. @param {object} [changes] @returns {import('../../src/apps/calendar/model.js').CalendarEvent} */
const series = (changes) => ({
  id: 's',
  calendarId: 'personal',
  title: 'Series',
  location: '',
  description: '',
  allDay: false,
  startDate: '2026-05-04',
  endDate: '2026-05-04',
  startTime: '10:00',
  endTime: '11:00',
  timeZone: 'Europe/Berlin',
  recurrence: { freq: 'weekly', interval: 1 },
  exdates: [],
  overrides: {},
  reminders: [],
  createdAt: 1,
  updatedAt: 1,
  ...changes,
});

describe('Calendar model', () => {
  it('computes Easter Sunday and German / Hesse public holidays accurately', () => {
    const easter2026 = computeEasterSunday(2026);
    expect(formatLocalDate(easter2026)).toBe('2026-04-05');

    const heHolidays = computeGermanHolidays(2026, 'HE');
    const byDate = Object.fromEntries(heHolidays.map((h) => [h.date, h]));
    expect(byDate['2026-01-01']?.titleDe).toBe('Neujahr');
    expect(byDate['2026-04-03']?.titleDe).toBe('Karfreitag');
    expect(byDate['2026-04-06']?.titleDe).toBe('Ostermontag');
    expect(byDate['2026-05-14']?.titleDe).toBe('Christi Himmelfahrt');
    expect(byDate['2026-05-25']?.titleDe).toBe('Pfingstmontag');
    // Hesse includes Corpus Christi (Fronleichnam = Easter + 60 days = 2026-06-04)
    expect(byDate['2026-06-04']?.titleDe).toBe('Fronleichnam');
    expect(byDate['2026-10-03']?.titleDe).toBe('Tag der Deutschen Einheit');
  });

  it('round-trips RFC 5545 .ics with VEVENT, RRULE, EXDATE, and VALARM', () => {
    const icsInput = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'UID:lecture-101',
      'SUMMARY:Operating Systems Lecture\\, Room B',
      'LOCATION:Hörsaal H1',
      'DESCRIPTION:Processes & Threads\\nBring laptop',
      'DTSTART:20260406T100000',
      'DTEND:20260406T113000',
      'RRULE:FREQ=WEEKLY;INTERVAL=1;COUNT=4',
      'EXDATE:20260413T100000',
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      'TRIGGER:-PT15M',
      'END:VALARM',
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      'TRIGGER:-PT1H',
      'END:VALARM',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');

    const parsed = parseICS(icsInput, 'uni');
    expect(parsed).toHaveLength(1);
    const ev = parsed[0];
    expect(ev.id).toBe('lecture-101');
    expect(ev.title).toBe('Operating Systems Lecture, Room B');
    expect(ev.location).toBe('Hörsaal H1');
    expect(ev.description).toBe('Processes & Threads\nBring laptop');
    expect(ev.startDate).toBe('2026-04-06');
    expect(ev.startTime).toBe('10:00');
    expect(ev.endTime).toBe('11:30');
    expect(ev.recurrence).toEqual({ freq: 'weekly', interval: 1, count: 4 });
    expect(ev.exdates).toEqual(['2026-04-13']);
    expect(ev.reminders).toEqual([15, 60]);

    // Expand occurrences across April 2026: 4 weekly occurrences minus 2026-04-13 = 3
    const occurrences = expandEventsInRange(parsed, '2026-04-01', '2026-04-30');
    expect(occurrences.map((o) => o.startDate)).toEqual(['2026-04-06', '2026-04-20', '2026-04-27']);

    // Serialize back to ICS and re-parse
    const serialized = serializeICS(parsed);
    expect(serialized).toContain('RRULE:FREQ=WEEKLY;COUNT=4');
    expect(serialized).toContain('EXDATE:20260413T100000');
    expect(serialized).toContain('TRIGGER:-PT15M');
    const reparsed = parseICS(serialized, 'uni');
    expect(reparsed[0].title).toBe('Operating Systems Lecture, Room B');
    expect(reparsed[0].exdates).toEqual(['2026-04-13']);
  });

  it('supports single-instance overrides ("this") and splitting series ("following")', () => {
    /** @type {import('../../src/apps/calendar/model.js').CalendarEvent} */
    const baseEvent = {
      id: 'standup-1',
      calendarId: 'work',
      title: 'Team Standup',
      location: 'Room 1',
      description: '',
      allDay: false,
      startDate: '2026-05-01',
      endDate: '2026-05-01',
      startTime: '09:00',
      endTime: '09:30',
      timeZone: 'Europe/Berlin',
      recurrence: { freq: 'daily', interval: 1, count: 4 },
      exdates: [],
      overrides: {},
      reminders: [10],
      createdAt: 1,
      updatedAt: 1,
    };

    // Edit only 2026-05-02
    const { updated: afterThis } = applyRecurringEdit(
      baseEvent,
      '2026-05-02',
      { title: 'Special Standup', startTime: '10:00' },
      'this',
    );
    const expanded1 = expandEventsInRange([afterThis], '2026-05-01', '2026-05-04');
    expect(expanded1.map((o) => `${o.startDate}:${o.title}@${o.startTime}`)).toEqual([
      '2026-05-01:Team Standup@09:00',
      '2026-05-02:Special Standup@10:00',
      '2026-05-03:Team Standup@09:00',
      '2026-05-04:Team Standup@09:00',
    ]);

    // Edit "this and following" from 2026-05-03
    const { updated: firstHalf, created: secondHalf } = applyRecurringEdit(
      afterThis,
      '2026-05-03',
      { title: 'Moved Standup', startTime: '11:00' },
      'following',
    );
    expect(secondHalf).not.toBeNull();
    const expanded2 = expandEventsInRange([firstHalf, /** @type {any} */ (secondHalf)], '2026-05-01', '2026-05-04');
    expect(expanded2.map((o) => `${o.startDate}:${o.title}@${o.startTime}`)).toEqual([
      '2026-05-01:Team Standup@09:00',
      '2026-05-02:Special Standup@10:00',
      '2026-05-03:Moved Standup@11:00',
      '2026-05-04:Moved Standup@11:00',
    ]);

    // Delete single occurrence
    const afterDelete = deleteRecurringOccurrence(firstHalf, '2026-05-01', 'this');
    const expanded3 = expandEventsInRange([afterDelete], '2026-05-01', '2026-05-04');
    expect(expanded3.map((o) => o.startDate)).toEqual(['2026-05-02']);
  });

  it('parses natural-language quick add in EN and DE', () => {
    const ref = new Date(2026, 4, 11, 9, 0, 0); // Mon 2026-05-11
    const en = parseEventQuickAdd('Lunch with Max Friday 12:30-13:30 @Mensa', ref);
    expect(en.title).toBe('Lunch with Max');
    expect(en.startDate).toBe('2026-05-15');
    expect(en.startTime).toBe('12:30');
    expect(en.endTime).toBe('13:30');
    expect(en.location).toBe('Mensa');

    const de = parseEventQuickAdd('Zahnarzt morgen 15 Uhr @Praxis Mitte', ref);
    expect(de.title).toBe('Zahnarzt');
    expect(de.startDate).toBe('2026-05-12');
    expect(de.startTime).toBe('15:00');
    expect(de.location).toBe('Praxis Mitte');
  });

  it('shows a repeating event also years after its start, and counts from the start', () => {
    const dates = (recurrence, from, to, startDate = '2020-01-01') =>
      expandEventsInRange([series({ startDate, endDate: startDate, recurrence })], from, to).map((o) => o.startDate);
    const daily = { freq: 'daily', interval: 1 };
    expect(dates(daily, '2026-12-23', '2026-12-25')).toEqual(['2026-12-23', '2026-12-24', '2026-12-25']);
    expect(dates({ freq: 'daily', interval: 3 }, '2026-12-20', '2026-12-26')).toEqual(['2026-12-22', '2026-12-25']);
    expect(dates({ freq: 'weekly' }, '2045-01-01', '2045-01-14')).toEqual(['2045-01-04', '2045-01-11']);
    expect(dates({ ...daily, count: 2000 }, '2025-06-22', '2025-07-01')).toEqual(['2025-06-22']);
    expect(dates({ ...daily, until: '2026-12-23' }, '2026-12-22', '2026-12-30')).toEqual(['2026-12-22', '2026-12-23']);
    // Every second week, from a Wednesday on: Mondays and Wednesdays, the weeks start on Monday.
    const biweekly = { freq: 'weekly', interval: 2, byDay: ['MO', 'WE', 'SU'] };
    expect(dates(biweekly, '2026-01-01', '2026-01-31', '2026-01-07')).toEqual([
      '2026-01-07',
      '2026-01-11',
      '2026-01-19',
      '2026-01-21',
      '2026-01-25',
    ]);
  });

  it('skips the months and years that do not have the day', () => {
    const dates = (freq, startDate, to) =>
      expandEventsInRange([series({ startDate, endDate: startDate, recurrence: { freq } })], startDate, to).map(
        (o) => o.startDate,
      );
    expect(dates('monthly', '2026-01-31', '2026-08-31')).toEqual([
      '2026-01-31',
      '2026-03-31',
      '2026-05-31',
      '2026-07-31',
      '2026-08-31',
    ]);
    expect(dates('yearly', '2024-02-29', '2032-12-31')).toEqual(['2024-02-29', '2028-02-29', '2032-02-29']);
  });

  /** What a user sees between two dates, for example `2026-05-04 10:00 Series`. */
  const seen = (events, from = '2026-05-01', to = '2026-06-30') =>
    expandEventsInRange(events.filter(Boolean), from, to).map((o) => `${o.startDate} ${o.startTime} ${o.title}`);

  it('changes all occurrences from a later one and keeps the earlier ones and the exceptions', () => {
    const event = series({
      recurrence: { freq: 'weekly', interval: 1, byDay: ['MO'], count: 5 },
      exdates: ['2026-05-11'],
      overrides: { '2026-05-18': { title: 'Guest' }, '2026-05-25': { title: 'Holiday', startTime: '08:00' } },
    });
    // Monday 25 May becomes Tuesday 26 May, at 12:00.
    const patch = { startDate: '2026-05-26', endDate: '2026-05-26', startTime: '12:00' };
    expect(seen([applyRecurringEdit(event, '2026-05-25', patch, 'all').updated])).toEqual([
      '2026-05-05 12:00 Series',
      '2026-05-19 12:00 Guest',
      '2026-05-26 12:00 Holiday',
      '2026-06-02 12:00 Series',
    ]);
    const once = applyRecurringEdit(event, '2026-05-25', { recurrence: null }, 'all').updated;
    expect(seen([once])).toEqual(['2026-05-25 08:00 Holiday']);
  });

  it('splits a series and keeps its count, later exceptions and length', () => {
    const event = series({
      endDate: '2026-05-05',
      recurrence: { freq: 'weekly', interval: 1, count: 6 },
      exdates: ['2026-05-25'],
      overrides: { '2026-06-01': { title: 'Guest' } },
    });
    const { updated, created } = applyRecurringEdit(event, '2026-05-18', { startTime: '12:00' }, 'following');
    expect(seen([updated])).toEqual(['2026-05-04 10:00 Series', '2026-05-11 10:00 Series']);
    expect(seen([created])).toEqual(['2026-05-18 12:00 Series', '2026-06-01 12:00 Guest', '2026-06-08 12:00 Series']);
    expect(created?.endDate).toBe('2026-05-19');

    const rest = deleteRecurringOccurrence(event, '2026-05-18', 'following');
    expect(seen([rest])).toEqual(['2026-05-04 10:00 Series', '2026-05-11 10:00 Series']);
    // UNTIL and COUNT must not be in one rule (RFC 5545).
    expect([updated, rest].map((e) => e?.recurrence?.count)).toEqual([undefined, undefined]);
    expect(deleteRecurringOccurrence(event, '2026-05-04', 'following')).toBeNull();
  });

  it('shows an occurrence that was moved into the visible dates from outside', () => {
    const moved = (startDate) => ({ '2026-05-18': { startDate, endDate: startDate } });
    const week = ['2026-05-06', '2026-05-10'];
    expect(seen([series({ overrides: moved('2026-05-08') })], ...week)).toEqual(['2026-05-08 10:00 Series']);
    const later = ['2026-06-23', '2026-06-28'];
    expect(seen([series({ overrides: moved('2026-06-25') })], ...later)).toEqual(['2026-06-25 10:00 Series']);
  });

  it('ends an event of the last hour on the next day', () => {
    const now = new Date(2026, 4, 11, 9);
    const nextDay = { startDate: '2026-05-11', endDate: '2026-05-12' };
    expect(parseEventQuickAdd('Party 23:30', now)).toMatchObject({ ...nextDay, startTime: '23:30', endTime: '00:30' });
    expect(parseEventQuickAdd('Party 22:00-01:00', now)).toMatchObject({ ...nextDay, endTime: '01:00' });

    // Earlier versions stored 24:00, an end before the start, or an end date before the start date.
    const late = { startTime: '23:00', recurrence: null };
    const old = [
      series({ ...late, endTime: '24:00' }),
      series({ ...late, endTime: '00:30' }),
      series({ ...late, startTime: '09:00', endDate: '2026-05-01' }),
      series({ overrides: { '2026-05-04': { startTime: '23:00', endTime: '24:00' } } }),
    ];
    const ends = old.map((event) => expandEventsInRange([event], '2026-05-04', '2026-05-05')[0]);
    expect(ends.map((o) => `${o.endDate} ${o.endTime}`)).toEqual([
      '2026-05-05 00:00',
      '2026-05-05 00:30',
      '2026-05-04 11:00',
      '2026-05-05 00:00',
    ]);
    expect(serializeICS([old[0]])).toContain('DTEND:20260505T000000');
    expect(['2026-05-03', '2026-05-04', '2026-05-05'].map((day) => occursOn(ends[0], day))).toEqual([
      false,
      true,
      false,
    ]);
    expect(occursOn(ends[1], '2026-05-05')).toBe(true);
  });

  it('keeps the time and the length in the nights when the clock changes', () => {
    for (const night of ['2026-03-28', '2026-10-24']) {
      const event = series({ startDate: night, endDate: night, startTime: '23:00', endTime: '04:00' });
      const [first, second] = expandEventsInRange([event], night, '2026-12-31');
      expect(first).toMatchObject({ startTime: '23:00', endTime: '04:00' });
      expect(second).toMatchObject({ startTime: '23:00', endTime: '04:00' });
      expect(toClock(first.endDate, first.endTime) - toClock(night, '23:00')).toBe(300);
    }
  });
});
