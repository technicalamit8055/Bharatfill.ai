/**
 * Which on-device reminders a citizen's followed schemes call for. Every time comes from a
 * published date; a scheme without one gets no reminder. Nothing is sent: the phone schedules
 * these itself (`reminder-sync.ts`).
 *
 * A reminder can show on a lock screen, so its text names neither a document nor the scheme — a
 * scheme's name can give away a caste, a disability or widowhood. It gives the date and asks
 * the citizen to open the app.
 *
 * Pure, so it is unit tested.
 */

import type { SchemeDefinition } from '@assistigo/core';

import type { Locale } from '../i18n';
import type { Follow } from './opportunity-record';

export const REMINDER_KINDS = ['opens', 'closes_in_7', 'closes_in_2', 'closes_today'] as const;
export type ReminderKind = (typeof REMINDER_KINDS)[number];

/** Local hour reminders fire at, so none arrives in the night. */
export const ALERT_HOUR = 9;

const DEADLINE_REMINDERS: readonly (readonly [ReminderKind, number])[] = [
  ['closes_in_7', 7],
  ['closes_in_2', 2],
  ['closes_today', 0],
];

export type PlannedReminder = {
  /**
   * Also the phone's notification id. It holds everything the reminder depends on, so a moved
   * date or a new language is a different reminder: the old one is cancelled.
   */
  readonly id: string;
  readonly kind: ReminderKind;
  readonly at: Date;
  /** The published date it is about: opening day, or last day. */
  readonly date: string;
};

/** `ALERT_HOUR` in the phone's time zone, `daysBefore` days before an ISO date. */
export function alertTime(isoDate: string, daysBefore = 0): Date {
  const [year = 0, month = 1, day = 1] = isoDate.split('-').map(Number);
  return new Date(year, month - 1, day - daysBefore, ALERT_HOUR, 0, 0, 0);
}

export function planReminders(
  follows: readonly Follow[],
  schemes: readonly SchemeDefinition[],
  now: Date,
  locale: Locale,
): PlannedReminder[] {
  const bySlug = new Map(schemes.map((scheme) => [scheme.slug, scheme]));
  const plan: PlannedReminder[] = [];

  for (const follow of follows) {
    const schedule = bySlug.get(follow.slug)?.schedule;
    if (!schedule || schedule.isAlwaysOpen) continue;

    const add = (kind: ReminderKind, date: string, daysBefore: number) => {
      const at = alertTime(date, daysBefore);
      if (at.getTime() <= now.getTime()) return;
      plan.push({ id: `scheme.${follow.slug}.${kind}.${date}.${locale}`, kind, at, date });
    };

    const { applicationStartDate: start, applicationEndDate: end } = schedule;
    if (follow.opening && start) add('opens', start, 0);
    if (follow.deadline && end) {
      for (const [kind, daysBefore] of DEADLINE_REMINDERS) {
        // Never "closes in 7 days" from before the window has even opened.
        if (start && alertTime(end, daysBefore) < alertTime(start)) continue;
        add(kind, end, daysBefore);
      }
    }
  }
  return plan;
}

/** What to change on the phone to get from the reminders it holds to the planned ones. */
export function reminderChanges(
  scheduled: readonly string[],
  plan: readonly PlannedReminder[],
): { readonly cancel: readonly string[]; readonly schedule: readonly PlannedReminder[] } {
  const wanted = new Set(plan.map((reminder) => reminder.id));
  const held = new Set(scheduled);
  return {
    cancel: scheduled.filter((id) => !wanted.has(id)),
    schedule: plan.filter((reminder) => !held.has(reminder.id)),
  };
}
