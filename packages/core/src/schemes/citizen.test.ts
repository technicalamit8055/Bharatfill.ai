import { describe, expect, it } from 'vitest';
import { BUILT_IN_SCHEMES } from './catalog';
import {
  applicationWindow,
  birthYearRange,
  EMPTY_CITIZEN_PROFILE,
  matchCitizenOpportunities,
  matchCitizenScheme,
  schemeFromCitizenFeed,
  toCitizenFeedScheme,
  type CitizenOpportunityProfile,
} from './citizen';
import type { SchemeDefinition, SchemeEligibilityCriteria, SchemeSchedule } from './types';

const TODAY = new Date('2026-11-30T12:00:00.000Z');

function scheme(
  eligibility: SchemeEligibilityCriteria = {},
  schedule: Partial<SchemeSchedule> = {},
  slug = 'sample',
): SchemeDefinition {
  return {
    ...BUILT_IN_SCHEMES[0]!,
    slug,
    eligibility,
    schedule: {
      applicationStartDate: null,
      applicationEndDate: null,
      isAlwaysOpen: false,
      examDate: null,
      ...schedule,
    },
  };
}

function profile(answers: Partial<CitizenOpportunityProfile>): CitizenOpportunityProfile {
  return { ...EMPTY_CITIZEN_PROFILE, ...answers };
}

const codes = (answers: Partial<CitizenOpportunityProfile>, s: SchemeDefinition) =>
  matchCitizenScheme(profile(answers), s, TODAY)?.checks.map((check) => check.code) ?? null;

describe('applicationWindow', () => {
  it('never reads a scheme without dates as open', () => {
    expect(applicationWindow(scheme(), TODAY)).toEqual({ kind: 'unpublished' });
  });

  it('counts down only from published dates', () => {
    expect(applicationWindow(scheme({}, { applicationEndDate: '2026-12-03' }), TODAY)).toEqual({
      kind: 'closing_soon',
      daysLeft: 3,
      endDate: '2026-12-03',
    });
    expect(applicationWindow(scheme({}, { applicationEndDate: '2026-12-30' }), TODAY).kind).toBe(
      'open',
    );
    expect(applicationWindow(scheme({}, { applicationStartDate: '2026-12-05' }), TODAY)).toEqual({
      kind: 'opening',
      daysUntilOpen: 5,
      startDate: '2026-12-05',
    });
  });

  it('keeps the last day open and drops the day after', () => {
    expect(
      applicationWindow(scheme({}, { applicationEndDate: '2026-11-30' }), TODAY),
    ).toMatchObject({ kind: 'closing_soon', daysLeft: 0 });
    expect(
      matchCitizenScheme(profile({}), scheme({}, { applicationEndDate: '2026-11-29' }), TODAY),
    ).toBeNull();
  });

  it('shows a permanently open scheme as such', () => {
    expect(applicationWindow(scheme({}, { isAlwaysOpen: true }), TODAY)).toEqual({
      kind: 'always_open',
    });
  });
});

