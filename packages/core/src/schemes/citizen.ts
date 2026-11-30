/**
 * The citizen's side of the scheme matcher (the app's "Opportunities for You").
 *
 * The operator's evaluator reads a full customer record. A citizen answers at most four optional
 * questions, so almost everything is partly unknown, and this module is careful in one
 * direction: a scheme is left out only when an answer the citizen actually gave rules it out.
 * Anything it cannot decide is shown as a condition to check. Nothing here ever says
 * "eligible" — the official notice decides that.
 *
 * Also the shape of the public scheme feed (`GET /api/citizen/schemes`), which the server
 * builds and the app validates. It carries published government rules only: no counter script,
 * no centre fee, no personal data.
 *
 * Pure: no I/O, no clock unless one is passed in.
 */

import { z } from 'zod';

import {
  ageForScheme,
  ageRelaxationFor,
  evaluateSchemeEligibility,
  resolveSchemeLifecycle,
} from './evaluator';
import { INDIAN_STATE_CODES } from './states';
import {
  EDUCATION_LEVELS,
  RESERVATION_CATEGORIES,
  schemeDefinitionSchema,
  type ReservationCategory,
  type SchemeCustomerProfile,
  type SchemeDefinition,
  type SchemeTrait,
} from './types';

// ---- Profile ---------------------------------------------------------------------------------

export const CITIZEN_MIN_AGE = 10;
export const CITIZEN_MAX_AGE = 100;

/** Every answer is optional; null means "not told", never "no". */
export const citizenOpportunityProfileSchema = z.object({
  birthYear: z.number().int().min(1900).max(2200).nullable(),
  educationLevel: z.enum(EDUCATION_LEVELS).nullable(),
  state: z.enum(INDIAN_STATE_CODES).nullable(),
  category: z.enum(RESERVATION_CATEGORIES).nullable(),
});
export type CitizenOpportunityProfile = z.infer<typeof citizenOpportunityProfileSchema>;

export const EMPTY_CITIZEN_PROFILE: CitizenOpportunityProfile = {
  birthYear: null,
  educationLevel: null,
  state: null,
  category: null,
};

export function birthYearRange(asOfDate: Date): { min: number; max: number } {
  const year = asOfDate.getUTCFullYear();
  return { min: year - CITIZEN_MAX_AGE, max: year - CITIZEN_MIN_AGE };
}

export function isEmptyCitizenProfile(profile: CitizenOpportunityProfile): boolean {
  return Object.values(profile).every((value) => value === null);
}

// ---- Application window ----------------------------------------------------------------------

/**
 * What can honestly be said about a scheme's window today. `unpublished` is the important one:
 * the operator's lifecycle calls a scheme with no dates `active`, but a citizen must not read
 * that as "open", so it is its own state here.
 */
export type ApplicationWindow =
  | { readonly kind: 'closing_soon'; readonly daysLeft: number; readonly endDate: string }
  | { readonly kind: 'open'; readonly daysLeft: number | null; readonly endDate: string | null }
  | { readonly kind: 'opening'; readonly daysUntilOpen: number; readonly startDate: string }
  | { readonly kind: 'always_open' }
  | { readonly kind: 'unpublished' }
  | { readonly kind: 'closed' };

export function applicationWindow(scheme: SchemeDefinition, asOfDate: Date): ApplicationWindow {
  const { applicationStartDate: start, applicationEndDate: end } = scheme.schedule;
  const lifecycle = resolveSchemeLifecycle(scheme.schedule, asOfDate);

  if (lifecycle.status === 'evergreen') return { kind: 'always_open' };
  if (lifecycle.status === 'closed') return { kind: 'closed' };
  if (lifecycle.status === 'upcoming' && start && lifecycle.daysUntilOpen !== null) {
    return { kind: 'opening', daysUntilOpen: lifecycle.daysUntilOpen, startDate: start };
  }
  if (lifecycle.status === 'closing_soon' && end && lifecycle.daysRemaining !== null) {
    return { kind: 'closing_soon', daysLeft: lifecycle.daysRemaining, endDate: end };
  }
  if (!start && !end) return { kind: 'unpublished' };
  return { kind: 'open', daysLeft: lifecycle.daysRemaining, endDate: end };
}

// ---- Matching --------------------------------------------------------------------------------

