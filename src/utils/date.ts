/**
 * Local calendar date helpers.
 *
 * `new Date().toISOString().split('T')[0]` returns the UTC date, which is "tomorrow" for
 * evening workouts west of UTC. Every user-facing day boundary must use the device's local date.
 */

/** Milliseconds in a day: the one constant for day arithmetic on timestamps. */
export const DAY_MS = 86_400_000;

/** YYYY-MM-DD in the device's local time zone. */
export function localDateString(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Local date string offset by a number of days. */
export function localDateOffset(days: number, from: Date = new Date()): string {
  const d = new Date(from);
  d.setDate(d.getDate() + days);
  return localDateString(d);
}

/** Parses a YYYY-MM-DD string as local midnight (not UTC midnight). */
export function parseLocalDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map((n) => parseInt(n, 10));
  return new Date(y, (m || 1) - 1, d || 1);
}

/** Whole calendar days between two local dates (b - a). */
export function daysBetweenLocalDates(a: string, b: string): number {
  const ms = parseLocalDate(b).getTime() - parseLocalDate(a).getTime();
  return Math.round(ms / DAY_MS);
}

/** The Monday of the week a local date falls in. */
export function weekStart(date: string): string {
  const d = parseLocalDate(date);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return localDateString(d);
}

/** The local day a workout happened: the day it was finished, else the day it was planned for. */
export function workoutDay(w: { date: string; completedAt?: string }): string {
  return w.completedAt ? localDateString(new Date(w.completedAt)) : w.date;
}

const MONTH_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * The one way a day is written on charts and in their summaries: "Jun 7", or "Jun 7, 2025" with the
 * year, matching the date stepper ("Jun 7 – Sep 4, 2026").
 */
export function formatShortDate(dateStr: string, withYear: boolean | 'auto' = false): string {
  const d = parseLocalDate(dateStr);
  const day = `${MONTH_ABBR[d.getMonth()]} ${d.getDate()}`;
  const showYear = withYear === 'auto' ? d.getFullYear() !== new Date().getFullYear() : withYear;
  return showYear ? `${day}, ${d.getFullYear()}` : day;
}

const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** The one way a workout's day is written in its title: "Mon, Jun 7" (with the year when it isn't this year). */
export function formatWorkoutDate(dateStr: string): string {
  const parsed = parseLocalDate(dateStr);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  const sameYear = dateStr.slice(0, 4) === localDateString().slice(0, 4);
  return `${WEEKDAY_SHORT[parsed.getDay()]}, ${formatShortDate(dateStr, !sameYear)}`;
}
