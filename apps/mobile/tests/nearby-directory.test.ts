/**
 * The live nearby-centre finder: opening hours, the directory client (what leaves the phone),
 * the store's permission flow, the centre buttons' links and the finder's status copy.
 * Made-up sample listings only — no real centres or people.
 */

import type { NearbyCentreListing, OpeningPeriod } from '@assistigo/core';
import { describe, expect, it, vi } from 'vitest';

import {
  alertTimeLabel,
  centreAlertId,
  dialUrl,
  directionsUrl,
} from '../lib/connect/centre-actions';
import {
  centresFromListings,
  type DirectoryFetch,
  distanceBetween,
  fetchNearbyListings,
  nearbyUrl,
} from '../lib/connect/centre-directory';
import type { NearbyCentres } from '../lib/connect/connect-screen';
import { createNearbyStore, type NearbyStoreDeps } from '../lib/connect/nearby-store';
import { nearbyStatusCopy } from '../lib/connect/nearby-status';
import {
  isOpenAt,
  nextOpening,
  periodsFromSummary,
  summariseHours,
  weeklyLines,
} from '../lib/connect/opening-hours';
import { createTranslator } from '../lib/i18n';
import { parseSupportEmail, supportMailto } from '../lib/legal/links';

const t = createTranslator('en');

/** Mon–Sat 09:00–18:00. Day 0 = Sunday. */
const WEEKDAYS_9_TO_6: OpeningPeriod[] = [1, 2, 3, 4, 5, 6].map((day) => ({
  open: { day, minute: 540 },
  close: { day, minute: 1080 },
}));

/** 2026-12-07 is a Monday; the phone's own clock. */
const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, 6 + day, hour, minute);

const HERE = { latitude: 25.5561, longitude: 84.6632 };

function listing(overrides: Partial<NearbyCentreListing> = {}): NearbyCentreListing {
  return {
    id: 'ChIJsample0001',
    name: 'Sample CSC Centre',
    address: 'Main Road, Sampletown',
    fullAddress: 'Main Road, Sampletown, Sample District, Bihar 800001, India',
    latitude: 25.566,
    longitude: 84.6632,
    phone: '098765 43210',
    periods: WEEKDAYS_9_TO_6,
    mapsUrl: 'https://maps.google.com/?cid=1',
    ...overrides,
  };
}

describe('opening hours', () => {
  it('knows when a centre is open', () => {
    expect(isOpenAt(WEEKDAYS_9_TO_6, at(1, 10))).toBe(true);
    expect(isOpenAt(WEEKDAYS_9_TO_6, at(1, 18))).toBe(false);
    expect(isOpenAt(WEEKDAYS_9_TO_6, at(0, 10))).toBe(false);
  });

  it('handles a period past midnight and a round-the-clock listing', () => {
    const lateSaturday: OpeningPeriod[] = [
      { open: { day: 6, minute: 1200 }, close: { day: 0, minute: 120 } },
    ];
    expect(isOpenAt(lateSaturday, at(0, 1))).toBe(true);
    expect(isOpenAt(lateSaturday, at(6, 21))).toBe(true);
    expect(isOpenAt(lateSaturday, at(0, 3))).toBe(false);
    expect(isOpenAt([{ open: { day: 0, minute: 0 }, close: null }], at(3, 3))).toBe(true);
  });

  it('finds the next opening, over the weekend too', () => {
    expect(nextOpening(WEEKDAYS_9_TO_6, at(1, 7, 30))).toEqual(at(1, 9));
    expect(nextOpening(WEEKDAYS_9_TO_6, at(1, 19))).toEqual(at(2, 9));
    // Saturday evening → Monday 9:00 (Sunday closed).
    expect(nextOpening(WEEKDAYS_9_TO_6, at(6, 19))).toEqual(at(8, 9));
    expect(nextOpening([{ open: { day: 0, minute: 0 }, close: null }], at(1, 1))).toBeNull();
    expect(nextOpening([], at(1, 1))).toBeNull();
  });

  it('summarises a regular week in one line and refuses an irregular one', () => {
    expect(summariseHours(WEEKDAYS_9_TO_6)).toEqual({
      firstDay: 'mon',
      lastDay: 'sat',
      opens: '09:00',
      closes: '18:00',
    });
    const shortSaturday = WEEKDAYS_9_TO_6.map((period) =>
      period.open.day === 6 ? { ...period, close: { day: 6, minute: 780 } } : period,
    );
    expect(summariseHours(shortSaturday)).toBeNull();
    const gap = WEEKDAYS_9_TO_6.filter((period) => period.open.day !== 3);
    expect(summariseHours(gap)).toBeNull();
  });

  it('lists every day when the week does not fit one line', () => {
    const lines = weeklyLines(
      WEEKDAYS_9_TO_6.filter((period) => period.open.day !== 3),
      t,
    );
    expect(lines).toHaveLength(7);
    expect(lines[0]).toBe('Mon · 9:00 AM - 6:00 PM');
    expect(lines[2]).toBe('Wed · Closed');
    expect(lines[6]).toBe('Sun · Closed');
    expect(weeklyLines([{ open: { day: 0, minute: 0 }, close: null }], t)).toEqual([
      'Open 24 hours',
    ]);
  });

  it('turns a sample one-line summary back into periods', () => {
    expect(
      periodsFromSummary({ firstDay: 'mon', lastDay: 'sat', opens: '09:00', closes: '18:00' }),
    ).toEqual(WEEKDAYS_9_TO_6);
  });
});

