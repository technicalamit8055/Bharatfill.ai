/**
 * The Notification & Activity Inbox: centre access, documents about to expire, files a centre
 * added, and the scheme alerts the citizen asked for.
 *
 * Worked out each time from what the app already has — the vault's index, the live centre
 * access list and the scheme catalogue — so there is no second store of events to fall out of
 * step or to keep about the citizen. Only the ids of entries already seen are saved.
 *
 * This is the in-app list, behind the app lock, so it may name a document or a scheme. Phone
 * notifications never do (`expiry-reminders.ts`, `reminder-plan.ts`).
 *
 * Pure, so it is unit tested.
 */

import { resolveSchemeLifecycle, type SchemeDefinition } from '@assistigo/core';

import { isLive } from '../access/centre-access';
import type { CentreAccess, ProfileRequest } from '../cloud/citizen-api';
import type { Follow } from '../opportunities/opportunity-record';
import { matchingDay } from '../opportunities/opportunity-view';
import { alertTime } from '../opportunities/reminder-plan';
import { localDateParts, toIsoDate } from '../profile/date-of-birth';
import type { VaultDocument } from '../vault/vault-index';

/** A document is listed from this many days before its expiry date. */
export const EXPIRY_WARNING_DAYS = 30;
/** Files a centre added stay listed this long. */
export const UPLOAD_HISTORY_DAYS = 90;
/** An "applications opened" entry, and a "closed" one, stay listed this long. */
export const OPENED_HISTORY_DAYS = 30;
export const CLOSED_HISTORY_DAYS = 7;
export const INBOX_LIMIT = 100;

const DAY_MS = 24 * 60 * 60_000;

export const INBOX_SECTIONS = ['access', 'documents', 'schemes'] as const;
export type InboxSection = (typeof INBOX_SECTIONS)[number];

type Base = {
  /** Stable while it says the same thing; a new stage is a new id, so it is unread again. */
  readonly id: string;
  /** When it happened, or came due. Never in the future. */
  readonly at: Date;
};

export type InboxItem = Base &
  (
    | {
        readonly kind: 'access_request' | 'access_live' | 'access_ended';
        readonly centreName: string;
      }
    | {
        readonly kind: 'document_expiring' | 'document_expired';
        readonly documentId: string;
        /** Null for an unnamed document. */
        readonly title: string | null;
        readonly date: string;
      }
    | {
        readonly kind: 'centre_upload';
        readonly documentId: string;
        readonly title: string | null;
        readonly centreName: string;
      }
    | {
        readonly kind: 'scheme_opened' | 'scheme_closing' | 'scheme_closes_today' | 'scheme_closed';
        readonly slug: string;
        readonly schemeTitle: SchemeDefinition['title'];
        /** Opening day, or last day. */
        readonly date: string;
      }
  );

export type InboxKind = InboxItem['kind'];

export function sectionOf(kind: InboxKind): InboxSection {
  if (kind.startsWith('access_')) return 'access';
  return kind.startsWith('scheme_') ? 'schemes' : 'documents';
}

export type InboxSources = {
  readonly documents: readonly VaultDocument[];
  /** Empty when signed out or not loaded. */
  readonly sessions: readonly CentreAccess[];
  readonly requests: readonly ProfileRequest[];
  readonly follows: readonly Follow[];
  readonly schemes: readonly SchemeDefinition[];
};

/** Whole days from ISO date `from` to ISO date `to`. */
function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);
}

function notAfter(at: Date, now: Date): Date {
  return at.getTime() > now.getTime() ? now : at;
}

function accessItems({ sessions, requests }: InboxSources, now: Date): InboxItem[] {
  const pending = requests
    .filter((request) => Date.parse(request.expiresAt) > now.getTime())
    .map((request): InboxItem => ({
      id: `access-request.${request.id}`,
      kind: 'access_request',
      at: notAfter(new Date(request.createdAt), now),
      centreName: request.centreName,
    }));
  const past = sessions.map((session): InboxItem => {
    const live = isLive(session, now);
    return {
      id: `${live ? 'access-live' : 'access-ended'}.${session.grantId}`,
      kind: live ? 'access_live' : 'access_ended',
      at: notAfter(
        new Date(live ? session.grantedAt : (session.endedAt ?? session.expiresAt)),
        now,
      ),
      centreName: session.centreName,
    };
  });
  return [...pending, ...past];
}