describe('matchCitizenScheme', () => {
  const graduateJob = scheme({ minAge: 18, maxAge: 27, minEducationLevel: 'graduation' });

  it('is likely only when every condition is answered and met', () => {
    expect(
      matchCitizenScheme(
        profile({ birthYear: 2003, educationLevel: 'graduation' }),
        graduateJob,
        TODAY,
      )?.fit,
    ).toBe('likely');
  });

  it('asks rather than hides when nothing is answered', () => {
    expect(codes({}, graduateJob)).toEqual(['age_unknown', 'education_unknown']);
  });

  it('leaves a scheme out when an answer rules it out', () => {
    expect(codes({ educationLevel: 'class12' }, graduateJob)).toBeNull();
    expect(codes({ birthYear: 2012 }, graduateJob)).toBeNull();
    expect(codes({ birthYear: 1980 }, graduateJob)).toBeNull();
    expect(codes({ state: 'BR' }, scheme({ allowedStates: ['UP'] }))).toBeNull();
    expect(codes({ category: 'general' }, scheme({ allowedCategories: ['sc'] }))).toBeNull();
  });

  it('flags a birth year that straddles an age limit', () => {
    // Born 2008: 17 or 18 on 30 November 2026, depending on the birthday.
    expect(codes({ birthYear: 2008 }, scheme({ minAge: 18 }))).toEqual(['age_borderline']);
    expect(codes({ birthYear: 2008 }, scheme({ minAge: 17 }))).toEqual([]);
    expect(codes({ birthYear: 2008 }, scheme({ maxAge: 17 }))).toEqual(['age_borderline']);
    expect(codes({ birthYear: 2008 }, scheme({ maxAge: 18 }))).toEqual([]);
  });

  it('reckons age on the cutoff date when the scheme sets one', () => {
    const cutoff = scheme({ minAge: 18, ageCutoffDate: '2026-01-01' });
    // Born 2008: 17 on 1 January 2026 unless born on 1 January itself.
    expect(codes({ birthYear: 2008 }, cutoff)).toEqual(['age_borderline']);
    expect(codes({ birthYear: 2009 }, cutoff)).toBeNull();
  });

  it('adds the category relaxation, and does not hide one that could still apply', () => {
    const relaxed = scheme({ maxAge: 25, ageRelaxations: { obc: 3, sc: 5 } });
    // Born 1999: 26 or 27.
    expect(codes({ birthYear: 1999, category: 'obc' }, relaxed)).toEqual([]);
    expect(codes({ birthYear: 1999 }, relaxed)).toEqual(['age_relaxation']);
    expect(codes({ birthYear: 1999, category: 'general' }, relaxed)).toBeNull();
    expect(codes({ birthYear: 1990 }, relaxed)).toBeNull();
  });

  it('turns questions it never asks into conditions to check', () => {
    expect(
      codes({}, scheme({ gender: 'female', maxAnnualIncome: 200000, requiredTraits: ['farmer'] })),
    ).toEqual(['gender', 'income', 'trait']);
  });

  it('does not let a missing document decide the match', () => {
    expect(
      matchCitizenScheme(profile({}), scheme({ requiredDocuments: ['aadhaar'] }), TODAY)?.fit,
    ).toBe('likely');
  });
});

describe('matchCitizenOpportunities', () => {
  it('orders by deadline, then opening, then always open, then undated', () => {
    const list = matchCitizenOpportunities(
      EMPTY_CITIZEN_PROFILE,
      [
        scheme({}, {}, 'undated'),
        scheme({}, { isAlwaysOpen: true }, 'always'),
        scheme({}, { applicationStartDate: '2026-12-10' }, 'opening'),
        scheme({}, { applicationEndDate: '2026-12-20' }, 'later'),
        scheme({}, { applicationEndDate: '2026-12-02' }, 'soon'),
        scheme({}, { applicationEndDate: '2026-01-01' }, 'gone'),
      ],
      TODAY,
    );
    expect(list.map((match) => match.scheme.slug)).toEqual([
      'soon',
      'later',
      'opening',
      'always',
      'undated',
    ]);
  });
});

describe('feed round trip', () => {
  it('accepts every built-in and drops the operator-only fields', () => {
    for (const builtIn of BUILT_IN_SCHEMES) {
      const entry = toCitizenFeedScheme(builtIn);
      expect(entry, builtIn.slug).not.toBeNull();
      expect(entry).not.toHaveProperty('pitchTemplate');
      expect(entry).not.toHaveProperty('estimatedOperatorFee');
      expect(schemeFromCitizenFeed(entry!).slug).toBe(builtIn.slug);
    }
  });

  it('offers birth years for ages 10 to 100', () => {
    expect(birthYearRange(TODAY)).toEqual({ min: 1926, max: 2016 });
  });
});