/** A condition the answers cannot settle. The app translates each. */
export type CitizenCheck =
  | { readonly code: 'age_unknown'; readonly minAge: number | null; readonly maxAge: number | null }
  /** The birth year alone puts them on either side of an age limit. */
  | { readonly code: 'age_borderline' }
  /** Over the usual limit, within what a relaxation not yet confirmed could add. */
  | { readonly code: 'age_relaxation'; readonly maxAge: number }
  | { readonly code: 'education_unknown'; readonly minLevel: string }
  | { readonly code: 'state_unknown'; readonly states: readonly string[] }
  | { readonly code: 'category_unknown'; readonly categories: readonly ReservationCategory[] }
  | { readonly code: 'gender'; readonly gender: string }
  | { readonly code: 'income'; readonly maxAnnualIncome: number }
  | { readonly code: 'trait'; readonly trait: SchemeTrait };

export type CitizenOpportunity = {
  readonly scheme: SchemeDefinition;
  readonly window: Exclude<ApplicationWindow, { kind: 'closed' }>;
  /** `likely`: every published condition is met by an answer. Otherwise there are `checks`. */
  readonly fit: 'likely' | 'check';
  readonly checks: readonly CitizenCheck[];
};

function evaluatorProfile(profile: CitizenOpportunityProfile): SchemeCustomerProfile {
  return {
    dateOfBirth: null,
    gender: null,
    category: profile.category,
    state: profile.state,
    annualIncome: null,
    educationLevel: profile.educationLevel,
    disabilityPercentage: null,
    // Documents are shown as readiness beside the match, and never decide it.
    availableDocuments: new Set(),
    confirmedTraits: new Set(),
  };
}

/** `ineligible`: no birthday in that year, and no relaxation, brings them inside the limits. */
function ageVerdict(
  scheme: SchemeDefinition,
  profile: CitizenOpportunityProfile,
  asOfDate: Date,
): 'ineligible' | CitizenCheck | null {
  const { minAge, maxAge, ageRelaxations } = scheme.eligibility;
  if (minAge === undefined && maxAge === undefined) return null;
  const unknown: CitizenCheck = {
    code: 'age_unknown',
    minAge: minAge ?? null,
    maxAge: maxAge ?? null,
  };
  if (profile.birthYear === null) return unknown;

  // The oldest and youngest the birth year allows.
  const oldest = ageForScheme(scheme, `${profile.birthYear}-01-01`, asOfDate);
  const youngest = ageForScheme(scheme, `${profile.birthYear}-12-31`, asOfDate);
  if (oldest === null || youngest === null) return unknown;

  if (minAge !== undefined && oldest < minAge) return 'ineligible';
  let borderline = minAge !== undefined && youngest < minAge;

  if (maxAge !== undefined) {
    const known = ageRelaxationFor(scheme, evaluatorProfile(profile)).years;
    const limit = maxAge + known;
    if (youngest > limit) {
      // Disability and gender are never asked; category may have been left out.
      const categoryYears =
        profile.category === null
          ? Math.max(
              0,
              ageRelaxations?.obc ?? 0,
              ageRelaxations?.sc ?? 0,
              ageRelaxations?.st ?? 0,
              ageRelaxations?.ews ?? 0,
            )
          : 0;
      const possible =
        limit + categoryYears + (ageRelaxations?.pwd ?? 0) + (ageRelaxations?.female ?? 0);
      return youngest > possible ? 'ineligible' : { code: 'age_relaxation', maxAge: limit };
    }
    borderline = borderline || oldest > limit;
  }
  return borderline ? { code: 'age_borderline' } : null;
}

