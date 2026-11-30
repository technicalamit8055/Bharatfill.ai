/**
 * Opportunities: the sealed record, the public feed, reminder planning, the wording helpers and
 * the way back from adding a document.
 */

import { BUILT_IN_SCHEMES, toCitizenFeedScheme, type SchemeSchedule } from '@assistigo/core';
import { describe, expect, it } from 'vitest';

import { originParam, parseScanGoal } from '../lib/checklist/scan-goal';
import { createTranslator } from '../lib/i18n';
import { parseBirthYear } from '../lib/opportunities/birth-year';
import {
  canFollow,
  EMPTY_OPPORTUNITY_RECORD,
  followOf,
  MAX_FOLLOWS,
  MAX_SEEN,
  parseOpportunityRecord,
  serialiseOpportunityRecord,
  withFollow,
  withProfile,
  withRoomFor,
  withSeen,
} from '../lib/opportunities/opportunity-record';
import { formatRupees, matchingDay, readinessOf } from '../lib/opportunities/opportunity-view';
import { planReminders, reminderChanges } from '../lib/opportunities/reminder-plan';
import {
  catalogueOf,
  fetchSchemeFeed,
  isFeedStale,
  needsRefresh,
  parseSchemeFeedCache,
} from '../lib/opportunities/scheme-feed';

const BASE = BUILT_IN_SCHEMES[0]!;
/** 30 November 2026, 8 am on the phone. */
const NOW = new Date(2026, 10, 30, 8, 0, 0);

function entry(schedule: Partial<SchemeSchedule>, slug = BASE.slug) {
  return toCitizenFeedScheme({
    ...BASE,
    slug,
    schedule: { ...BASE.schedule, isAlwaysOpen: false, ...schedule },
  })!;
}

function dated(schedule: Partial<SchemeSchedule>, slug = BASE.slug) {
  return catalogueOf({ fetchedAt: NOW.toISOString(), schemes: [entry(schedule, slug)] });
}

const both = (slug = BASE.slug) => ({ slug, opening: true, deadline: true });

describe('opportunity record', () => {
  const profile = {
    birthYear: 2002,
    educationLevel: 'graduation',
    state: 'UP',
    category: null,
  } as const;

  it('round-trips as ASCII, so it can be sealed without a text encoder', () => {
    const record = withSeen(withProfile(EMPTY_OPPORTUNITY_RECORD, profile), ['a.1']);
    const text = serialiseOpportunityRecord(record);
    expect([...text].every((character) => character.charCodeAt(0) < 128)).toBe(true);
    expect(parseOpportunityRecord(text)).toEqual(record);
  });

  it('refuses anything that is not a record', () => {
    expect(parseOpportunityRecord('not json')).toBeNull();
    expect(parseOpportunityRecord('{"version":2}')).toBeNull();
    expect(
      parseOpportunityRecord(
        JSON.stringify({ ...EMPTY_OPPORTUNITY_RECORD, profile: { birthYear: 'x' } }),
      ),
    ).toBeNull();
  });

  it('stops following a scheme when both alerts are off', () => {
    const followed = withFollow(EMPTY_OPPORTUNITY_RECORD, both('pm-kisan'));
    expect(followOf(followed, 'pm-kisan')).toEqual(both('pm-kisan'));
    expect(
      withFollow(followed, { slug: 'pm-kisan', opening: false, deadline: false }).follows,
    ).toEqual([]);
  });

  it('caps follows, but still lets one already followed change', () => {
    let record = EMPTY_OPPORTUNITY_RECORD;
    for (let index = 0; index < MAX_FOLLOWS; index += 1) {
      record = withFollow(record, both(`scheme-${index}`));
    }
    expect(canFollow(record, 'one-more')).toBe(false);
    expect(withFollow(record, both('one-more'))).toBe(record);
    expect(canFollow(record, 'scheme-0')).toBe(true);
  });

  it('makes room only when full, by dropping schemes no longer listed', () => {
    let record = withFollow(EMPTY_OPPORTUNITY_RECORD, both('withdrawn'));
    expect(withRoomFor(record, 'new-one', new Set())).toBe(record);
    for (let index = 1; index < MAX_FOLLOWS; index += 1) {
      record = withFollow(record, both(`scheme-${index}`));
    }
    const listed = new Set(record.follows.map((f) => f.slug).filter((s) => s !== 'withdrawn'));
    expect(canFollow(withRoomFor(record, 'new-one', listed), 'new-one')).toBe(true);
  });

  it('remembers the newest seen ids only, and writes nothing for old ones', () => {
    const record = withSeen(
      EMPTY_OPPORTUNITY_RECORD,
      Array.from({ length: MAX_SEEN + 5 }, (_, index) => `id-${index}`),
    );
    expect(record.seen).toHaveLength(MAX_SEEN);
    expect(record.seen[0]).toBe('id-5');
    expect(withSeen(record, ['id-100'])).toBe(record);
  });
});

