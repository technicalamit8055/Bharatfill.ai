/**
 * The nearby-centre directory: asks the dashboard (`GET /api/citizen/centres/nearby`) for CSC
 * listings around a grid point, and turns them into the finder's centres.
 *
 * Privacy: only `toNearbyGrid`-rounded coordinates (0.01°, about 1.1 km) leave the phone, with no
 * token and nothing else about the citizen. Distances are then measured on the phone from the
 * citizen's exact position, which never leaves it. Pure apart from the injected fetch, so it is
 * tested in Node.
 */

import {
  type NearbyCentreListing,
  nearbyCentresResponseSchema,
  toNearbyGrid,
} from '@assistigo/core';

import type { Coordinates, NearbyCentre, NearbyFailure } from './connect-screen';
import { isOpenAt, summariseHours } from './opening-hours';

export type DirectoryFetch = (
  input: string,
  init: { readonly method: 'GET'; readonly headers: Record<string, string> },
) => Promise<{ readonly ok: boolean; readonly status: number; json(): Promise<unknown> }>;

export type DirectoryResult =
  | { readonly ok: true; readonly origin: Coordinates; readonly listings: NearbyCentreListing[] }
  | { readonly ok: false; readonly reason: NearbyFailure };

/** The request URL: the dashboard origin plus the rounded point. Exposed for tests. */
export function nearbyUrl(apiUrl: string, here: Coordinates): string {
  const lat = toNearbyGrid(here.latitude).toFixed(2);
  const lng = toNearbyGrid(here.longitude).toFixed(2);
  return `${apiUrl}/api/citizen/centres/nearby?lat=${lat}&lng=${lng}`;
}

export async function fetchNearbyListings(
  apiUrl: string,
  here: Coordinates,
  fetchImpl: DirectoryFetch,
): Promise<DirectoryResult> {
  let response: Awaited<ReturnType<DirectoryFetch>>;
  try {
    response = await fetchImpl(nearbyUrl(apiUrl, here), {
      method: 'GET',
      headers: { accept: 'application/json' },
    });
  } catch {
    return { ok: false, reason: 'network' };
  }
  if (response.status === 429) return { ok: false, reason: 'rate_limited' };
  if (response.status === 400 || response.status === 422) {
    return { ok: false, reason: 'outside_india' };
  }
  if (!response.ok) return { ok: false, reason: 'unavailable' };

  const body: unknown = await response.json().catch(() => null);
  const data =
    typeof body === 'object' && body !== null && 'data' in body
      ? (body as { data: unknown }).data
      : null;
  const parsed = nearbyCentresResponseSchema.safeParse(data);
  if (!parsed.success) return { ok: false, reason: 'unavailable' };
  return { ok: true, origin: parsed.data.origin, listings: parsed.data.centres };
}

const EARTH_RADIUS_METERS = 6_371_000;
const toRadians = (degrees: number) => (degrees * Math.PI) / 180;

/** Great-circle distance in metres. */
export function distanceBetween(a: Coordinates, b: Coordinates): number {
  const dLat = toRadians(b.latitude - a.latitude);
  const dLon = toRadians(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(a.latitude)) * Math.cos(toRadians(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** The district/state tail of a full address, which search matches: "Bhojpur, Bihar 802301". */
function regionOf(fullAddress: string): string {
  const parts = fullAddress
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && part.toLocaleLowerCase() !== 'india');
  return parts.slice(-2).join(', ');
}

/** Listings as the finder's centres, measured from `here`, nearest first. */
export function centresFromListings(
  listings: readonly NearbyCentreListing[],
  here: Coordinates,
  now: Date,
): NearbyCentre[] {
  return listings
    .map((listing): NearbyCentre => {
      const coordinates = { latitude: listing.latitude, longitude: listing.longitude };
      const periods = listing.periods;
      return {
        id: listing.id,
        name: listing.name,
        address: listing.address || listing.fullAddress,
        region: regionOf(listing.fullAddress),
        distanceMeters: Math.round(distanceBetween(here, coordinates)),
        coordinates,
        openNow: periods ? isOpenAt(periods, now) : null,
        // The directory does not say what a centre offers; the citizen asks the centre.
        offerings: [],
        photos: [],
        hours: periods ? summariseHours(periods) : null,
        phone: listing.phone,
        // A Maps listing is not proof of government authorisation.
        verified: false,
        periods,
        mapsUrl: listing.mapsUrl,
        source: 'google',
      };
    })
    .sort((a, b) => a.distanceMeters - b.distanceMeters);
}
