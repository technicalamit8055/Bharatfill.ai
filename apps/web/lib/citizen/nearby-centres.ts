/**
 * Nearby CSC centres for BharatDoc, from Google Places API (New) Text Search
 * (`GET /api/citizen/centres/nearby`).
 *
 * Privacy: the only input is a 0.01° grid point (about 1.1 km), already rounded on the phone and
 * rounded again by the query schema. It is never logged. What goes back is public business
 * listings only — name, address, coordinates, listed phone and opening hours.
 *
 * Cost control: results are kept in memory per grid point for an hour, so a town's citizens
 * share one Google request, and each caller is limited to a few searches a minute. The Google
 * Cloud project's daily quota is the hard cap.
 */

import {
  AppError,
  NEARBY_MAX_RADIUS_KM,
  type NearbyCentreListing,
  type NearbyCentresResponse,
  type OpeningPeriod,
  providerUnavailable,
  rateLimited,
} from '@assistigo/core';
import { z } from 'zod';

const PLACES_URL = 'https://places.googleapis.com/v1/places:searchText';

/** What Google is asked for. Phrased the way centres name themselves on Maps. */
export const CSC_TEXT_QUERY = 'CSC Common Service Centre';

/** Bias radius: Google favours results inside it but may return a few just outside. */
const SEARCH_RADIUS_METERS = 15_000;
const PAGE_SIZE = 20;
const REQUEST_TIMEOUT_MS = 8_000;

/** Only the fields used; every extra field raises Google's price tier. */
const FIELD_MASK = [
  'places.id',
  'places.displayName',
  'places.formattedAddress',
  'places.shortFormattedAddress',
  'places.location',
  'places.nationalPhoneNumber',
  'places.regularOpeningHours.periods',
  'places.googleMapsUri',
  'places.businessStatus',
].join(',');

const googlePointSchema = z.object({
  day: z.number().int().min(0).max(6),
  hour: z.number().int().min(0).max(24),
  minute: z.number().int().min(0).max(59),
});

const googlePlaceSchema = z.object({
  id: z.string().min(1),
  displayName: z.object({ text: z.string() }).optional(),
  formattedAddress: z.string().optional(),
  shortFormattedAddress: z.string().optional(),
  location: z.object({ latitude: z.number(), longitude: z.number() }).optional(),
  nationalPhoneNumber: z.string().optional(),
  regularOpeningHours: z
    .object({
      periods: z
        .array(z.object({ open: googlePointSchema, close: googlePointSchema.optional() }))
        .optional(),
    })
    .optional(),
  googleMapsUri: z.string().optional(),
  businessStatus: z.string().optional(),
});

const googleResponseSchema = z.object({
  places: z.array(z.unknown()).optional(),
});

type GooglePoint = z.infer<typeof googlePointSchema>;

const minuteOf = (point: GooglePoint) => Math.min(1439, point.hour * 60 + point.minute);

function toPeriods(
  periods: z.infer<typeof googlePlaceSchema>['regularOpeningHours'],
): OpeningPeriod[] | null {
  const list = periods?.periods;
  if (!list || list.length === 0) return null;
  return list.slice(0, 28).map((period) => ({
    open: { day: period.open.day, minute: minuteOf(period.open) },
    close: period.close ? { day: period.close.day, minute: minuteOf(period.close) } : null,
  }));
}

const EARTH_RADIUS_METERS = 6_371_000;
const toRadians = (degrees: number) => (degrees * Math.PI) / 180;

