import {describe, expect, it} from 'vitest';
import {
  addDays,
  assertTimeZone,
  isoWeekMonday,
  isoWeekOf,
  isoWeeksInYear,
  isoWeekday,
  longDay,
  parseDate,
  parseTime,
  parseWeek,
  quotaDay,
  shortDay,
  weekDates,
  weekLabel,
  weekStartFor,
  weekStartOf,
  zonedIso,
  zonedParts,
  zonedTimeToUtc,
} from '../../src/schedule/time';

describe('dates', () => {
  it('reads only real calendar days', () => {
    expect(parseDate('2028-02-29')).toEqual({year: 2028, month: 2, day: 29});
    expect(() => parseDate('2026-02-29')).toThrow(/not a day of the calendar/);
    expect(() => parseDate('2026-12-1')).toThrow(/YYYY-MM-DD/);
  });

  it('adds days across months, years and leap days without the machine zone', () => {
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
    expect(addDays('2026-03-08', 1)).toBe('2026-03-09');
  });

  it('names weekdays the ISO way', () => {
    expect(isoWeekday('2026-11-30')).toBe(1);
    expect(isoWeekday('2026-12-06')).toBe(7);
    expect(shortDay('2026-12-01')).toBe('Tue 1 Dec');
    expect(longDay('2026-11-30')).toBe('Monday 30 November 2026');
  });

  it('reads 24-hour times only', () => {
    expect(parseTime('19:00')).toEqual({hour: 19, minute: 0});
    expect(() => parseTime('7:00')).toThrow(/HH:MM/);
    expect(() => parseTime('24:00')).toThrow(/HH:MM/);
  });
});

