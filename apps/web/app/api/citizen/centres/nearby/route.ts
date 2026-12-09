import { nearbyCentresQuerySchema } from '@assistigo/core';
import { handler, ok, parseQuery } from '@/lib/api/response';
import {
  createNearbyCache,
  createRateLimiter,
  findNearbyCentres,
} from '@/lib/citizen/nearby-centres';
import { serverEnv } from '@/lib/env';

/**
 * GET /api/citizen/centres/nearby?lat=25.56&lng=84.66 — CSC centres near a grid point, for
 * BharatDoc's Nearby CSC Centers finder.
 *
 * Public like /api/citizen/schemes: signed-out citizens can find a centre too, and the app sends
 * no token. The point is a 0.01° grid square (about 1.1 km), rounded on the phone and again by
 * the schema; it is never logged, and only it reaches Google. Points outside India are refused.
 * The answer is public business listings only (`lib/citizen/nearby-centres.ts`).
 */
export const dynamic = 'force-dynamic';

const cache = createNearbyCache();
const limiter = createRateLimiter();

function callerKey(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  const ip = forwarded?.split(',')[0]?.trim() || request.headers.get('x-real-ip') || 'unknown';
  return ip;
}

export const GET = handler('api.citizen.centres.nearby', async (request) => {
  const origin = parseQuery(request, nearbyCentresQuerySchema);
  const result = await findNearbyCentres(origin, callerKey(request), {
    apiKey: serverEnv().GOOGLE_PLACES_API_KEY,
    cache,
    limiter,
  });
  // Private: the URL carries the citizen's grid square, so shared caches must not keep it.
  return ok(result, { headers: { 'cache-control': 'private, max-age=600' } });
});
