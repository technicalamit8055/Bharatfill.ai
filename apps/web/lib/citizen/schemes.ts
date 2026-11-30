import 'server-only';

import { toCitizenFeedScheme, type CitizenFeedScheme } from '@assistigo/core';
import { logger } from '../api/logger';
import { schemeFromRow, type CatalogRow } from '../schemes/service';
import type { AssistigoSupabaseClient } from '../supabase/server';

/**
 * The scheme feed for the citizen app: the published platform rows of `schemes_catalog`, which
 * is where a real application window comes from (the built-ins ship with none).
 *
 * The route is public, so this runs on the service-role client and the predicate here is the
 * whole gate: platform rows (`organization_id is null`) that are published, checked in the query
 * and again on every row. A centre's own schemes never leave through this path.
 */

const FEED_COLUMNS =
  'id, organization_id, slug, category, title, short_description, benefits_summary, benefit_highlight, portal_name, portal_url, adapter_slug, official_notification_url, application_start_date, application_end_date, is_always_open, exam_date, estimated_operator_fee, eligibility, pitch_template, upcoming_pitch_template, is_published, logo_path, banner_path, illustration_path';

/** Far above the platform catalogue's size; a bound, not a page. */
export const CITIZEN_FEED_LIMIT = 500;

/** A row that is not a published platform row, or does not validate, is left out. */
export function citizenFeedFromRows(rows: readonly CatalogRow[]): CitizenFeedScheme[] {
  return rows.flatMap((row) => {
    if (row.organization_id !== null || row.is_published !== true) return [];
    const scheme = schemeFromRow(row);
    const entry = scheme ? toCitizenFeedScheme(scheme) : null;
    if (scheme && !entry) {
      // Most likely a link that is not https. Published reference data: the slug is safe to log.
      logger.warn('schemes.citizen_feed_row_skipped', { slug: row.slug });
    }
    return entry ? [entry] : [];
  });
}

/**
 * Throws when the query fails: an empty feed would tell every phone that the published dates
 * were withdrawn, and cancel their reminders.
 */
export async function loadCitizenSchemeFeed(
  admin: AssistigoSupabaseClient,
): Promise<CitizenFeedScheme[]> {
  const { data, error } = await admin
    .from('schemes_catalog')
    .select(FEED_COLUMNS)
    .is('organization_id', null)
    .eq('is_published', true)
    .order('slug')
    .limit(CITIZEN_FEED_LIMIT);
  if (error) throw error;
  return citizenFeedFromRows((data ?? []) as CatalogRow[]);
}
