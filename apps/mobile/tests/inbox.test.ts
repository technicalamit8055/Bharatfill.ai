/** The Notification & Activity Inbox: what it lists, when, what it says and where it goes. */

import { BUILT_IN_SCHEMES, type SchemeDefinition, type SchemeSchedule } from '@assistigo/core';
import { describe, expect, it } from 'vitest';

import type { CentreAccess } from '../lib/cloud/citizen-api';
import { createTranslator } from '../lib/i18n';
import { buildInbox, type InboxSources, sectionOf, unreadIds } from '../lib/inbox/inbox';
import { inboxCopy, inboxTarget } from '../lib/inbox/inbox-view';
import type { VaultDocument } from '../lib/vault/vault-index';

const NOW = new Date(2026, 10, 30, 12, 0, 0);
const DAY = 24 * 60 * 60_000;
const ago = (days: number) => new Date(NOW.getTime() - days * DAY).toISOString();

const EMPTY: InboxSources = {
  documents: [],
  sessions: [],
  requests: [],
  follows: [],
  schemes: [],
};

function document(overrides: Partial<VaultDocument> = {}): VaultDocument {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    createdAt: ago(200),
    source: 'scanner',
    pages: [{ mimeType: 'image/jpeg' }],
    title: 'Sample certificate',
    ...overrides,
  };
}

function session(overrides: Partial<CentreAccess> = {}): CentreAccess {
  return {
    grantId: '00000000-0000-4000-8000-000000000002',
    centreName: 'Sample Centre',
    purpose: 'application_filling' as CentreAccess['purpose'],
    targetSchemeSlug: null,
    trusted: false,
    grantedAt: ago(0.05),
    expiresAt: new Date(NOW.getTime() + DAY).toISOString(),
    state: 'live',
    endedAt: null,
    ...overrides,
  };
}

function scheme(schedule: Partial<SchemeSchedule>): SchemeDefinition {
  return {
    ...BUILT_IN_SCHEMES[0]!,
    slug: 'sample',
    schedule: {
      applicationStartDate: null,
      applicationEndDate: null,
      isAlwaysOpen: false,
      examDate: null,
      ...schedule,
    },
  };
}

function schemeKinds(
  schedule: Partial<SchemeSchedule>,
  follow = { opening: true, deadline: true },
) {
  return buildInbox(
    { ...EMPTY, schemes: [scheme(schedule)], follows: [{ slug: 'sample', ...follow }] },
    NOW,
  ).map((item) => item.kind);
}

const kinds = (sources: Partial<InboxSources>) =>
  buildInbox({ ...EMPTY, ...sources }, NOW).map((item) => item.kind);

describe('centre access', () => {
  it('lists a live session, then its end as a new entry', () => {
    const live = buildInbox({ ...EMPTY, sessions: [session()] }, NOW);
    const ended = buildInbox(
      { ...EMPTY, sessions: [session({ state: 'ended_by_you', endedAt: ago(0.01) })] },
      NOW,
    );
    expect(live.map((i) => i.kind)).toEqual(['access_live']);
    expect(ended.map((i) => i.kind)).toEqual(['access_ended']);
    expect(
      unreadIds(
        ended,
        live.map((i) => i.id),
      ).size,
    ).toBe(1);
  });

  it('treats a session past its time as ended, whatever the last answer said', () => {
    expect(kinds({ sessions: [session({ expiresAt: ago(0.01) })] })).toEqual(['access_ended']);
  });

  it('lists a waiting request only while it is open', () => {
    const request = {
      id: '00000000-0000-4000-8000-000000000003',
      centreName: 'Sample Centre',
      purpose: 'application_filling' as CentreAccess['purpose'],
      createdAt: ago(0.001),
      expiresAt: new Date(NOW.getTime() + 60_000).toISOString(),
    };
    expect(kinds({ requests: [request] })).toEqual(['access_request']);
    expect(kinds({ requests: [{ ...request, expiresAt: ago(0.001) }] })).toEqual([]);
  });
});

describe('documents', () => {
  it('warns from 30 days before expiry, and says expired the day after', () => {
    const on = (expiresOn: string) => kinds({ documents: [document({ expiresOn })] });
    expect(on('2026-12-31')).toEqual([]);
    expect(on('2026-12-30')).toEqual(['document_expiring']);
    expect(on('2026-11-30')).toEqual(['document_expiring']);
    expect(on('2026-11-29')).toEqual(['document_expired']);
  });

  it('is unread again when a warning turns into an expiry', () => {
    const idOf = (expiresOn: string, now: Date) =>
      buildInbox({ ...EMPTY, documents: [document({ expiresOn })] }, now)[0]!.id;
    expect(idOf('2026-12-01', NOW)).not.toBe(idOf('2026-12-01', new Date(2026, 11, 2, 12)));
  });

  it('never dates an entry in the future', () => {
    const items = buildInbox(
      { ...EMPTY, documents: [document({ expiresOn: '2026-12-30' })] },
      new Date(2026, 10, 30, 6),
    );
    expect(items[0]!.at.getTime()).toBeLessThanOrEqual(new Date(2026, 10, 30, 6).getTime());
  });

  it('lists a file a centre added for 90 days', () => {
    const added = (days: number) =>
      kinds({ documents: [document({ addedByCentre: 'Sample Centre', createdAt: ago(days) })] });
    expect(added(1)).toEqual(['centre_upload']);
    expect(added(91)).toEqual([]);
  });
});