describe('ISO weeks', () => {
  it('puts a date in the week of its Thursday', () => {
    expect(isoWeekOf('2026-11-30')).toEqual({year: 2026, week: 49});
    expect(isoWeekOf('2026-12-06')).toEqual({year: 2026, week: 49});
    // 1 January 2027 is a Friday: it belongs to the last week of 2026.
    expect(isoWeekOf('2027-01-01')).toEqual({year: 2026, week: 53});
    expect(isoWeekOf('2025-12-29')).toEqual({year: 2026, week: 1});
  });

  it('knows which years have 53 weeks', () => {
    expect(isoWeeksInYear(2026)).toBe(53);
    expect(isoWeeksInYear(2027)).toBe(52);
    expect(() => parseWeek('2027-W53')).toThrow(/W01 to W52/);
    expect(() => parseWeek('2026-49')).toThrow(/YYYY-Www/);
  });

  it('finds the Monday of a week', () => {
    expect(isoWeekMonday('2026-W49')).toBe('2026-11-30');
    expect(isoWeekMonday('2026-W01')).toBe('2025-12-29');
    expect(isoWeekMonday('2026-W53')).toBe('2026-12-28');
  });

  it('labels weeks that start on Sunday or Saturday by the ISO week they share a Thursday with', () => {
    expect(weekLabel('2026-11-30', 'monday')).toBe('2026-W49');
    expect(weekLabel('2026-11-29', 'sunday')).toBe('2026-W49');
    expect(weekLabel('2026-11-28', 'saturday')).toBe('2026-W49');
    for (const start of ['monday', 'sunday', 'saturday'] as const) {
      const first = weekStartFor('2026-W49', start);
      expect(weekLabel(first, start)).toBe('2026-W49');
      expect(weekStartOf(addDays(first, 6), start)).toBe(first);
      expect(weekStartOf(addDays(first, 7), start)).toBe(addDays(first, 7));
    }
    expect(weekDates('2026-W49', 'monday')).toEqual(['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
  });
});

describe('time zones', () => {
  it('turns a wall time in a zone without summer time into an instant', () => {
    expect(zonedTimeToUtc('2026-12-01', '19:00', 'Asia/Kolkata').toISOString()).toBe('2026-12-01T13:30:00.000Z');
    expect(zonedTimeToUtc('2026-12-01', '00:15', 'Asia/Kolkata').toISOString()).toBe('2026-11-30T18:45:00.000Z');
  });

  it('follows summer time in a zone that has it', () => {
    expect(zonedTimeToUtc('2026-07-01', '19:00', 'America/New_York').toISOString()).toBe('2026-07-01T23:00:00.000Z');
    expect(zonedTimeToUtc('2026-12-01', '19:00', 'America/New_York').toISOString()).toBe('2026-12-02T00:00:00.000Z');
    expect(zonedTimeToUtc('2026-06-01', '20:30', 'Europe/London').toISOString()).toBe('2026-06-01T19:30:00.000Z');
  });

  it('moves a time that does not exist on a spring-forward night forward by the gap', () => {
    // 8 March 2026, New York: 02:00 EST jumps to 03:00 EDT.
    expect(zonedTimeToUtc('2026-03-08', '02:30', 'America/New_York').toISOString()).toBe('2026-03-08T07:30:00.000Z');
    expect(zonedParts(zonedTimeToUtc('2026-03-08', '02:30', 'America/New_York'), 'America/New_York').time).toBe('03:30');
    expect(zonedTimeToUtc('2026-03-08', '03:30', 'America/New_York').toISOString()).toBe('2026-03-08T07:30:00.000Z');
  });

  it('takes the first of a time that happens twice on a fall-back night', () => {
    // 1 November 2026, New York: 02:00 EDT falls back to 01:00 EST, so 01:30 happens twice.
    expect(zonedTimeToUtc('2026-11-01', '01:30', 'America/New_York').toISOString()).toBe('2026-11-01T05:30:00.000Z');
    expect(zonedTimeToUtc('2026-11-01', '00:30', 'America/New_York').toISOString()).toBe('2026-11-01T04:30:00.000Z');
    expect(zonedTimeToUtc('2026-11-01', '02:30', 'America/New_York').toISOString()).toBe('2026-11-01T07:30:00.000Z');
  });

  it('handles a half-hour change of the clocks', () => {
    // Lord Howe Island moves its clocks by 30 minutes, on 4 October 2026 at 02:00.
    expect(zonedParts(zonedTimeToUtc('2026-10-04', '02:15', 'Australia/Lord_Howe'), 'Australia/Lord_Howe').time).toBe('02:45');
  });

  it('round-trips every wall time of a day in several zones', () => {
    for (const zone of ['Asia/Kolkata', 'America/Los_Angeles', 'Europe/Berlin', 'Pacific/Auckland', 'Asia/Kathmandu']) {
      for (const time of ['00:00', '06:45', '12:00', '19:30', '23:59']) {
        const instant = zonedTimeToUtc('2026-12-02', time, zone);
        expect(zonedParts(instant, zone), `${zone} ${time}`).toMatchObject({date: '2026-12-02', time});
      }
    }
  });

  it('writes an instant with the zone offset', () => {
    expect(zonedIso(new Date('2026-12-01T13:30:00Z'), 'Asia/Kolkata')).toBe('2026-12-01T19:00:00+05:30');
    expect(zonedIso(new Date('2026-12-02T00:00:00Z'), 'America/New_York')).toBe('2026-12-01T19:00:00-05:00');
  });

  it('refuses a zone it does not know, by name', () => {
    expect(() => assertTimeZone('Asia/Hyderabad')).toThrow(/"Asia\/Hyderabad" is not a time zone/);
    expect(() => zonedTimeToUtc('2026-12-01', '19:00', 'Mars/Olympus')).toThrow(/not a time zone/);
  });

  it('counts YouTube quota days on Pacific clocks', () => {
    expect(quotaDay(new Date('2026-12-01T07:59:00Z'))).toBe('2026-11-30');
    expect(quotaDay(new Date('2026-12-01T08:00:00Z'))).toBe('2026-12-01');
    // Summer time: midnight Pacific is 07:00 UTC.
    expect(quotaDay(new Date('2026-07-01T06:59:00Z'))).toBe('2026-06-30');
    expect(quotaDay(new Date('2026-07-01T07:00:00Z'))).toBe('2026-07-01');
  });
});