describe('scheme feed', () => {
  const response =
    (body: unknown, ok = true) =>
    async () => ({ ok, json: async () => body });

  it('sends no token, parameter or body', async () => {
    const calls: unknown[][] = [];
    await fetchSchemeFeed('https://example.test', NOW, async (...args) => {
      calls.push(args);
      return { ok: true, json: async () => ({ data: { schemes: [] } }) };
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]![0]).toBe('https://example.test/api/citizen/schemes');
    expect(Object.keys(calls[0]![1] as object).sort()).toEqual(['method', 'signal']);
  });

  it('keeps the good entries when one is bad', async () => {
    const good = entry({ applicationEndDate: '2026-12-20' });
    const feed = await fetchSchemeFeed(
      'https://example.test',
      NOW,
      response({ data: { schemes: [good, { ...good, portalUrl: 'javascript:alert(1)' }] } }),
    );
    expect(feed?.schemes).toEqual([good]);
  });

  it('answers null on any failure, so the old copy is kept', async () => {
    for (const fetchImpl of [
      response({}, false),
      response({ error: {} }),
      async () => {
        throw new Error('offline');
      },
    ]) {
      expect(await fetchSchemeFeed('https://example.test', NOW, fetchImpl)).toBeNull();
    }
  });

  it('lays published dates over the built-ins, which carry none', () => {
    expect(BUILT_IN_SCHEMES.every((s) => s.schedule.applicationEndDate === null)).toBe(true);
    const catalogue = dated({ applicationEndDate: '2026-12-20' });
    expect(catalogue).toHaveLength(BUILT_IN_SCHEMES.length);
    expect(catalogue.find((s) => s.slug === BASE.slug)?.schedule.applicationEndDate).toBe(
      '2026-12-20',
    );
    expect(catalogueOf(null)).toBe(BUILT_IN_SCHEMES);
  });

  it('reads its cache, and refuses a damaged one', () => {
    const feed = { fetchedAt: NOW.toISOString(), schemes: [entry({})] };
    expect(parseSchemeFeedCache(JSON.stringify(feed))).toEqual(feed);
    expect(parseSchemeFeedCache('{')).toBeNull();
  });

  it('knows when a copy is old', () => {
    const feed = { fetchedAt: NOW.toISOString(), schemes: [] };
    const after = (hours: number) => new Date(NOW.getTime() + hours * 3_600_000);
    expect(needsRefresh(null, NOW)).toBe(true);
    expect(needsRefresh(feed, after(0.5))).toBe(false);
    expect(needsRefresh(feed, after(2))).toBe(true);
    expect(needsRefresh(feed, after(-2))).toBe(true);
    expect(isFeedStale(feed, after(24 * 6))).toBe(false);
    expect(isFeedStale(feed, after(24 * 8))).toBe(true);
  });
});

describe('planReminders', () => {
  const window = { applicationStartDate: '2026-12-01', applicationEndDate: '2026-12-31' };
  const summary = (plan: ReturnType<typeof planReminders>) =>
    plan.map((r) => [r.kind, r.at.getMonth() + 1, r.at.getDate(), r.at.getHours()]);

  it('plans the opening and three deadline reminders at 9 am from published dates', () => {
    expect(summary(planReminders([both()], dated(window), NOW, 'en'))).toEqual([
      ['opens', 12, 1, 9],
      ['closes_in_7', 12, 24, 9],
      ['closes_in_2', 12, 29, 9],
      ['closes_today', 12, 31, 9],
    ]);
  });

  it('plans only what was asked for', () => {
    const opening = { slug: BASE.slug, opening: true, deadline: false };
    expect(planReminders([opening], dated(window), NOW, 'en').map((r) => r.kind)).toEqual([
      'opens',
    ]);
  });

  it('plans nothing without dates, for an open-all-year scheme, or for an unknown one', () => {
    expect(planReminders([both()], catalogueOf(null), NOW, 'en')).toEqual([]);
    expect(planReminders([both()], dated({ ...window, isAlwaysOpen: true }), NOW, 'en')).toEqual(
      [],
    );
    expect(planReminders([both('gone')], dated(window), NOW, 'en')).toEqual([]);
  });

  it('skips times already past, and warnings that would come before the opening', () => {
    const short = { applicationStartDate: '2026-12-10', applicationEndDate: '2026-12-13' };
    expect(planReminders([both()], dated(short), NOW, 'en').map((r) => r.kind)).toEqual([
      'opens',
      'closes_in_2',
      'closes_today',
    ]);
    const nearlyOver = { applicationStartDate: '2026-11-01', applicationEndDate: '2026-12-01' };
    expect(planReminders([both()], dated(nearlyOver), NOW, 'en').map((r) => r.kind)).toEqual([
      'closes_today',
    ]);
  });

  it('replaces reminders when a date moves or the language changes', () => {
    const first = planReminders([both()], dated(window), NOW, 'en');
    const held = first.map((r) => r.id);
    expect(reminderChanges(held, first)).toEqual({ cancel: [], schedule: [] });

    const extended = planReminders(
      [both()],
      dated({ ...window, applicationEndDate: '2027-01-10' }),
      NOW,
      'en',
    );
    const moved = reminderChanges(held, extended);
    expect(moved.cancel).toHaveLength(3);
    expect(moved.schedule.map((r) => r.date)).toEqual(['2027-01-10', '2027-01-10', '2027-01-10']);

    const hindi = reminderChanges(held, planReminders([both()], dated(window), NOW, 'hi'));
    expect(hindi.cancel).toEqual(held);
    expect(hindi.schedule).toHaveLength(4);
  });

  it('cancels everything once the follow or the published dates are gone', () => {
    const held = planReminders([both()], dated(window), NOW, 'en').map((r) => r.id);
    expect(reminderChanges(held, planReminders([], dated(window), NOW, 'en')).cancel).toEqual(held);
    expect(
      reminderChanges(held, planReminders([both()], catalogueOf(null), NOW, 'en')).cancel,
    ).toEqual(held);
  });

  it('starts every id with the prefix Log out cancels by', () => {
    for (const reminder of planReminders([both()], dated(window), NOW, 'en')) {
      expect(reminder.id.startsWith('scheme.')).toBe(true);
    }
  });
});

