import { describe, expect, it, vi } from 'vitest';
import { isAppError, nearbyCentresQuerySchema, nearbyCentresResponseSchema } from '@assistigo/core';
import {
  createNearbyCache,
  createRateLimiter,
  findNearbyCentres,
  type FetchLike,
  listingsFromPlaces,
  searchGooglePlaces,
} from './nearby-centres';

const ORIGIN = { latitude: 25.56, longitude: 84.66 };

/** Sample listings shaped like Google's reply. Made-up businesses, no real people. */
function place(overrides: Record<string, unknown> = {}) {
  return {
    id: 'ChIJsample0001',
    displayName: { text: 'Sample CSC Centre', languageCode: 'en' },
    formattedAddress: 'Near Bus Stand, Arrah, Bihar 802301, India',
    shortFormattedAddress: 'Near Bus Stand, Arrah',
    location: { latitude: 25.565, longitude: 84.665 },
    nationalPhoneNumber: '098765 43210',
    regularOpeningHours: {
      periods: [
        { open: { day: 1, hour: 9, minute: 0 }, close: { day: 1, hour: 18, minute: 0 } },
        { open: { day: 2, hour: 9, minute: 30 }, close: { day: 2, hour: 18, minute: 0 } },
      ],
    },
    googleMapsUri: 'https://maps.google.com/?cid=1',
    businessStatus: 'OPERATIONAL',
    ...overrides,
  };
}

describe('nearbyCentresQuerySchema', () => {
  it('rounds the point to the 0.01° grid', () => {
    expect(nearbyCentresQuerySchema.parse({ lat: '25.55678', lng: '84.66321' })).toEqual({
      latitude: 25.56,
      longitude: 84.66,
    });
  });

  it('refuses points outside India and non-numbers', () => {
    expect(nearbyCentresQuerySchema.safeParse({ lat: '51.5', lng: '-0.12' }).success).toBe(false);
    expect(nearbyCentresQuerySchema.safeParse({ lat: 'x', lng: '84' }).success).toBe(false);
    expect(nearbyCentresQuerySchema.safeParse({}).success).toBe(false);
  });
});

describe('listingsFromPlaces', () => {
  it('maps a place to a listing with minutes-of-week periods', () => {
    const [listing] = listingsFromPlaces([place()], ORIGIN);
    expect(listing).toEqual({
      id: 'ChIJsample0001',
      name: 'Sample CSC Centre',
      address: 'Near Bus Stand, Arrah',
      fullAddress: 'Near Bus Stand, Arrah, Bihar 802301, India',
      latitude: 25.565,
      longitude: 84.665,
      phone: '098765 43210',
      periods: [
        { open: { day: 1, minute: 540 }, close: { day: 1, minute: 1080 } },
        { open: { day: 2, minute: 570 }, close: { day: 2, minute: 1080 } },
      ],
      mapsUrl: 'https://maps.google.com/?cid=1',
    });
    expect(
      nearbyCentresResponseSchema.safeParse({
        origin: ORIGIN,
        centres: [listing],
        source: 'google',
      }).success,
    ).toBe(true);
  });

  it('keeps an always-open listing with a null close', () => {
    const [listing] = listingsFromPlaces(
      [place({ regularOpeningHours: { periods: [{ open: { day: 0, hour: 0, minute: 0 } }] } })],
      ORIGIN,
    );
    expect(listing?.periods).toEqual([{ open: { day: 0, minute: 0 }, close: null }]);
  });

  it('drops closed, far, nameless, located-nowhere, duplicate and malformed places', () => {
    const listings = listingsFromPlaces(
      [
        place(),
        place({ id: 'dup', businessStatus: 'CLOSED_PERMANENTLY' }),
        place({ id: 'far', location: { latitude: 26.5, longitude: 84.66 } }),
        place({ id: 'noname', displayName: { text: '  ' } }),
        place({ id: 'nowhere', location: undefined }),
        place(),
        { nonsense: true },
      ],
      ORIGIN,
    );
    expect(listings.map((each) => each.id)).toEqual(['ChIJsample0001']);
  });

  it('nulls a missing phone, hours and a non-https maps link', () => {
    const [listing] = listingsFromPlaces(
      [
        place({
          nationalPhoneNumber: undefined,
          regularOpeningHours: undefined,
          googleMapsUri: 'http://maps.google.com/?cid=1',
        }),
      ],
      ORIGIN,
    );
    expect(listing).toMatchObject({ phone: null, periods: null, mapsUrl: null });
  });
});