function documentItems({ documents }: InboxSources, now: Date): InboxItem[] {
  const today = toIsoDate(localDateParts(now));
  const items: InboxItem[] = [];

  for (const document of documents) {
    const { id: documentId, expiresOn, addedByCentre } = document;
    const title = document.title ?? null;
    const added = new Date(document.createdAt);

    if (expiresOn) {
      const left = daysBetween(today, expiresOn);
      if (left <= EXPIRY_WARNING_DAYS) {
        // Valid through its expiry date, as on the checklist.
        const expired = left < 0;
        const due = alertTime(expiresOn, expired ? -1 : EXPIRY_WARNING_DAYS);
        items.push({
          id: `document-${expired ? 'expired' : 'expiring'}.${documentId}.${expiresOn}`,
          kind: expired ? 'document_expired' : 'document_expiring',
          // One saved already inside the warning came due when it was saved.
          at: notAfter(due < added ? added : due, now),
          documentId,
          title,
          date: expiresOn,
        });
      }
    }

    if (addedByCentre && now.getTime() - added.getTime() <= UPLOAD_HISTORY_DAYS * DAY_MS) {
      items.push({
        id: `centre-upload.${documentId}`,
        kind: 'centre_upload',
        at: notAfter(added, now),
        documentId,
        title,
        centreName: addedByCentre,
      });
    }
  }
  return items;
}

function schemeItems({ follows, schemes }: InboxSources, now: Date): InboxItem[] {
  const today = toIsoDate(localDateParts(now));
  const bySlug = new Map(schemes.map((scheme) => [scheme.slug, scheme]));
  const items: InboxItem[] = [];

  for (const follow of follows) {
    const scheme = bySlug.get(follow.slug);
    if (!scheme || scheme.schedule.isAlwaysOpen) continue;
    const { applicationStartDate: start, applicationEndDate: end } = scheme.schedule;
    const closed = resolveSchemeLifecycle(scheme.schedule, matchingDay(now)).status === 'closed';
    const base = { slug: scheme.slug, schemeTitle: scheme.title };

    if (follow.opening && start && !closed) {
      const since = daysBetween(start, today);
      if (since >= 0 && since <= OPENED_HISTORY_DAYS) {
        items.push({
          ...base,
          id: `scheme-opened.${follow.slug}.${start}`,
          kind: 'scheme_opened',
          at: notAfter(alertTime(start), now),
          date: start,
        });
      }
    }

    if (!follow.deadline || !end || (start && start > today)) continue;
    const left = daysBetween(today, end);
    const add = (
      kind: 'scheme_closing' | 'scheme_closes_today' | 'scheme_closed',
      due: Date,
      stage: string,
    ) =>
      items.push({
        ...base,
        id: `${stage}.${follow.slug}.${end}`,
        kind,
        at: notAfter(due, now),
        date: end,
      });
    if (left > 2 && left <= 7) add('scheme_closing', alertTime(end, 7), 'scheme-week');
    else if (left > 0 && left <= 2) add('scheme_closing', alertTime(end, 2), 'scheme-final');
    else if (left === 0) add('scheme_closes_today', alertTime(end), 'scheme-today');
    else if (left < 0 && left >= -CLOSED_HISTORY_DAYS) {
      add('scheme_closed', alertTime(end, -1), 'scheme-closed');
    }
  }
  return items;
}

/** Newest first. */
export function buildInbox(sources: InboxSources, now: Date): InboxItem[] {
  return [
    ...accessItems(sources, now),
    ...documentItems(sources, now),
    ...schemeItems(sources, now),
  ]
    .sort((a, b) => b.at.getTime() - a.at.getTime() || a.id.localeCompare(b.id))
    .slice(0, INBOX_LIMIT);
}

export function unreadIds(items: readonly InboxItem[], seen: readonly string[]): Set<string> {
  const known = new Set(seen);
  return new Set(items.filter((item) => !known.has(item.id)).map((item) => item.id));
}
