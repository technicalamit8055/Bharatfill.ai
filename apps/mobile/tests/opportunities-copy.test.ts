/**
 * Guards the Opportunities and inbox copy: both catalogues hold the same keys with the same
 * placeholders, and every key built from a window, a condition or a category resolves.
 */

import {
  BUILT_IN_SCHEMES,
  EMPTY_CITIZEN_PROFILE,
  matchCitizenOpportunities,
  RESERVATION_CATEGORIES,
  SCHEME_GENDERS,
  type CitizenCheck,
  type CitizenOpportunity,
} from '@assistigo/core';
import { describe, expect, it } from 'vitest';

import en from '../messages/en.json';
import hi from '../messages/hi.json';
import { createTranslator, LOCALES } from '../lib/i18n';
import { checkText, windowCopy } from '../lib/opportunities/opportunity-view';

function leaves(value: unknown, path: string): [string, string][] {
  if (typeof value === 'string') return [[path, value]];
  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
    leaves(child, `${path}.${key}`),
  );
}

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

const WINDOWS: CitizenOpportunity['window'][] = [
  ...[0, 1, 5].map((daysLeft) => ({
    kind: 'closing_soon' as const,
    daysLeft,
    endDate: '2026-12-05',
  })),
  { kind: 'open', daysLeft: 20, endDate: '2026-12-20' },
  { kind: 'open', daysLeft: null, endDate: null },
  ...[1, 9].map((daysUntilOpen) => ({
    kind: 'opening' as const,
    daysUntilOpen,
    startDate: '2026-12-09',
  })),
  { kind: 'always_open' },
  { kind: 'unpublished' },
];

const CHECKS: CitizenCheck[] = [
  { code: 'age_unknown', minAge: 18, maxAge: 27 },
  { code: 'age_unknown', minAge: 18, maxAge: null },
  { code: 'age_unknown', minAge: null, maxAge: 27 },
  { code: 'age_borderline' },
  { code: 'age_relaxation', maxAge: 27 },
  { code: 'education_unknown', minLevel: 'class12' },
  { code: 'state_unknown', states: ['UP', 'BR'] },
  { code: 'category_unknown', categories: [...RESERVATION_CATEGORIES] },
  ...SCHEME_GENDERS.filter((g) => g !== 'all').map((gender): CitizenCheck => ({
    code: 'gender',
    gender,
  })),
  { code: 'income', maxAnnualIncome: 250000 },
  { code: 'trait', trait: 'farmer' },
];

describe.each(['opportunities', 'inbox'] as const)('%s copy', (namespace) => {
  const english = leaves(en[namespace], namespace);
  const hindi = new Map(leaves(hi[namespace], namespace));

  it('has the same keys in both catalogues', () => {
    expect([...hindi.keys()].sort()).toEqual(english.map(([key]) => key).sort());
  });

  it('keeps the same placeholders in both, and leaves nothing blank', () => {
    for (const [key, text] of english) {
      expect(text.trim(), key).not.toBe('');
      expect(hindi.get(key)?.trim(), key).not.toBe('');
      expect(placeholders(hindi.get(key) ?? ''), key).toEqual(placeholders(text));
    }
  });
});

describe.each(LOCALES)('matched wording in %s', (locale) => {
  const t = createTranslator(locale);

  it('words every window without a leftover key or placeholder', () => {
    for (const window of WINDOWS) {
      const { key, values } = windowCopy(window, t);
      expect(t(key, values), key).not.toMatch(/opportunities\.|\{\w+\}/);
    }
  });

  it('words every condition', () => {
    for (const check of CHECKS) {
      expect(checkText(check, t, locale), check.code).not.toMatch(/opportunities\.|\{\w+\}/);
    }
  });

  it('words every condition the built-in catalogue can raise', () => {
    for (const match of matchCitizenOpportunities(EMPTY_CITIZEN_PROFILE, BUILT_IN_SCHEMES)) {
      for (const check of match.checks) {
        expect(checkText(check, t, locale), match.scheme.slug).not.toMatch(
          /opportunities\.|\{\w+\}/,
        );
      }
    }
  });

  it('never tells a citizen they are eligible', () => {
    const copy = leaves((locale === 'en' ? en : hi).opportunities, 'o').map(([, text]) => text);
    expect(copy.join(' ')).not.toMatch(/you are eligible|you qualify|आप पात्र हैं/i);
  });
});