describe('directory client', () => {
  it('sends only the point rounded to 0.01°, with no token', async () => {
    expect(nearbyUrl('https://app.example.in', HERE)).toBe(
      'https://app.example.in/api/citizen/centres/nearby?lat=25.56&lng=84.66',
    );
    const fetchImpl = vi.fn<DirectoryFetch>(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        data: {
          origin: { latitude: 25.56, longitude: 84.66 },
          centres: [listing()],
          source: 'google',
        },
      }),
    }));
    const result = await fetchNearbyListings('https://app.example.in', HERE, fetchImpl);
    expect(result.ok).toBe(true);
    const [, init] = fetchImpl.mock.calls[0]!;
    expect(Object.keys(init.headers)).toEqual(['accept']);
  });

  it.each([
    [429, 'rate_limited'],
    [400, 'outside_india'],
    [503, 'unavailable'],
  ] as const)('reads a %i as %s', async (status, reason) => {
    const fetchImpl: DirectoryFetch = async () => ({ ok: false, status, json: async () => ({}) });
    expect(await fetchNearbyListings('https://x.in', HERE, fetchImpl)).toEqual({
      ok: false,
      reason,
    });
  });

  it('reads a network failure and a malformed reply', async () => {
    const offline: DirectoryFetch = async () => {
      throw new TypeError('Network request failed');
    };
    expect(await fetchNearbyListings('https://x.in', HERE, offline)).toEqual({
      ok: false,
      reason: 'network',
    });
    const garbled: DirectoryFetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({ data: { centres: 'x' } }),
    });
    expect(await fetchNearbyListings('https://x.in', HERE, garbled)).toEqual({
      ok: false,
      reason: 'unavailable',
    });
  });

  it('measures distance from the exact position on the phone and sorts nearest first', () => {
    const centres = centresFromListings(
      [listing({ id: 'far', latitude: 25.6 }), listing({ id: 'near', periods: null, phone: null })],
      HERE,
      at(1, 10),
    );
    expect(centres.map((centre) => centre.id)).toEqual(['near', 'far']);
    expect(centres[0]?.distanceMeters).toBe(
      Math.round(distanceBetween(HERE, { latitude: 25.566, longitude: 84.6632 })),
    );
    expect(centres[0]).toMatchObject({
      openNow: null,
      hours: null,
      verified: false,
      source: 'google',
      offerings: [],
    });
    expect(centres[1]).toMatchObject({ openNow: true, region: 'Sample District, Bihar 800001' });
  });
});

