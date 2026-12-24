import { describe, expect, it } from 'vitest';
import {
  computeNowAndNext,
  exportTimetableToICS,
  exportTimetableToJSON,
  getBiweeklyWeekType,
  isCourseActiveThisWeek,
  parseTimetableJSON,
  timeToMinutes,
  timeUntil,
} from '../../src/apps/timetable/model.js';
import { appI18n } from '../helpers/i18n.js';

describe('Timetable Model', () => {
  it('calculates biweekly A/B weeks correctly', () => {
    const refDate = '2026-10-01'; // Week A
    const weekA = new Date('2026-10-02T12:00:00');
    const weekB = new Date('2026-10-09T12:00:00');
    expect(getBiweeklyWeekType(weekA, refDate, 'A')).toBe('A');
    expect(getBiweeklyWeekType(weekB, refDate, 'A')).toBe('B');
  });

  it('changes the week on Monday, not on the weekday of the reference date', () => {
    const weeks = [4, 5, 6, 7, 8, 9, 10, 11, 12].map((day) => getBiweeklyWeekType(new Date(2026, 9, day)));
    expect(weeks.join('')).toBe('ABBBBBBBA'); // Sunday 4 to Monday 12 October
  });

  it('checks course activity based on week type', () => {
    /** @type {any} */
    const courseAll = { weekType: 'all' };
    /** @type {any} */
    const courseA = { weekType: 'A' };
    /** @type {any} */
    const courseB = { weekType: 'B' };

    expect(isCourseActiveThisWeek(courseAll, 'A')).toBe(true);
    expect(isCourseActiveThisWeek(courseAll, 'B')).toBe(true);
    expect(isCourseActiveThisWeek(courseA, 'A')).toBe(true);
    expect(isCourseActiveThisWeek(courseA, 'B')).toBe(false);
    expect(isCourseActiveThisWeek(courseB, 'B')).toBe(true);
    expect(isCourseActiveThisWeek(courseB, 'A')).toBe(false);
  });

  it('computes time in minutes', () => {
    expect(timeToMinutes('08:15')).toBe(8 * 60 + 15);
    expect(timeToMinutes('14:30')).toBe(14 * 60 + 30);
  });

  it('computes Now & Next courses accurately', () => {
    /** @type {import('../../src/apps/timetable/model.js').Course[]} */
    const courses = [
      {
        id: '1',
        semesterId: 's1',
        name: 'Math',
        type: 'lecture',
        lecturer: 'Prof A',
        room: 'H1',
        color: 'cyan',
        dayOfWeek: 1, // Mon
        startTime: '08:00',
        endTime: '10:00',
        weekType: 'all',
      },
      {
        id: '2',
        semesterId: 's1',
        name: 'CS',
        type: 'lecture',
        lecturer: 'Prof B',
        room: 'H2',
        color: 'emerald',
        dayOfWeek: 1, // Mon
        startTime: '10:15',
        endTime: '12:00',
        weekType: 'all',
      },
    ];

    // During Math on Monday
    const dateDuringMath = new Date(2026, 9, 5, 8, 30); // 2026-10-05 is Monday
    const res1 = computeNowAndNext(courses, dateDuringMath, 'A');
    expect(res1.current?.name).toBe('Math');
    expect(res1.next?.name).toBe('CS');
    expect(res1.minutesToNext).toBe(10 * 60 + 15 - (8 * 60 + 30));

    // Before any class on Monday
    const dateBefore = new Date(2026, 9, 5, 7, 0);
    const res2 = computeNowAndNext(courses, dateBefore, 'A');
    expect(res2.current).toBeNull();
    expect(res2.next?.name).toBe('Math');
    expect(res2.minutesToNext).toBe(60);
  });

  it('exports and parses JSON and ICS', () => {
    /** @type {import('../../src/apps/timetable/model.js').Semester} */
    const sem = {
      id: 's1',
      name: 'WS 2026/27',
      startDate: '2026-10-01',
      endDate: '2027-03-31',
      active: true,
      archived: false,
    };
    /** @type {import('../../src/apps/timetable/model.js').Course[]} */
    const courses = [
      {
        id: 'c1',
        semesterId: 's1',
        name: 'Databases',
        type: 'lecture',
        lecturer: 'Dr. Data',
        room: 'Lab 1',
        color: 'blue',
        dayOfWeek: 2,
        startTime: '10:00',
        endTime: '11:30',
        weekType: 'all',
      },
    ];

    const json = exportTimetableToJSON(sem, courses);
    const parsed = parseTimetableJSON(json);
    expect(parsed.semester?.name).toBe('WS 2026/27');
    expect(parsed.courses.length).toBe(1);
    expect(parsed.courses[0].name).toBe('Databases');

    const ics = exportTimetableToICS(courses, sem);
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('SUMMARY:Databases');
    expect(ics).toContain('LOCATION:Lab 1');
  });

  it('finds the next course up to two weeks away, counted from the given week type', () => {
    const monday = new Date(2026, 9, 5, 12);
    /** @type {any} */
    const lab = { id: '1', name: 'Lab', dayOfWeek: 1, startTime: '08:00', endTime: '10:00', weekType: 'B' };
    expect(computeNowAndNext([lab], monday, 'B').minutesToNext).toBe(14 * 24 * 60 - 4 * 60);
    expect(computeNowAndNext([{ ...lab, weekType: 'A' }], monday, 'B').minutesToNext).toBe(7 * 24 * 60 - 4 * 60);
  });

  it('starts an exported course on its own weekday and in its own week', () => {
    const sem = { id: 's', name: 'WS', startDate: '2026-10-01', endDate: '2027-03-31', active: true, archived: false };
    /** @type {any} */
    const course = { id: 'c', name: 'Law, Ethics; Tech', type: 'lecture', startTime: '10:00', endTime: '11:30' };
    const ics = exportTimetableToICS(
      [
        { ...course, dayOfWeek: 2, weekType: 'all' },
        { ...course, dayOfWeek: 2, weekType: 'A' },
      ],
      sem,
    );
    expect(ics.match(/DTSTART.*/g)?.map((l) => l.trim())).toEqual([
      'DTSTART;TZID=Europe/Berlin:20261006T100000',
      'DTSTART;TZID=Europe/Berlin:20261013T100000',
    ]);
    expect(ics).toContain('SUMMARY:Law\\, Ethics\\; Tech');
  });

  it('says how far away a course is in days and hours', async () => {
    const [en, de] = [(await appI18n('timetable')).t, (await appI18n('timetable', 'de')).t];
    expect([59, 61, 6329, 1500].map((min) => timeUntil(en, min))).toEqual([
      'in 59 min',
      'in 1 h 1 min',
      'in 4 days 9 h',
      'in 1 day 1 h',
    ]);
    expect([59, 61, 6329, 1500].map((min) => timeUntil(de, min))).toEqual([
      'in 59 Min.',
      'in 1 Std. 1 Min.',
      'in 4 Tagen 9 Std.',
      'in 1 Tag 1 Std.',
    ]);
  });

  it('folds long lines of the .ics export after 75 octets', () => {
    /** @type {any} */
    const course = { id: 'c', name: 'Größen und Übungen '.repeat(8), type: 'lecture', dayOfWeek: 2 };
    const ics = exportTimetableToICS([course]);
    expect(ics.split('\r\n').filter((line) => new TextEncoder().encode(line).length > 75)).toEqual([]);
    expect(ics.replaceAll('\r\n ', '')).toContain(`SUMMARY:${course.name}\r\n`);
  });
});
