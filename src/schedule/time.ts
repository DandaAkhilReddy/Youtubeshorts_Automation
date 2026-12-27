/**
 * Calendar and clock arithmetic for the weekly schedule, with nothing but Intl.
 *
 * A publish time is a wall-clock time in the owner's time zone ("19:00 in
 * Asia/Kolkata"), and the week is a calendar week there. Turning those into
 * instants has to be right on the days a zone moves its clocks, so the zone's
 * offset is always read from Intl for the instant in question, never assumed.
 *
 * Dates without a zone are "YYYY-MM-DD" strings and are computed with UTC
 * arithmetic, so the machine's own zone never leaks in.
 */

/** A calendar date with no time zone, "2026-12-01". */
export type LocalDate = string;
/** A wall-clock time, "19:00". */
export type LocalTime = string;

export const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] as const;
export type Weekday = (typeof WEEKDAYS)[number];
export const WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/** The days a week may start on. ISO weeks start on Monday; the others are named after the ISO week they share a Thursday with. */
export const WEEK_STARTS = ['monday', 'sunday', 'saturday'] as const;
export type WeekStart = (typeof WEEK_STARTS)[number];

const DAY_MS = 86_400_000;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;
const WEEK_PATTERN = /^(\d{4})-W(\d{2})$/;

type Ymd = {year: number; month: number; day: number};

export function parseDate(text: string): Ymd {
  const match = DATE_PATTERN.exec(text);
  if (!match) throw new RangeError(`"${text}" is not a date. Use YYYY-MM-DD, for example 2026-12-01`);
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    throw new RangeError(`"${text}" is not a day of the calendar`);
  }
  return {year, month, day};
}

export const isDate = (text: string): boolean => {
  try {
    parseDate(text);
    return true;
  } catch {
    return false;
  }
};

export function parseTime(text: string): {hour: number; minute: number} {
  const match = TIME_PATTERN.exec(text);
  if (!match) throw new RangeError(`"${text}" is not a time. Use 24-hour HH:MM, for example 19:00`);
  return {hour: Number(match[1]), minute: Number(match[2])};
}

export const isTime = (text: string): boolean => TIME_PATTERN.test(text);

