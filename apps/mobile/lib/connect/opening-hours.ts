/**
 * A centre's weekly opening periods (as the directory lists them): whether it is open at a
 * moment, when it next opens, and how its week reads on screen.
 *
 * Times are the centre's local time, read against the phone's clock — both are India Standard
 * Time for a citizen in India. Pure, so it is tested in Node.
 */

import type { OpeningPeriod } from '@assistigo/core';

import type { Translate } from '../i18n';
import { formatTime } from './centre-details';
import { type OpeningHours, WEEKDAYS, type Weekday } from './connect-screen';

const MINUTES_PER_DAY = 24 * 60;
const MINUTES_PER_WEEK = 7 * MINUTES_PER_DAY;

/** Day 0 = Sunday, as the directory numbers them, to the app's Monday-first names. */
const DAY_NAMES: readonly Weekday[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

const weekMinute = (day: number, minute: number) => day * MINUTES_PER_DAY + minute;

/** Minutes since Sunday 00:00 for a date, on the phone's clock. */
export function weekMinuteOf(date: Date): number {
  return weekMinute(date.getDay(), date.getHours() * 60 + date.getMinutes());
}

/** True for a listing that is a single period with no close: open round the clock. */
export function isAlwaysOpen(periods: readonly OpeningPeriod[]): boolean {
  return periods.length === 1 && periods[0]?.close === null;
}

/** Whether the centre is open at `date`. A period may run past midnight or past Saturday. */
export function isOpenAt(periods: readonly OpeningPeriod[], date: Date): boolean {
  if (isAlwaysOpen(periods)) return true;
  const now = weekMinuteOf(date);
  return periods.some((period) => {
    if (!period.close) return false;
    const start = weekMinute(period.open.day, period.open.minute);
    let end = weekMinute(period.close.day, period.close.minute);
    if (end <= start) end += MINUTES_PER_WEEK;
    return (
      (now >= start && now < end) ||
      (now + MINUTES_PER_WEEK >= start && now + MINUTES_PER_WEEK < end)
    );
  });
}

/**
 * The next moment the centre opens after `date` (to the minute), or null when it is open round
 * the clock or lists no opening.
 */
export function nextOpening(periods: readonly OpeningPeriod[], date: Date): Date | null {
  if (periods.length === 0 || isAlwaysOpen(periods)) return null;
  const now = weekMinuteOf(date);
  let best: number | null = null;
  for (const period of periods) {
    const start = weekMinute(period.open.day, period.open.minute);
    const ahead = (start - now + MINUTES_PER_WEEK) % MINUTES_PER_WEEK || MINUTES_PER_WEEK;
    if (best === null || ahead < best) best = ahead;
  }
  if (best === null) return null;
  const at = new Date(date.getTime());
  at.setSeconds(0, 0);
  at.setMinutes(at.getMinutes() + best);
  return at;
}

const hhmm = (minute: number) =>
  `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;

/**
 * One line for the card when every open day has the same single period and the days run
 * Monday-first without a gap ("Mon – Sat, 9:00 AM – 6:00 PM"); null otherwise.
 */
export function summariseHours(periods: readonly OpeningPeriod[]): OpeningHours | null {
  if (periods.length === 0 || isAlwaysOpen(periods)) return null;
  const first = periods[0];
  if (!first?.close) return null;
  const sameTimes = periods.every(
    (period) =>
      period.close !== null &&
      period.close.day === period.open.day &&
      period.open.minute === first.open.minute &&
      period.close.minute === first.close?.minute,
  );
  if (!sameTimes) return null;

  const days = new Set(periods.map((period) => DAY_NAMES[period.open.day]));
  if (days.size !== periods.length) return null;
  const open = WEEKDAYS.map((day) => days.has(day));
  const firstIndex = open.indexOf(true);
  const lastIndex = open.lastIndexOf(true);
  if (open.slice(firstIndex, lastIndex + 1).some((isOpen) => !isOpen)) return null;

  const firstDay = WEEKDAYS[firstIndex];
  const lastDay = WEEKDAYS[lastIndex];
  if (!firstDay || !lastDay) return null;
  return { firstDay, lastDay, opens: hhmm(first.open.minute), closes: hhmm(first.close.minute) };
}

/**
 * Every day of the week, Monday first: "Mon · 9:00 AM – 6:00 PM", "Sun · Closed". Days with two
 * periods list both. Used when the week does not fit one summary line.
 */
export function weeklyLines(periods: readonly OpeningPeriod[], t: Translate): string[] {
  if (isAlwaysOpen(periods)) return [t('connect.centre.alwaysOpen')];
  return WEEKDAYS.map((day) => {
    const index = DAY_NAMES.indexOf(day);
    const label = t(`connect.centre.weekdays.${day}`);
    const ranges = periods
      .filter((period) => period.open.day === index && period.close !== null)
      .sort((a, b) => a.open.minute - b.open.minute)
      .map((period) => {
        const opens = formatTime(hhmm(period.open.minute), t);
        const closes = period.close ? formatTime(hhmm(period.close.minute), t) : null;
        return opens && closes ? t('connect.centre.range', { from: opens, to: closes }) : null;
      })
      .filter((range): range is string => range !== null);
    return t('connect.centre.dayLine', {
      day: label,
      times: ranges.length > 0 ? ranges.join(', ') : t('connect.centre.closedDay'),
    });
  });
}

/** The listing's periods built from a one-line summary, for sample centres that have only that. */
export function periodsFromSummary(hours: OpeningHours): OpeningPeriod[] {
  const [openH, openM] = hours.opens.split(':').map(Number);
  const [closeH, closeM] = hours.closes.split(':').map(Number);
  const opens = (openH ?? 0) * 60 + (openM ?? 0);
  const closes = (closeH ?? 0) * 60 + (closeM ?? 0);
  const from = WEEKDAYS.indexOf(hours.firstDay);
  const to = WEEKDAYS.indexOf(hours.lastDay);
  return WEEKDAYS.slice(from, to + 1).map((day) => {
    const index = DAY_NAMES.indexOf(day);
    return { open: { day: index, minute: opens }, close: { day: index, minute: closes } };
  });
}
