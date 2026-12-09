/**
 * Guards the Connect tab copy: every key the screen renders, including the ones built from a
 * help topic, a centre's services, Cyber cafe access or an unavailable feature, must resolve in
 * both catalogues — and keep the placeholders the screen fills in.
 */

import { describe, expect, it } from 'vitest';

import en from '../messages/en.json';
import hi from '../messages/hi.json';
import { CSC_HELP_TOPICS, CSC_OFFERINGS, WEEKDAYS } from '../lib/connect/connect-screen';
import { NEARBY_VIEWS } from '../lib/connect/nearby-search';

const RENDERED_KEYS = [
  'share.title',
  'connect.heading',
  'connect.subtitle',
  'connect.help',
  'connect.about.title',
  'connect.about.body',
  'connect.hero.title',
  'connect.hero.body',
  'connect.hero.action',
  ...Object.keys(en.connect.access).map((key) => `connect.access.${key}`),
  // A live session on Cyber cafe access, as on Centre access.
  'centreAccess.unknownCentre',
  'centreAccess.trustedBadge',
  'centreAccess.stop',
  'centreAccess.stopLabel',
  'centreAccess.left.days',
  'centreAccess.left.hours',
  'centreAccess.left.minutes',
  'centreAccess.left.none',
  'common.loading',
  'common.retry',
  ...Object.keys(en.connect.nearby).map((key) => `connect.nearby.${key}`),
  ...Object.entries(en.connect.finder)
    .filter(([, value]) => typeof value === 'string')
    .map(([key]) => `connect.finder.${key}`),
  ...Object.keys(en.connect.finder.failed).map((reason) => `connect.finder.failed.${reason}`),
  ...NEARBY_VIEWS.map((view) => `connect.finder.views.${view}`),
  ...CSC_OFFERINGS.map((offering) => `connect.offerings.${offering}`),
  'connect.services.title',
  'connect.services.viewAll',
  ...CSC_HELP_TOPICS.flatMap((topic) => [
    `connect.services.${topic}.title`,
    `connect.services.${topic}.caption`,
  ]),
  // A centre's buttons, on Nearby and centre details (lib/connect/use-centre-actions.ts).
  ...Object.keys(en.connect.links).map((key) => `connect.links.${key}`),
  ...Object.keys(en.connect.alert).map((key) => `connect.alert.${key}`),
  ...Object.keys(en.connect.share).map((key) => `connect.share.${key}`),
  ...CSC_OFFERINGS.map((offering) => `connect.serviceInfo.${offering}`),
  'connect.serviceInfo.askFirst',
  'common.cancel',
  'common.close',
  ...Object.entries(en.connect.centre)
    .filter(([, value]) => typeof value === 'string')
    .map(([key]) => `connect.centre.${key}`),
  ...WEEKDAYS.map((day) => `connect.centre.weekdays.${day}`),
  ...CSC_OFFERINGS.flatMap((offering) => [
    `connect.centre.offerings.${offering}.title`,
    `connect.centre.offerings.${offering}.caption`,
  ]),
  'common.errorTitle',
  'common.comingSoon',
  'common.ok',
];

/** Keys whose copy must keep a placeholder the screen interpolates. */
const PLACEHOLDERS: Record<string, readonly string[]> = {
  'connect.nearby.distanceMeters': ['{distance}'],
  'connect.nearby.distanceKm': ['{distance}'],
  'connect.nearby.moreServices': ['{count}'],
  'connect.nearby.page': ['{page}', '{count}'],
  'connect.nearby.distanceMetersShort': ['{distance}'],
  'connect.nearby.distanceKmShort': ['{distance}'],
  'connect.finder.within': ['{km}'],
  'connect.finder.filtersActive': ['{count}'],
  'connect.finder.bookmark': ['{name}'],
  'connect.finder.unbookmark': ['{name}'],
  'connect.finder.directionsTo': ['{name}'],
  'connect.finder.connectTo': ['{name}'],
  'connect.finder.notifyFor': ['{name}'],
  'connect.centre.photo': ['{name}', '{page}', '{count}'],
  'connect.centre.call': ['{phone}'],
  'connect.centre.range': ['{from}', '{to}'],
  'connect.centre.am': ['{time}'],
  'connect.centre.pm': ['{time}'],
  'connect.access.more': ['{count}'],
  'connect.centre.dayLine': ['{day}', '{times}'],
  'connect.links.callTitle': ['{name}'],
  'connect.links.callBody': ['{phone}'],
  'connect.alert.openNowBody': ['{name}'],
  'connect.alert.notificationBody': ['{name}'],
  'connect.alert.setBody': ['{name}', '{when}'],
  'connect.alert.today': ['{time}'],
  'connect.alert.tomorrow': ['{time}'],
  'connect.alert.onDay': ['{day}', '{time}'],
  'connect.share.title': ['{name}'],
};

function lookup(dictionary: unknown, key: string): unknown {
  return key.split('.').reduce<unknown>((current, part) => {
    if (!current || typeof current !== 'object') return undefined;
    return (current as Record<string, unknown>)[part];
  }, dictionary);
}

describe('connect copy', () => {
  it.each([
    ['en', en],
    ['hi', hi],
  ])('resolves every rendered key in %s', (_locale, dictionary) => {
    for (const key of RENDERED_KEYS) {
      const value = lookup(dictionary, key);
      expect(typeof value, key).toBe('string');
      expect((value as string).trim().length, key).toBeGreaterThan(0);
    }
  });

  it.each([
    ['en', en],
    ['hi', hi],
  ])('keeps the interpolation placeholders in %s', (_locale, dictionary) => {
    for (const [key, placeholders] of Object.entries(PLACEHOLDERS)) {
      for (const placeholder of placeholders) {
        expect(lookup(dictionary, key), key).toContain(placeholder);
      }
    }
  });

  it('defines the same connect keys in Hindi as in English', () => {
    const keys = (value: unknown, prefix = ''): string[] =>
      value && typeof value === 'object'
        ? Object.entries(value).flatMap(([key, child]) => keys(child, `${prefix}${key}.`))
        : [prefix.slice(0, -1)];
    expect(keys(hi.connect).sort()).toEqual(keys(en.connect).sort());
  });

  it('tells the citizen how much of their location is used before asking for it', () => {
    expect(en.connect.finder.idle).toMatch(/about 1 km/i);
    expect(hi.connect.finder.idle).toMatch(/1 km/);
  });

  it('says Connect shares nothing by itself and can be stopped', () => {
    expect(en.connect.share.body).toMatch(/mobile number/i);
    expect(en.connect.share.body).toMatch(/stop it at any time/i);
  });

  it('credits Google for the listings', () => {
    expect(en.connect.finder.attribution).toMatch(/Google Maps/);
  });

  it('offers no placeholder actions on the Connect tab', () => {
    expect(en.connect).not.toHaveProperty('actions');
    expect(en.connect).not.toHaveProperty('unavailable');
  });
});