describe('nearby store', () => {
  type Permission = { granted: boolean; canAskAgain: boolean };

  function fakeLocation(options: { current: Permission; asked?: Permission; services?: boolean }) {
    const requestForegroundPermissionsAsync = vi.fn(async () => options.asked ?? options.current);
    const getCurrentPositionAsync = vi.fn(async () => ({ coords: HERE }));
    const module = {
      Accuracy: { Balanced: 3 },
      getForegroundPermissionsAsync: vi.fn(async () => options.current),
      requestForegroundPermissionsAsync,
      hasServicesEnabledAsync: vi.fn(async () => options.services ?? true),
      getCurrentPositionAsync,
    };
    return { module, requestForegroundPermissionsAsync, getCurrentPositionAsync };
  }

  function store(
    location: ReturnType<typeof fakeLocation>,
    apiUrl: string | null = 'https://x.in',
  ) {
    const fetchImpl = vi.fn<DirectoryFetch>(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        data: {
          origin: { latitude: 25.56, longitude: 84.66 },
          centres: [listing()],
          source: 'google',
        },
      }),
    }));
    const deps: NearbyStoreDeps = {
      apiUrl,
      location: async () =>
        location.module as unknown as Awaited<ReturnType<NearbyStoreDeps['location']>>,
      fetchImpl,
      now: () => at(1, 10),
    };
    return { nearby: createNearbyStore(deps), fetchImpl };
  }

  it('is unavailable without a dashboard', () => {
    expect(
      store(
        fakeLocation({ current: { granted: true, canAskAgain: true } }),
        null,
      ).nearby.snapshot(),
    ).toEqual({
      status: 'unavailable',
    });
  });

  it('never prompts on resume, and stays idle without permission', async () => {
    const location = fakeLocation({ current: { granted: false, canAskAgain: true } });
    const { nearby, fetchImpl } = store(location);
    await nearby.resume();
    expect(location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(nearby.snapshot().status).toBe('idle');
  });

  it('searches on resume when location was allowed before', async () => {
    const { nearby } = store(fakeLocation({ current: { granted: true, canAskAgain: true } }));
    await nearby.resume();
    const state = nearby.snapshot();
    expect(state.status).toBe('ready');
    if (state.status === 'ready') expect(state.centres).toHaveLength(1);
  });

  it('asks on locate, and reports a refusal', async () => {
    const location = fakeLocation({
      current: { granted: false, canAskAgain: true },
      asked: { granted: false, canAskAgain: false },
    });
    const { nearby, fetchImpl } = store(location);
    await nearby.locate();
    expect(location.requestForegroundPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(nearby.snapshot()).toEqual({ status: 'denied', canAskAgain: false });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('says when the phone has location switched off', async () => {
    const location = fakeLocation({
      current: { granted: true, canAskAgain: true },
      services: false,
    });
    const { nearby } = store(location);
    await nearby.locate();
    expect(nearby.snapshot()).toEqual({ status: 'location_off' });
    expect(location.getCurrentPositionAsync).not.toHaveBeenCalled();
  });

  it('runs one search at a time', async () => {
    const { nearby, fetchImpl } = store(
      fakeLocation({ current: { granted: true, canAskAgain: true } }),
    );
    await Promise.all([nearby.locate(), nearby.locate()]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe('centre buttons', () => {
  const centre = {
    id: 'ChIJsample0001',
    coordinates: { latitude: 25.566, longitude: 84.6632 },
    source: 'google' as const,
  };

  it('hands Google Maps the centre, never the citizen', () => {
    expect(directionsUrl(centre)).toBe(
      'https://www.google.com/maps/dir/?api=1&destination=25.566000,84.663200&destination_place_id=ChIJsample0001',
    );
    expect(directionsUrl({ ...centre, source: 'sample' })).not.toContain('place_id');
  });

  it('builds a dialler link from a listed number only', () => {
    expect(dialUrl('098765 43210')).toBe('tel:09876543210');
    expect(dialUrl('+91 98765 43210')).toBe('tel:+919876543210');
    expect(dialUrl('12')).toBeNull();
    expect(dialUrl(null)).toBeNull();
  });

  it('schedules one alert per centre under a safe id', () => {
    expect(centreAlertId({ id: 'ChIJ/sample:0001' })).toBe('centre-open-ChIJsample0001');
  });

  it('reads the alert time as today, tomorrow or a weekday', () => {
    expect(alertTimeLabel(at(1, 9), at(1, 7), t)).toBe('today at 9:00 AM');
    expect(alertTimeLabel(at(2, 9), at(1, 19), t)).toBe('tomorrow at 9:00 AM');
    expect(alertTimeLabel(at(8, 9), at(6, 19), t)).toBe('Mon at 9:00 AM');
  });
});

describe('finder status', () => {
  const cases: [NearbyCentres, string, string | null][] = [
    [{ status: 'idle' }, 'connect.finder.idle', 'locate'],
    [{ status: 'locating' }, 'connect.finder.locating', null],
    [{ status: 'denied', canAskAgain: true }, 'connect.finder.denied', 'locate'],
    [{ status: 'denied', canAskAgain: false }, 'connect.finder.deniedForGood', 'settings'],
    [{ status: 'failed', reason: 'network' }, 'connect.finder.failed.network', 'locate'],
    [{ status: 'failed', reason: 'outside_india' }, 'connect.finder.failed.outside_india', null],
    [{ status: 'unavailable' }, 'connect.nearby.unavailable', null],
  ];

  it.each(cases)('%o says %s', (nearby, messageKey, action) => {
    const copy = nearbyStatusCopy(nearby);
    expect(copy.messageKey).toBe(messageKey);
    expect(copy.action?.kind ?? null).toBe(action);
    expect(t(copy.messageKey)).not.toBe(copy.messageKey);
  });
});

describe('support email', () => {
  it('accepts an address and refuses anything else', () => {
    expect(parseSupportEmail(' help@example.in ')).toBe('help@example.in');
    expect(parseSupportEmail('not an email')).toBeNull();
    expect(parseSupportEmail(undefined)).toBeNull();
    expect(supportMailto('help@example.in', 'BharatDoc help')).toBe(
      'mailto:help@example.in?subject=BharatDoc%20help',
    );
  });
});