describe('lock-screen text', () => {
  it.each(['en', 'hi'] as const)('names no document and no scheme in %s', (locale) => {
    const t = createTranslator(locale);
    for (const kind of ['opens', 'closes_in_7', 'closes_in_2', 'closes_today']) {
      for (const part of ['title', 'body']) {
        const template = t(`opportunities.notification.${kind}.${part}`);
        expect(template).not.toContain('opportunities.');
        expect([...template.matchAll(/\{(\w+)\}/g)].map((m) => m[1])).toEqual(
          part === 'body' ? ['date'] : [],
        );
      }
    }
    // Document reminders: the day only, and for a family member their relation ("Papa"), never
    // the document's name or type.
    const placeholders = (key: string) => {
      const template = t(key);
      expect(template).not.toBe(key);
      return [...template.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
    };
    for (const meaning of ['expires', 'due']) {
      expect(placeholders(`saveDocument.notification.title.${meaning}`)).toEqual([]);
      expect(placeholders(`saveDocument.notification.${meaning}`)).toEqual(['when', 'date']);
      expect(placeholders(`family.notification.${meaning}`)).toEqual(['relation', 'when', 'date']);
    }
  });
});

describe('view helpers', () => {
  it("reckons on the phone's calendar day, even just after midnight", () => {
    expect(matchingDay(new Date(2026, 10, 30, 0, 10)).toISOString()).toBe(
      '2026-11-30T12:00:00.000Z',
    );
  });

  it('groups rupees the Indian way', () => {
    expect(formatRupees(800)).toBe('₹800');
    expect(formatRupees(250000)).toBe('₹2,50,000');
    expect(formatRupees(10000000)).toBe('₹1,00,00,000');
  });

  it('counts readiness from the vault, ignoring an expired document', () => {
    const scheme = { ...BASE, eligibility: { requiredDocuments: ['aadhaar', 'photo'] as const } };
    const document = (documentType: 'aadhaar_like' | 'photo', expiresOn?: string) => ({
      id: '00000000-0000-4000-8000-000000000001',
      createdAt: '2026-01-01T00:00:00.000Z',
      source: 'scanner' as const,
      pages: [{ mimeType: 'image/jpeg' as const }],
      documentType,
      ...(expiresOn ? { expiresOn } : {}),
    });
    const of = (documents: Parameters<typeof readinessOf>[1]) =>
      readinessOf(
        { ...scheme, eligibility: { requiredDocuments: ['aadhaar', 'photo'] } },
        documents,
        NOW,
      );
    expect(of([])).toEqual({ ready: 0, total: 2 });
    expect(of([document('aadhaar_like'), document('photo', '2026-01-02')])).toEqual({
      ready: 1,
      total: 2,
    });
    expect(readinessOf({ ...BASE, eligibility: {} }, [], NOW)).toBeNull();
  });

  it('takes an optional birth year in range', () => {
    const range = { min: 1926, max: 2016 };
    expect(parseBirthYear('', range)).toBeNull();
    expect(parseBirthYear(' 2002 ', range)).toBe(2002);
    for (const bad of ['02', '2020', '1900', '20o2']) {
      expect(parseBirthYear(bad, range)).toBe('invalid');
    }
  });
});

describe('adding a document from a scheme', () => {
  it('comes back to that scheme, including one only the feed knows', () => {
    const from = originParam({ screen: 'opportunity', slug: 'district-scheme-2027' });
    expect(parseScanGoal('photo', from)?.returnTo).toEqual({
      pathname: '/opportunity',
      params: { slug: 'district-scheme-2027' },
    });
  });

  it('drops a slug that is not a slug', () => {
    expect(parseScanGoal(undefined, 'opportunity:../security')).toBeNull();
  });
});
