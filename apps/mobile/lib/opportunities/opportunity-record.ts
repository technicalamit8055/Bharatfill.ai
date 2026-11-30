/**
 * What the app remembers for Opportunities and the inbox: the citizen's optional answers, the
 * schemes they asked to be alerted about, and which inbox entries they have seen.
 *
 * The answers include a birth year and may include a reservation category, so the whole record
 * is sealed on the phone like the vault (`opportunity-storage.ts`). It is never uploaded, put
 * in a request or logged, and Log out and Delete account erase it.
 *
 * Pure, so it is unit tested.
 */

import { citizenOpportunityProfileSchema, type CitizenOpportunityProfile } from '@assistigo/core';
import { z } from 'zod';

export const OPPORTUNITY_RECORD_VERSION = 1;

/** Each follow can hold four pending reminders, and iOS keeps at most 64 per app. */
export const MAX_FOLLOWS = 15;
export const MAX_SEEN = 500;

const slugSchema = z
  .string()
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

const followSchema = z.object({
  slug: slugSchema,
  /** Tell me when applications open. */
  opening: z.boolean(),
  /** Remind me before applications close. */
  deadline: z.boolean(),
});
export type Follow = z.infer<typeof followSchema>;

const recordSchema = z.object({
  version: z.literal(OPPORTUNITY_RECORD_VERSION),
  /** Null until the citizen saves answers. */
  profile: citizenOpportunityProfileSchema.nullable(),
  follows: z.array(followSchema).max(MAX_FOLLOWS),
  /** Ids of the reminders handed to the phone, so they can be cancelled. */
  scheduled: z.array(z.string().max(200)).max(200),
  seen: z.array(z.string().max(200)).max(MAX_SEEN),
});
export type OpportunityRecord = z.infer<typeof recordSchema>;

export const EMPTY_OPPORTUNITY_RECORD: OpportunityRecord = {
  version: OPPORTUNITY_RECORD_VERSION,
  profile: null,
  follows: [],
  scheduled: [],
  seen: [],
};

/** Null when the text is not a valid record. */
export function parseOpportunityRecord(json: string): OpportunityRecord | null {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return null;
  }
  const parsed = recordSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** Plain ASCII JSON: every field is a number, a code or an ASCII id. */
export function serialiseOpportunityRecord(record: OpportunityRecord): string {
  return JSON.stringify(recordSchema.parse(record));
}

export function withProfile(
  record: OpportunityRecord,
  profile: CitizenOpportunityProfile | null,
): OpportunityRecord {
  return { ...record, profile };
}

export function followOf(record: OpportunityRecord, slug: string): Follow {
  return (
    record.follows.find((follow) => follow.slug === slug) ?? {
      slug,
      opening: false,
      deadline: false,
    }
  );
}

/** Whether one more scheme can be followed. */
export function canFollow(record: OpportunityRecord, slug: string): boolean {
  return record.follows.length < MAX_FOLLOWS || record.follows.some((f) => f.slug === slug);
}

/**
 * When the list is full, drops follows of schemes no longer in the catalogue, which the citizen
 * has no screen left to switch off. Otherwise the record is unchanged, so a scheme that is only
 * briefly withdrawn keeps its alerts.
 */
export function withRoomFor(
  record: OpportunityRecord,
  slug: string,
  listed: ReadonlySet<string>,
): OpportunityRecord {
  if (canFollow(record, slug)) return record;
  return { ...record, follows: record.follows.filter((follow) => listed.has(follow.slug)) };
}

/** Saves a scheme's two switches; with both off it is no longer followed. */
export function withFollow(record: OpportunityRecord, follow: Follow): OpportunityRecord {
  const others = record.follows.filter((existing) => existing.slug !== follow.slug);
  if (!follow.opening && !follow.deadline) return { ...record, follows: others };
  if (!canFollow(record, follow.slug)) return record;
  return { ...record, follows: [...others, followSchema.parse(follow)] };
}

/** Marks inbox entries seen, keeping the newest `MAX_SEEN`. Same record when nothing is new. */
export function withSeen(record: OpportunityRecord, ids: readonly string[]): OpportunityRecord {
  const known = new Set(record.seen);
  const fresh = [...new Set(ids)].filter((id) => !known.has(id));
  if (fresh.length === 0) return record;
  return { ...record, seen: [...record.seen, ...fresh].slice(-MAX_SEEN) };
}
