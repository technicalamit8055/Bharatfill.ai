/**
 * Keeps the cached scheme feed fresh and the phone's reminders matching it.
 *
 * The cache is the public feed only, so it is a plain file. Reminders are put right after
 * every refresh, follow change and language change: a published date that moved reschedules,
 * and one that was withdrawn cancels. There is no server push, so a change published while the
 * app stays closed is picked up the next time it opens — the screens say so.
 */

import { File, Paths } from 'expo-file-system';

import { cloudConfig } from '../cloud/config';
import type { Locale, Translate } from '../i18n';
import {
  cancelExpiryReminder,
  hasReminderPermission,
  scheduleSchemeNotification,
} from '../vault/expiry-reminders';
import { updateOpportunityRecord } from './opportunity-storage';
import { dateLabel } from './opportunity-view';
import { planReminders, reminderChanges } from './reminder-plan';
import {
  catalogueOf,
  fetchSchemeFeed,
  needsRefresh,
  parseSchemeFeedCache,
  type SchemeFeed,
} from './scheme-feed';

function cacheFile(): File {
  return new File(Paths.document, 'scheme-feed.json');
}

let cached: SchemeFeed | null | undefined;

/** The last feed this phone received, or null. */
export function readSchemeFeed(): SchemeFeed | null {
  if (cached !== undefined) return cached;
  try {
    const file = cacheFile();
    cached = file.exists ? parseSchemeFeedCache(file.textSync()) : null;
  } catch {
    cached = null;
  }
  return cached;
}

const listeners = new Set<() => void>();

export function onSchemeFeedUpdated(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

let inFlight: Promise<boolean> | null = null;

/**
 * Asks the server for the feed when the copy is old (or `force`). False when it was wanted but
 * could not be had; the old copy stays. Offline builds make no call.
 */
export function refreshSchemeFeed(options: { force?: boolean } = {}): Promise<boolean> {
  const config = cloudConfig();
  if (!config) return Promise.resolve(true);
  if (!options.force && !needsRefresh(readSchemeFeed(), new Date())) return Promise.resolve(true);

  inFlight ??= fetchSchemeFeed(config.apiUrl, new Date())
    .then((feed) => {
      if (!feed) return false;
      cached = feed;
      try {
        cacheFile().write(JSON.stringify(feed));
      } catch {
        // Used for this run; fetched again next launch.
      }
      for (const listener of listeners) listener();
      return true;
    })
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
}

/** Schedules and cancels until the phone's reminders match the follows and published dates. */
export async function syncSchemeReminders(t: Translate, locale: Locale): Promise<void> {
  const feed = readSchemeFeed();
  // Never fetched: the published dates are unknown, so nothing held is judged against them.
  if (!feed && cloudConfig()) return;

  await updateOpportunityRecord(async (record) => {
    if (record.follows.length === 0 && record.scheduled.length === 0) return record;
    const plan = planReminders(record.follows, catalogueOf(feed), new Date(), locale);
    const changes = reminderChanges(record.scheduled, plan);
    for (const id of changes.cancel) await cancelExpiryReminder(id);

    const held = new Set(record.scheduled.filter((id) => !changes.cancel.includes(id)));
    // Without permission nothing is recorded as set, so it is set once permission is given.
    if (changes.schedule.length > 0 && (await hasReminderPermission())) {
      for (const reminder of changes.schedule) {
        try {
          await scheduleSchemeNotification(reminder.id, reminder.at, {
            title: t(`opportunities.notification.${reminder.kind}.title`),
            body: t(`opportunities.notification.${reminder.kind}.body`, {
              date: dateLabel(reminder.date, t),
            }),
            channelName: t('opportunities.notification.channel'),
          });
          held.add(reminder.id);
        } catch {
          // Tried again on the next sync.
        }
      }
    }
    const scheduled = [...held];
    const same =
      scheduled.length === record.scheduled.length &&
      scheduled.every((id) => record.scheduled.includes(id));
    return same ? record : { ...record, scheduled };
  });
}