/** Great-circle distance in metres. */
export function haversineMeters(
  a: { latitude: number; longitude: number },
  b: { latitude: number; longitude: number },
): number {
  const dLat = toRadians(b.latitude - a.latitude);
  const dLon = toRadians(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(a.latitude)) * Math.cos(toRadians(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Pure: Google's places as listings. Drops anything malformed, permanently closed, without a
 * location or name, or farther than `NEARBY_MAX_RADIUS_KM` from the origin.
 */
export function listingsFromPlaces(
  places: readonly unknown[],
  origin: { latitude: number; longitude: number },
): NearbyCentreListing[] {
  const out: NearbyCentreListing[] = [];
  const seen = new Set<string>();
  for (const raw of places) {
    const parsed = googlePlaceSchema.safeParse(raw);
    if (!parsed.success) continue;
    const place = parsed.data;
    const name = place.displayName?.text.trim() ?? '';
    if (!place.location || name === '' || seen.has(place.id)) continue;
    if (place.businessStatus === 'CLOSED_PERMANENTLY') continue;
    if (haversineMeters(origin, place.location) > NEARBY_MAX_RADIUS_KM * 1000) continue;
    seen.add(place.id);

    const fullAddress = (place.formattedAddress ?? '').trim().slice(0, 400);
    const mapsUrl = place.googleMapsUri?.startsWith('https://') ? place.googleMapsUri : null;
    out.push({
      id: place.id.slice(0, 300),
      name: name.slice(0, 200),
      address: (place.shortFormattedAddress ?? fullAddress).trim().slice(0, 300),
      fullAddress,
      latitude: place.location.latitude,
      longitude: place.location.longitude,
      phone: place.nationalPhoneNumber?.trim().slice(0, 40) || null,
      periods: toPeriods(place.regularOpeningHours),
      mapsUrl,
    });
  }
  return out;
}

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

/** One Text Search call. Throws `providerUnavailable` on any failure — never echoes Google's body. */
export async function searchGooglePlaces(
  origin: { latitude: number; longitude: number },
  apiKey: string,
  fetchImpl: FetchLike = fetch,
): Promise<NearbyCentreListing[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetchImpl(PLACES_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-goog-api-key': apiKey,
        'x-goog-fieldmask': FIELD_MASK,
      },
      body: JSON.stringify({
        textQuery: CSC_TEXT_QUERY,
        languageCode: 'en',
        regionCode: 'IN',
        pageSize: PAGE_SIZE,
        locationBias: {
          circle: {
            center: { latitude: origin.latitude, longitude: origin.longitude },
            radius: SEARCH_RADIUS_METERS,
          },
        },
      }),
      signal: controller.signal,
      cache: 'no-store',
    });
  } catch (error) {
    throw new AppError('PROVIDER_UNAVAILABLE', 'errors.centres.unavailable', { cause: error });
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok) {
    throw new AppError('PROVIDER_UNAVAILABLE', 'errors.centres.unavailable', {
      cause: new Error(`Google Places answered ${response.status}`),
    });
  }
  const body = googleResponseSchema.safeParse(await response.json().catch(() => null));
  if (!body.success) throw providerUnavailable('errors.centres.unavailable');
  return listingsFromPlaces(body.data.places ?? [], origin);
}

// --- Cache and rate limit ---------------------------------------------------------------

const CACHE_TTL_MS = 60 * 60 * 1000;
const CACHE_MAX_ENTRIES = 2_000;

type CacheEntry = { readonly expiresAt: number; readonly centres: NearbyCentreListing[] };

/** In-memory, per server instance. A miss only costs one Google request. */
export function createNearbyCache(now: () => number = Date.now) {
  const entries = new Map<string, CacheEntry>();
  return {
    get(key: string): NearbyCentreListing[] | null {
      const entry = entries.get(key);
      if (!entry) return null;
      if (entry.expiresAt <= now()) {
        entries.delete(key);
        return null;
      }
      return entry.centres;
    },
    set(key: string, centres: NearbyCentreListing[]): void {
      if (entries.size >= CACHE_MAX_ENTRIES) {
        const oldest = entries.keys().next().value;
        if (oldest !== undefined) entries.delete(oldest);
      }
      entries.set(key, { expiresAt: now() + CACHE_TTL_MS, centres });
    },
  };
}

const RATE_WINDOW_MS = 60 * 1000;
const RATE_MAX_PER_WINDOW = 10;
const RATE_MAX_CALLERS = 10_000;

/** Fixed-window limit per caller key. Best effort: per instance, in memory. */
export function createRateLimiter(
  now: () => number = Date.now,
  max = RATE_MAX_PER_WINDOW,
  windowMs = RATE_WINDOW_MS,
) {
  const windows = new Map<string, { start: number; count: number }>();
  return {
    /** Throws `rateLimited` when this caller has used up the window. */
    hit(key: string): void {
      const at = now();
      const current = windows.get(key);
      if (!current || at - current.start >= windowMs) {
        if (windows.size >= RATE_MAX_CALLERS) windows.clear();
        windows.set(key, { start: at, count: 1 });
        return;
      }
      current.count += 1;
      if (current.count > max) throw rateLimited('errors.centres.rate_limited');
    },
  };
}

export type NearbyDeps = {
  readonly apiKey: string | undefined;
  readonly cache: ReturnType<typeof createNearbyCache>;
  readonly limiter: ReturnType<typeof createRateLimiter>;
  readonly fetchImpl?: FetchLike;
};

/** The route's work: limit, look in the cache, else ask Google. */
export async function findNearbyCentres(
  origin: { latitude: number; longitude: number },
  callerKey: string,
  deps: NearbyDeps,
): Promise<NearbyCentresResponse> {
  if (!deps.apiKey) throw providerUnavailable('errors.centres.unavailable');
  deps.limiter.hit(callerKey);

  const key = `${origin.latitude.toFixed(2)},${origin.longitude.toFixed(2)}`;
  let centres = deps.cache.get(key);
  if (!centres) {
    centres = await searchGooglePlaces(origin, deps.apiKey, deps.fetchImpl);
    deps.cache.set(key, centres);
  }
  return { origin, centres, source: 'google' };
}