/** One scheme against the citizen's answers; null when it is closed or an answer rules it out. */
export function matchCitizenScheme(
  profile: CitizenOpportunityProfile,
  scheme: SchemeDefinition,
  asOfDate: Date = new Date(),
): CitizenOpportunity | null {
  const window = applicationWindow(scheme, asOfDate);
  if (window.kind === 'closed') return null;

  const age = ageVerdict(scheme, profile, asOfDate);
  if (age === 'ineligible') return null;

  const { minAge: _min, maxAge: _max, ...eligibility } = scheme.eligibility;
  const result = evaluateSchemeEligibility(
    evaluatorProfile(profile),
    { ...scheme, eligibility },
    { asOfDate },
  );
  if (result.ineligibilityReasons.length > 0) return null;

  const checks: CitizenCheck[] = age ? [age] : [];
  for (const missing of result.missingRequirements) {
    switch (missing.reason) {
      case 'UNKNOWN_EDUCATION':
        checks.push({ code: 'education_unknown', minLevel: eligibility.minEducationLevel! });
        break;
      case 'UNKNOWN_STATE':
        checks.push({ code: 'state_unknown', states: eligibility.allowedStates ?? [] });
        break;
      case 'UNKNOWN_CATEGORY':
        checks.push({ code: 'category_unknown', categories: eligibility.allowedCategories ?? [] });
        break;
      case 'UNKNOWN_GENDER':
        checks.push({ code: 'gender', gender: eligibility.gender! });
        break;
      case 'UNKNOWN_INCOME':
        checks.push({ code: 'income', maxAnnualIncome: eligibility.maxAnnualIncome! });
        break;
      case 'TRAIT_NOT_CONFIRMED':
        checks.push({ code: 'trait', trait: missing.fieldKey as SchemeTrait });
        break;
      case 'UNKNOWN_DATE_OF_BIRTH':
      case 'DOCUMENT_NOT_ON_FILE':
        break;
    }
  }
  return { scheme, window, fit: checks.length === 0 ? 'likely' : 'check', checks };
}

const WINDOW_ORDER: Record<CitizenOpportunity['window']['kind'], number> = {
  closing_soon: 0,
  open: 1,
  opening: 2,
  always_open: 3,
  unpublished: 4,
};

function daysOf(window: CitizenOpportunity['window']): number {
  if (window.kind === 'closing_soon' || window.kind === 'open') {
    return window.daysLeft ?? Number.MAX_SAFE_INTEGER;
  }
  return window.kind === 'opening' ? window.daysUntilOpen : Number.MAX_SAFE_INTEGER;
}

/** Soonest deadline first, then soonest opening; likely matches before ones to check. */
export function matchCitizenOpportunities(
  profile: CitizenOpportunityProfile,
  schemes: readonly SchemeDefinition[],
  asOfDate: Date = new Date(),
): CitizenOpportunity[] {
  return schemes
    .map((scheme) => matchCitizenScheme(profile, scheme, asOfDate))
    .filter((match): match is CitizenOpportunity => match !== null)
    .sort(
      (a, b) =>
        WINDOW_ORDER[a.window.kind] - WINDOW_ORDER[b.window.kind] ||
        daysOf(a.window) - daysOf(b.window) ||
        Number(a.fit === 'check') - Number(b.fit === 'check') ||
        a.scheme.title.en.localeCompare(b.scheme.title.en),
    );
}

// ---- Public feed -----------------------------------------------------------------------------

const httpsUrlSchema = z
  .string()
  .url()
  .refine((value) => /^https:\/\//i.test(value), 'validation.url_not_https');

export const citizenFeedSchemeSchema = schemeDefinitionSchema
  .pick({
    slug: true,
    category: true,
    title: true,
    shortDescription: true,
    benefitsSummary: true,
    benefitHighlight: true,
    portalName: true,
    schedule: true,
    eligibility: true,
  })
  .extend({ portalUrl: httpsUrlSchema, officialNotificationUrl: httpsUrlSchema.nullable() });
export type CitizenFeedScheme = z.infer<typeof citizenFeedSchemeSchema>;

/** The citizen's copy of a scheme: only the fields the feed may carry. Null if one is invalid. */
export function toCitizenFeedScheme(scheme: SchemeDefinition): CitizenFeedScheme | null {
  const parsed = citizenFeedSchemeSchema.safeParse(scheme);
  return parsed.success ? parsed.data : null;
}

/** A feed entry as the matcher reads it. The operator-only fields are empty, and never shown. */
export function schemeFromCitizenFeed(entry: CitizenFeedScheme): SchemeDefinition {
  const none = { en: entry.title.en, hi: entry.title.hi };
  return {
    ...(entry as Omit<
      SchemeDefinition,
      'id' | 'estimatedOperatorFee' | 'pitchTemplate' | 'upcomingPitchTemplate'
    >),
    id: entry.slug,
    estimatedOperatorFee: 0,
    pitchTemplate: none,
    upcomingPitchTemplate: none,
  };
}