describe('scheme alerts', () => {
  it('lists nothing for a scheme that is not followed', () => {
    expect(kinds({ schemes: [scheme({ applicationEndDate: '2026-12-01' })], follows: [] })).toEqual(
      [],
    );
  });

  it('makes no alert up when no date is published', () => {
    expect(schemeKinds({})).toEqual([]);
    expect(schemeKinds({ isAlwaysOpen: true, applicationStartDate: '2026-11-30' })).toEqual([]);
  });

  it('says applications opened on the published day', () => {
    expect(schemeKinds({ applicationStartDate: '2026-12-01' })).toEqual([]);
    expect(schemeKinds({ applicationStartDate: '2026-11-30' })).toEqual(['scheme_opened']);
    expect(schemeKinds({ applicationStartDate: '2026-10-01' })).toEqual([]);
  });

  it('follows the deadline from a week out to just after it', () => {
    const closing = (applicationEndDate: string) => schemeKinds({ applicationEndDate });
    expect(closing('2026-12-08')).toEqual([]);
    expect(closing('2026-12-07')).toEqual(['scheme_closing']);
    expect(closing('2026-12-01')).toEqual(['scheme_closing']);
    expect(closing('2026-11-30')).toEqual(['scheme_closes_today']);
    expect(closing('2026-11-29')).toEqual(['scheme_closed']);
    expect(closing('2026-11-22')).toEqual([]);
  });

  it('keeps to the alerts asked for', () => {
    const open = { applicationStartDate: '2026-11-30', applicationEndDate: '2026-12-03' };
    expect(schemeKinds(open, { opening: false, deadline: true })).toEqual(['scheme_closing']);
    expect(schemeKinds(open, { opening: true, deadline: false })).toEqual(['scheme_opened']);
  });

  it('does not announce an opening after the window has shut', () => {
    expect(
      schemeKinds({ applicationStartDate: '2026-11-20', applicationEndDate: '2026-11-29' }),
    ).toEqual(['scheme_closed']);
  });
});

describe('inbox copy', () => {
  const all = [
    ...buildInbox(
      {
        documents: [
          document({ expiresOn: '2026-12-10', addedByCentre: 'Sample Centre', createdAt: ago(1) }),
          document({ id: '00000000-0000-4000-8000-000000000009', expiresOn: '2026-01-01' }),
        ],
        sessions: [session(), session({ grantId: 'g2', state: 'expired', expiresAt: ago(1) })],
        requests: [
          {
            id: 'r1',
            centreName: 'Sample Centre',
            purpose: 'application_filling' as CentreAccess['purpose'],
            createdAt: ago(0),
            expiresAt: new Date(NOW.getTime() + 60_000).toISOString(),
          },
        ],
        follows: [{ slug: 'sample', opening: true, deadline: true }],
        schemes: [scheme({ applicationStartDate: '2026-11-25', applicationEndDate: '2026-12-02' })],
      },
      NOW,
    ),
    ...['2026-11-30', '2026-11-29'].flatMap((applicationEndDate) =>
      buildInbox(
        {
          ...EMPTY,
          schemes: [scheme({ applicationEndDate })],
          follows: [{ slug: 'sample', opening: false, deadline: true }],
        },
        NOW,
      ),
    ),
  ];

  it('covers every kind, newest first within a build', () => {
    expect(new Set(all.map((item) => item.kind)).size).toBe(10);
    const first = buildInbox({ ...EMPTY, sessions: [session()], documents: [document()] }, NOW);
    expect([...first].sort((a, b) => b.at.getTime() - a.at.getTime())).toEqual(first);
  });

  it.each(['en', 'hi'] as const)('resolves every entry fully in %s', (locale) => {
    const t = createTranslator(locale);
    for (const item of all) {
      const copy = inboxCopy(item, t, locale);
      for (const text of [copy.title, copy.body, t(`inbox.sections.${sectionOf(item.kind)}`)]) {
        expect(text, item.kind).not.toMatch(/inbox\.|\{\w+\}/);
      }
    }
  });

  it('opens the thing each entry is about', () => {
    for (const item of all) {
      const target = JSON.stringify(inboxTarget(item));
      const section = sectionOf(item.kind);
      expect(target).toContain(
        section === 'access'
          ? '/centre-access'
          : section === 'schemes'
            ? '/opportunity'
            : '/document-details',
      );
    }
  });
});
