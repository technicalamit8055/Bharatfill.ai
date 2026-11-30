/**
 * The scheme catalogue the citizen app matches against: the built-ins, overlaid with the
 * published feed (`GET /api/citizen/schemes`), which is the only source of application dates.
 *
 * The request carries no token, no parameter and nothing about the citizen. The feed is public
 * reference data, so its cached copy is stored as plain text. Offline builds, and phones that
 * never reached the server, show the built-ins with no dates.
 *
 * Pure apart from the injected `fetch`, so it is tested in Node.
 */

import {
  BUILT_IN_SCHEMES,
  citizenFeedSchemeSchema,
  mergeSchemes,
  schemeFromCitizenFeed,
  type CitizenFeedScheme,
  type SchemeDefinition,
} from '@assistigo/core';
import { z } from 'zod';

export type SchemeFeed = {
  /** When the phone last got it from the server. */
  readonly fetchedAt: string;
  readonly schemes: readonly CitizenFeedScheme[];
};

/** Past this, the screens say the dates may be out of date. */
export const FEED_STALE_DAYS = 7;
/** How old the copy must be before the app asks again on its own. */
export const FEED_REFRESH_MS = 60 * 60_000;
const FETCH_TIMEOUT_MS = 15_000;

const envelopeSchema = z.object({ data: z.object({ schemes: z.array(z.unknown()).max(500) }) });
const cacheSchema = z.object({
  fetchedAt: z.string().datetime(),
  schemes: z.array(z.unknown()).max(500),
});

/** One bad entry is dropped; it never takes the rest of the feed with it. */
function validEntries(entries: readonly unknown[]): CitizenFeedScheme[] {
  return entries.flatMap((entry) => {
    const parsed = citizenFeedSchemeSchema.safeParse(entry);
    return parsed.success ? [parsed.data] : [];
  });
}

export function parseSchemeFeedCache(json: string): SchemeFeed | null {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return null;
  }
  const parsed = cacheSchema.safeParse(raw);
  return parsed.success
    ? { fetchedAt: parsed.data.fetchedAt, schemes: validEntries(parsed.data.schemes) }
    : null;
}

type FeedFetch = (
  url: string,
  init: { method: 'GET'; signal: AbortSignal },
) => Promise<{ ok: boolean; json: () => Promise<unknown> }>;

/** The feed, or null when it could not be had — the caller keeps what it already has. */
export async function fetchSchemeFeed(
  apiUrl: string,
  now: Date,
  fetchImpl: FeedFetch = fetch,
): Promise<SchemeFeed | null> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetchImpl(`${apiUrl}/api/citizen/schemes`, {
      method: 'GET',
      signal: abort.signal,
    });
    if (!response.ok) return null;
    const parsed = envelopeSchema.safeParse(await response.json());
    return parsed.success
      ? { fetchedAt: now.toISOString(), schemes: validEntries(parsed.data.data.schemes) }
      : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function catalogueOf(feed: SchemeFeed | null): readonly SchemeDefinition[] {
  if (!feed) return BUILT_IN_SCHEMES;
  return mergeSchemes(feed.schemes.map(schemeFromCitizenFeed), BUILT_IN_SCHEMES);
}

export function isFeedStale(feed: SchemeFeed, now: Date): boolean {
  return now.getTime() - Date.parse(feed.fetchedAt) > FEED_STALE_DAYS * 24 * 60 * 60_000;
}

export function needsRefresh(feed: SchemeFeed | null, now: Date): boolean {
  if (!feed) return true;
  const age = now.getTime() - Date.parse(feed.fetchedAt);
  // A copy from the "future" means the clock moved: ask again.
  return age < 0 || age >= FEED_REFRESH_MS;
}
