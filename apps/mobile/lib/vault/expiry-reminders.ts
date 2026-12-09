/**
 * Local "document expiring soon" reminders and scheme alerts, via `expo-notifications`. Nothing leaves the phone:
 * these are scheduled on the device, with no push token and no server.
 *
 * A notification can show on the lock screen, so its text never carries the document's name,
 * tags or type. It says only that a vault document expires on a date. The caller passes that
 * text already translated.
 *
 * The library is loaded on first use, not imported at the top: the vault imports this module,
 * and a build without the library's native half (an older dev client) would otherwise crash on
 * every screen. There, reminders fail with `RemindersUnavailableError` and the rest still works.
 *
 * The `expo-notifications` config plugin is deliberately not in `app.json`: it would add the
 * iOS push entitlement, which local reminders do not need. The library's own Android manifest
 * already declares POST_NOTIFICATIONS and RECEIVE_BOOT_COMPLETED (reminders survive a reboot).
 */

import type * as NotificationsModule from 'expo-notifications';
import { Platform } from 'react-native';

type Notifications = typeof NotificationsModule;

const CHANNEL_ID = 'document-expiry';

export class RemindersUnavailableError extends Error {
  constructor() {
    super('Notifications are not available in this build of the app.');
    this.name = 'RemindersUnavailableError';
  }
}

let loaded: Promise<Notifications> | null = null;

function notifications(): Promise<Notifications> {
  loaded ??= import('expo-notifications').then(
    (module) => {
      // Show a reminder that fires while the app is open, too; by default it would be dropped.
      module.setNotificationHandler({
        handleNotification: async () => ({
          shouldShowBanner: true,
          shouldShowList: true,
          shouldPlaySound: false,
          shouldSetBadge: false,
        }),
      });
      return module;
    },
    () => {
      loaded = null;
      throw new RemindersUnavailableError();
    },
  );
  return loaded;
}

/** Asks for permission to notify, if it has not been refused for good. */
export async function ensureReminderPermission(): Promise<boolean> {
  const Notifications = await notifications();
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  if (!current.canAskAgain) return false;
  return (await Notifications.requestPermissionsAsync()).granted;
}

/**
 * Whether reminders are already allowed, without asking. Used to turn a reminder on by itself
 * (a certificate's expiry read from its issue date) only where no prompt would pop up.
 */
export async function hasReminderPermission(): Promise<boolean> {
  try {
    return (await (await notifications()).getPermissionsAsync()).granted;
  } catch {
    return false;
  }
}

export type ReminderCopy = {
  readonly title: string;
  readonly body: string;
  /** The Android notification channel's name in system settings. */
  readonly channelName: string;
};

/** Schedules one reminder at `at`. Returns its id, which the vault stores to cancel it later. */
export async function scheduleExpiryReminder(at: Date, copy: ReminderCopy): Promise<string> {
  const Notifications = await notifications();
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
      name: copy.channelName,
      importance: Notifications.AndroidImportance.DEFAULT,
    });
  }
  return Notifications.scheduleNotificationAsync({
    content: { title: copy.title, body: copy.body },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: at,
      channelId: CHANNEL_ID,
    },
  });
}

const SCHEME_CHANNEL_ID = 'scheme-alerts';

/**
 * Schedules a scheme alert under the caller's id, so scheduling it again replaces it. Its copy
 * names no document and no scheme (`lib/opportunities/reminder-plan.ts`).
 */
export async function scheduleSchemeNotification(
  id: string,
  at: Date,
  copy: ReminderCopy,
): Promise<void> {
  const Notifications = await notifications();
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(SCHEME_CHANNEL_ID, {
      name: copy.channelName,
      importance: Notifications.AndroidImportance.DEFAULT,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
    });
  }
  await Notifications.scheduleNotificationAsync({
    identifier: id,
    content: { title: copy.title, body: copy.body },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: at,
      channelId: SCHEME_CHANNEL_ID,
    },
  });
}

const CENTRE_CHANNEL_ID = 'centre-alerts';

/**
 * Schedules a "centre is open now" alert under the caller's id, so asking again for the same
 * centre replaces it. Its copy names the centre (a public business), never a document.
 */
export async function scheduleCentreNotification(
  id: string,
  at: Date,
  copy: ReminderCopy,
): Promise<void> {
  const Notifications = await notifications();
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(CENTRE_CHANNEL_ID, {
      name: copy.channelName,
      importance: Notifications.AndroidImportance.DEFAULT,
    });
  }
  await Notifications.scheduleNotificationAsync({
    identifier: id,
    content: { title: copy.title, body: copy.body },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: at,
      channelId: CENTRE_CHANNEL_ID,
    },
  });
}

/** Every pending notification whose id starts with `prefix`, as the phone itself lists them. */
export async function cancelScheduledByPrefix(prefix: string): Promise<void> {
  const Notifications = await notifications();
  const pending = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(
    pending
      .filter((request) => request.identifier.startsWith(prefix))
      .map((request) => Notifications.cancelScheduledNotificationAsync(request.identifier)),
  );
}

/** Best effort: a reminder that already fired or was cleared by the OS is simply gone. */
export async function cancelExpiryReminder(id: string): Promise<void> {
  try {
    await (await notifications()).cancelScheduledNotificationAsync(id);
  } catch {
    // Nothing to undo.
  }
}

/** Cancels every notification a document holds (`reminderIdsOf`), best effort. */
export async function cancelExpiryReminders(ids: readonly string[]): Promise<void> {
  for (const id of ids) await cancelExpiryReminder(id);
}

/** A document's notifications once scheduled: the first, then its follow-ups. */
export type ScheduledReminders = {
  readonly reminderId: string | null;
  readonly followUpReminderIds: readonly string[];
};

export const NO_REMINDERS: ScheduledReminders = { reminderId: null, followUpReminderIds: [] };

/**
 * Schedules one notification per plan (`reminderPlansFor`), each worded for its own day.
 * All or nothing: if one fails, those already set are cancelled and the error is thrown, so a
 * document never keeps half its reminders without knowing it.
 */
export async function scheduleExpiryReminders<Plan extends { readonly at: Date }>(
  plans: readonly Plan[],
  copyFor: (plan: Plan) => ReminderCopy,
): Promise<ScheduledReminders> {
  const ids: string[] = [];
  try {
    for (const plan of plans) ids.push(await scheduleExpiryReminder(plan.at, copyFor(plan)));
  } catch (error) {
    await cancelExpiryReminders(ids);
    throw error;
  }
  const [reminderId = null, ...followUpReminderIds] = ids;
  return { reminderId, followUpReminderIds };
}
