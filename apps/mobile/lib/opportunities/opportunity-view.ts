/**
 * How the Opportunities screens describe a match: the day matching is reckoned on, the wording
 * of an application window and of each condition to check, and readiness against the vault.
 *
 * Pure, so it is unit tested.
 */

import {
  EDUCATION_LEVEL_LABELS,
  isIndianStateCode,
  SCHEME_TRAIT_LABELS,
  stateLabel,
  type CitizenCheck,
  type CitizenOpportunity,
  type EducationLevel,
  type SchemeDefinition,
} from '@assistigo/core';

import { checklistProgress, formChecklist, type ChecklistProgress } from '../checklist/checklist';
import type { Locale, Translate } from '../i18n';
import { formatDateOfBirth, MONTH_KEYS } from '../profile/date-of-birth';
import type { VaultDocument } from '../vault/vault-index';

/**
 * Today on the phone's calendar, at midday UTC. The matcher counts days in UTC, which would
 * otherwise still be on yesterday until 05:30 in India.
 */
export function matchingDay(now: Date): Date {
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate(), 12));
}

/** "15 December 2026" in the app's language. */
export function dateLabel(isoDate: string, t: Translate): string {
  const months = MONTH_KEYS.map((key) => t(`profileSetup.months.${key}`));
  return formatDateOfBirth(isoDate, months) ?? isoDate;
}

export type WindowTone = 'urgent' | 'open' | 'upcoming' | 'plain';

export type WindowCopy = {
  readonly key: string;
  readonly values: Record<string, string | number>;
  readonly tone: WindowTone;
};

export function windowCopy(window: CitizenOpportunity['window'], t: Translate): WindowCopy {
  const copy = (name: string, tone: WindowTone, values: Record<string, string | number> = {}) => ({
    key: `opportunities.window.${name}`,
    values,
    tone,
  });
  switch (window.kind) {
    case 'closing_soon': {
      const date = dateLabel(window.endDate, t);
      if (window.daysLeft === 0) return copy('closesToday', 'urgent', { date });
      return window.daysLeft === 1
        ? copy('closesTomorrow', 'urgent', { date })
        : copy('closesInDays', 'urgent', { days: window.daysLeft, date });
    }
    case 'open':
      return window.endDate && window.daysLeft !== null
        ? copy('closesInDays', 'open', {
            days: window.daysLeft,
            date: dateLabel(window.endDate, t),
          })
        : copy('openNoLastDate', 'open');
    case 'opening': {
      const date = dateLabel(window.startDate, t);
      return window.daysUntilOpen === 1
        ? copy('opensTomorrow', 'upcoming', { date })
        : copy('opensInDays', 'upcoming', { days: window.daysUntilOpen, date });
    }
    case 'always_open':
      return copy('alwaysOpen', 'open');
    case 'unpublished':
      return copy('unpublished', 'plain');
  }
}

/** One condition the citizen has to check, as a sentence. */
export function checkText(check: CitizenCheck, t: Translate, locale: Locale): string {
  const say = (key: string, values?: Record<string, string | number>) =>
    t(`opportunities.checks.${key}`, values);
  switch (check.code) {
    case 'age_unknown':
      if (check.minAge !== null && check.maxAge !== null) {
        return say('ageBetween', { min: check.minAge, max: check.maxAge });
      }
      return check.minAge !== null
        ? say('ageFrom', { min: check.minAge })
        : say('ageUpTo', { max: check.maxAge ?? 0 });
    case 'age_borderline':
      return say('ageBorderline');
    case 'age_relaxation':
      return say('ageRelaxation', { max: check.maxAge });
    case 'education_unknown':
      return say('education', {
        level: EDUCATION_LEVEL_LABELS[check.minLevel as EducationLevel]?.[locale] ?? check.minLevel,
      });
    case 'state_unknown':
      return say('state', {
        states: check.states
          .map((code) => (isIndianStateCode(code) ? stateLabel(code)[locale] : code))
          .join(', '),
      });
    case 'category_unknown':
      return say('category', {
        categories: check.categories.map((c) => t(`opportunities.categories.${c}`)).join(', '),
      });
    case 'gender':
      return say(`gender.${check.gender}`);
    case 'income':
      return say('income', { amount: formatRupees(check.maxAnnualIncome) });
    case 'trait':
      return say('trait', { trait: SCHEME_TRAIT_LABELS[check.trait][locale] });
  }
}

/** Indian digit grouping (2,50,000), without relying on the phone's Intl data. */
export function formatRupees(amount: number): string {
  const digits = String(Math.trunc(amount));
  if (digits.length <= 3) return `₹${digits}`;
  const head = digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `₹${head},${digits.slice(-3)}`;
}

/** How many of the documents the scheme usually asks for are in the vault. Null: it lists none. */
export function readinessOf(
  scheme: SchemeDefinition,
  documents: readonly VaultDocument[],
  now: Date,
): ChecklistProgress | null {
  const items = formChecklist(scheme, documents, now);
  return items.length > 0 ? checklistProgress(items) : null;
}