describe('searchGooglePlaces', () => {
  it('sends the key and field mask in headers and the grid point in the body', async () => {
    const fetchImpl = vi.fn<FetchLike>(
      async () => new Response(JSON.stringify({ places: [place()] }), { status: 200 }),
    );
    const listings = await searchGooglePlaces(ORIGIN, 'test-key-00000000000000', fetchImpl);
    expect(listings).toHaveLength(1);
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe('https://places.googleapis.com/v1/places:searchText');
    const headers = init.headers as Record<string, string>;
    expect(headers['x-goog-api-key']).toBe('test-key-00000000000000');
    expect(headers['x-goog-fieldmask']).toContain('places.location');
    const body = JSON.parse(String(init.body)) as { locationBias: { circle: { center: unknown } } };
    expect(body.locationBias.circle.center).toEqual(ORIGIN);
  });

  it('turns a Google error into PROVIDER_UNAVAILABLE without echoing the body', async () => {
    const fetchImpl: FetchLike = async () =>
      new Response('{"error":"secret detail"}', { status: 403 });
    const error = await searchGooglePlaces(ORIGIN, 'k'.repeat(30), fetchImpl).catch(
      (e: unknown) => e,
    );
    expect(isAppError(error) && error.code).toBe('PROVIDER_UNAVAILABLE');
    expect(isAppError(error) && error.messageKey).toBe('errors.centres.unavailable');
  });

  it('turns a network failure into PROVIDER_UNAVAILABLE', async () => {
    const fetchImpl: FetchLike = async () => {
      throw new TypeError('fetch failed');
    };
    const error = await searchGooglePlaces(ORIGIN, 'k'.repeat(30), fetchImpl).catch(
      (e: unknown) => e,
    );
    expect(isAppError(error) && error.code).toBe('PROVIDER_UNAVAILABLE');
  });
});

describe('findNearbyCentres', () => {
  const ok: FetchLike = async () =>
    new Response(JSON.stringify({ places: [place()] }), { status: 200 });

  it('fails closed without a key and never calls Google', async () => {
    const fetchImpl = vi.fn(ok);
    const error = await findNearbyCentres(ORIGIN, 'ip', {
      apiKey: undefined,
      cache: createNearbyCache(),
      limiter: createRateLimiter(),
      fetchImpl,
    }).catch((e: unknown) => e);
    expect(isAppError(error) && error.messageKey).toBe('errors.centres.unavailable');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('serves a grid point from the cache for an hour', async () => {
    let now = 0;
    const fetchImpl = vi.fn(ok);
    const deps = {
      apiKey: 'k'.repeat(30),
      cache: createNearbyCache(() => now),
      limiter: createRateLimiter(() => now, 100),
      fetchImpl,
    };
    await findNearbyCentres(ORIGIN, 'a', deps);
    await findNearbyCentres(ORIGIN, 'b', deps);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    now = 61 * 60 * 1000;
    const result = await findNearbyCentres(ORIGIN, 'a', deps);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(result.source).toBe('google');
  });

  it('rate limits one caller per window', () => {
    let now = 0;
    const limiter = createRateLimiter(() => now, 2, 1000);
    limiter.hit('ip');
    limiter.hit('ip');
    expect(() => limiter.hit('ip')).toThrow();
    limiter.hit('other');
    now = 1000;
    expect(() => limiter.hit('ip')).not.toThrow();
  });
});