const pad = (value: number, width = 2): string => String(value).padStart(width, '0');
const formatYmd = ({year, month, day}: Ymd): LocalDate => `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
const utcMidnight = (date: LocalDate): number => {
  const {year, month, day} = parseDate(date);
  return Date.UTC(year, month - 1, day);
};
const fromUtcMidnight = (ms: number): LocalDate => {
  const d = new Date(ms);
  return formatYmd({year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate()});
};

export const addDays = (date: LocalDate, days: number): LocalDate => fromUtcMidnight(utcMidnight(date) + days * DAY_MS);

/** Whole days from `from` to `to`. */
export const daysBetween = (from: LocalDate, to: LocalDate): number => Math.round((utcMidnight(to) - utcMidnight(from)) / DAY_MS);

/** ISO weekday: 1 for Monday to 7 for Sunday. */
export const isoWeekday = (date: LocalDate): number => ((new Date(utcMidnight(date)).getUTCDay() + 6) % 7) + 1;

export const weekdayName = (date: LocalDate): Weekday => WEEKDAYS[isoWeekday(date) - 1]!;
export const weekdayShort = (date: LocalDate): string => WEEKDAY_SHORT[isoWeekday(date) - 1]!;

/** "Tue 1 Dec": how a day reads in a listing. */
export const shortDay = (date: LocalDate): string => {
  const {month, day} = parseDate(date);
  return `${weekdayShort(date)} ${day} ${MONTH_SHORT[month - 1]}`;
};

/** "Tuesday 1 December 2026". */
export const longDay = (date: LocalDate): string => {
  const {year, month, day} = parseDate(date);
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const name = weekdayName(date);
  return `${name[0]!.toUpperCase()}${name.slice(1)} ${day} ${months[month - 1]} ${year}`;
};

// ---------------------------------------------------------------------------
// ISO weeks
// ---------------------------------------------------------------------------

export type IsoWeek = {year: number; week: number};

/** The ISO 8601 week of a date: the week belongs to the year its Thursday falls in. */
export function isoWeekOf(date: LocalDate): IsoWeek {
  const thursday = addDays(date, 4 - isoWeekday(date));
  const year = parseDate(thursday).year;
  const week = 1 + Math.floor(daysBetween(`${pad(year, 4)}-01-01`, thursday) / 7);
  return {year, week};
}

export const formatWeek = ({year, week}: IsoWeek): string => `${pad(year, 4)}-W${pad(week)}`;

/** Weeks in an ISO year: 53 when 28 December falls in week 53, else 52. */
export const isoWeeksInYear = (year: number): number => isoWeekOf(`${pad(year, 4)}-12-28`).week;

export function parseWeek(label: string): IsoWeek {
  const match = WEEK_PATTERN.exec(label.trim());
  if (!match) throw new RangeError(`"${label}" is not a week. Use the ISO form YYYY-Www, for example 2026-W49`);
  const year = Number(match[1]);
  const week = Number(match[2]);
  if (week < 1 || week > isoWeeksInYear(year)) throw new RangeError(`${year} has no week ${week}: its weeks run from W01 to W${pad(isoWeeksInYear(year))}`);
  return {year, week};
}

export const isWeek = (label: string): boolean => {
  try {
    parseWeek(label);
    return true;
  } catch {
    return false;
  }
};

/** Monday of an ISO week. */
export function isoWeekMonday(label: string): LocalDate {
  const {year, week} = parseWeek(label);
  const jan4 = `${pad(year, 4)}-01-04`;
  const firstMonday = addDays(jan4, 1 - isoWeekday(jan4));
  return addDays(firstMonday, (week - 1) * 7);
}

const startIsoWeekday = (start: WeekStart): number => ({monday: 1, sunday: 7, saturday: 6})[start];

/** The first day of the week that contains `date`, for weeks that start on `start`. */
export function weekStartOf(date: LocalDate, start: WeekStart): LocalDate {
  const back = (isoWeekday(date) - startIsoWeekday(start) + 7) % 7;
  return addDays(date, -back);
}

/**
 * The label of a week that starts on `weekStart`. A Monday week is its ISO
 * week; a week that starts on Saturday or Sunday takes the label of the ISO
 * week its Thursday falls in, so every week has exactly one label.
 */
export function weekLabel(weekStart: LocalDate, start: WeekStart): string {
  const toThursday = (4 - startIsoWeekday(start) + 7) % 7;
  return formatWeek(isoWeekOf(addDays(weekStart, toThursday)));
}

/** The first day of the week with this label. */
export function weekStartFor(label: string, start: WeekStart): LocalDate {
  const monday = isoWeekMonday(label);
  return addDays(monday, {monday: 0, sunday: -1, saturday: -2}[start]);
}

/** The seven dates of a week. */
export const weekDates = (label: string, start: WeekStart): LocalDate[] => {
  const first = weekStartFor(label, start);
  return Array.from({length: 7}, (_, index) => addDays(first, index));
};

// ---------------------------------------------------------------------------
// Time zones
// ---------------------------------------------------------------------------

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    // h23, not hour12: false, which some engines render as "24" at midnight.
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

/** Throws a RangeError naming the zone when Intl does not know it. */
export function assertTimeZone(timeZone: string): void {
  try {
    formatterFor(timeZone);
  } catch {
    throw new RangeError(`"${timeZone}" is not a time zone this computer knows. Use an IANA name such as Asia/Kolkata or America/New_York`);
  }
}

export const isTimeZone = (timeZone: string): boolean => {
  try {
    assertTimeZone(timeZone);
    return true;
  } catch {
    return false;
  }
};

type WallClock = Ymd & {hour: number; minute: number; second: number};

function wallClock(instant: number, timeZone: string): WallClock {
  const parts = formatterFor(timeZone).formatToParts(new Date(instant));
  const value = (type: Intl.DateTimeFormatPartTypes): number => Number(parts.find((part) => part.type === type)?.value);
  return {year: value('year'), month: value('month'), day: value('day'), hour: value('hour'), minute: value('minute'), second: value('second')};
}

/** How far the zone's clocks are ahead of UTC at this instant, in milliseconds. */
export function zoneOffsetMs(instant: number, timeZone: string): number {
  const wall = wallClock(instant, timeZone);
  const asUtc = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second);
  return asUtc - (instant - (((instant % 1000) + 1000) % 1000));
}

/** The date, time and weekday on the zone's clocks at an instant. */
export function zonedParts(instant: Date | number, timeZone: string): {date: LocalDate; time: LocalTime; isoWeekday: number} {
  const wall = wallClock(typeof instant === 'number' ? instant : instant.getTime(), timeZone);
  const date = formatYmd(wall);
  return {date, time: `${pad(wall.hour)}:${pad(wall.minute)}`, isoWeekday: isoWeekday(date)};
}

/**
 * The instant at which the zone's clocks show `time` on `date`.
 *
 * Near a change of the clocks a wall time can happen twice (clocks go back)
 * or not at all (clocks go forward). Twice: the first one is taken, so a video
 * is never later than its time. Not at all: the time is moved forward by the
 * length of the gap, as clocks themselves do (02:30 on a spring-forward night
 * in New York becomes 03:30).
 */
export function zonedTimeToUtc(date: LocalDate, time: LocalTime, timeZone: string): Date {
  const {year, month, day} = parseDate(date);
  const {hour, minute} = parseTime(time);
  assertTimeZone(timeZone);
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  // The offsets in force a day before and a day after cover any change of the clocks near this time.
  const before = zoneOffsetMs(wall - DAY_MS, timeZone);
  const after = zoneOffsetMs(wall + DAY_MS, timeZone);
  const candidates = [...new Set([wall - before, wall - after])].sort((a, b) => a - b);
  const exact = candidates.filter((instant) => {
    const shown = wallClock(instant, timeZone);
    return Date.UTC(shown.year, shown.month - 1, shown.day, shown.hour, shown.minute) === wall;
  });
  if (exact.length > 0) return new Date(exact[0]!);
  // In the gap: read the wall time with the offset from before the change, which lands after the gap.
  return new Date(wall - before);
}

/** Today's date on the zone's clocks. */
export const todayIn = (timeZone: string, now: Date): LocalDate => zonedParts(now, timeZone).date;

/** "2026-12-01T19:00:00+05:30": an instant written in the zone's own time, for people and files. */
export function zonedIso(instant: Date | number, timeZone: string): string {
  const ms = typeof instant === 'number' ? instant : instant.getTime();
  const {date, time} = zonedParts(ms, timeZone);
  const offset = Math.round(zoneOffsetMs(ms, timeZone) / 60_000);
  const sign = offset < 0 ? '-' : '+';
  const abs = Math.abs(offset);
  return `${date}T${time}:00${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

/**
 * YouTube's API quota resets at midnight Pacific Time, so a day of quota is a
 * date on Pacific clocks.
 */
export const QUOTA_TIME_ZONE = 'America/Los_Angeles';
export const quotaDay = (instant: Date | number): LocalDate => zonedParts(instant, QUOTA_TIME_ZONE).date;
