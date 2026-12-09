/**
 * Nearby CSC centres — the contract between BharatDoc's finder and
 * `GET /api/citizen/centres/nearby` (CITIZEN_MOBILE_APP_SPEC "Connect").
 *
 * Privacy rule: the phone never sends where the citizen is. It rounds its position to a grid
 * of 0.01° (about 1.1 km) before asking, the server rounds again rather than trusting it, and
 * only that grid point reaches the server and Google. Exact distances are worked out on the
 * phone from the centres' own coordinates.
 */

import { z } from 'zod';

/** Decimal places kept from a coordinate before it leaves the phone: 0.01° ≈ 1.1 km. */
export const NEARBY_GRID_DECIMALS = 2;

/** Centres farther than this from the grid point are dropped. */
export const NEARBY_MAX_RADIUS_KM = 25;

/** India's bounding box, generously. A point outside it is refused. */
export const INDIA_BOUNDS = {
  minLatitude: 6,
  maxLatitude: 38,
  minLongitude: 68,
  maxLongitude: 98,
} as const;

/** Rounds a coordinate to the grid. Used on the phone before sending, and on the server again. */
export function toNearbyGrid(value: number): number {
  const factor = 10 ** NEARBY_GRID_DECIMALS;
  return Math.round(value * factor) / factor;
}

export function isInIndia(latitude: number, longitude: number): boolean {
  return (
    latitude >= INDIA_BOUNDS.minLatitude &&
    latitude <= INDIA_BOUNDS.maxLatitude &&
    longitude >= INDIA_BOUNDS.minLongitude &&
    longitude <= INDIA_BOUNDS.maxLongitude
  );
}

/** The query the app sends: a grid point inside India. */
export const nearbyCentresQuerySchema = z
  .object({
    lat: z.coerce.number().finite(),
    lng: z.coerce.number().finite(),
  })
  .refine((query) => isInIndia(query.lat, query.lng), {
    message: 'errors.centres.outside_india',
    path: ['lat'],
  })
  .transform((query) => ({
    latitude: toNearbyGrid(query.lat),
    longitude: toNearbyGrid(query.lng),
  }));

/** A moment in a centre's week: day 0 = Sunday … 6 = Saturday, minutes since midnight. */
export const weekMomentSchema = z.object({
  day: z.number().int().min(0).max(6),
  minute: z.number().int().min(0).max(1439),
});
export type WeekMoment = z.infer<typeof weekMomentSchema>;

/** One opening in the week. `close` is null only for a centre open round the clock. */
export const openingPeriodSchema = z.object({
  open: weekMomentSchema,
  close: weekMomentSchema.nullable(),
});
export type OpeningPeriod = z.infer<typeof openingPeriodSchema>;

/** A centre as the API returns it: its public business listing, nothing about anyone. */
export const nearbyCentreListingSchema = z.object({
  /** The listing's id at its source (a Google place id). Stable; safe to keep. */
  id: z.string().min(1).max(300),
  name: z.string().min(1).max(200),
  /** Short address, e.g. "Near Bus Stand, Arrah". */
  address: z.string().max(300),
  /** Full address with district, state and PIN. */
  fullAddress: z.string().max(400),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  /** The listed public phone number, as Google formats it for India. */
  phone: z.string().max(40).nullable(),
  /** Weekly opening periods, or null when the listing has none. */
  periods: z.array(openingPeriodSchema).max(28).nullable(),
  /** The listing on Google Maps (https). */
  mapsUrl: z.string().url().startsWith('https://').nullable(),
});
export type NearbyCentreListing = z.infer<typeof nearbyCentreListingSchema>;

export const nearbyCentresResponseSchema = z.object({
  /** The grid point that was searched around. */
  origin: z.object({ latitude: z.number(), longitude: z.number() }),
  centres: z.array(nearbyCentreListingSchema).max(40),
  /** Where the listings came from; the app must credit it. */
  source: z.literal('google'),
});
export type NearbyCentresResponse = z.infer<typeof nearbyCentresResponseSchema>;
