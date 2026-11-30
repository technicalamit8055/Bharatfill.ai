import { handler, ok } from '@/lib/api/response';
import { loadCitizenSchemeFeed } from '@/lib/citizen/schemes';
import { createSupabaseAdminClient } from '@/lib/supabase/server';

/**
 * GET /api/citizen/schemes — published government schemes and their application windows, for
 * the citizen app's "Opportunities" feed and its deadline reminders.
 *
 * Deliberately public, unlike the rest of /api/citizen: it is published reference data, the
 * same for everyone. It takes no parameter and reads no header, so the app sends no token and
 * nothing about the citizen; matching happens on the phone. Which rows may leave is enforced in
 * `loadCitizenSchemeFeed`.
 */
export const dynamic = 'force-dynamic';

export const GET = handler('api.citizen.schemes', async () => {
  const schemes = await loadCitizenSchemeFeed(createSupabaseAdminClient());
  return ok({ schemes }, { headers: { 'cache-control': 'public, max-age=300, s-maxage=900' } });
});
