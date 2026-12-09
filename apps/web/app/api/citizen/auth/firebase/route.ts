import { citizenFirebaseSignInSchema } from '@assistigo/core';
import { handler, ok, parseBody } from '@/lib/api/response';
import { firebaseSignIn, firebaseSignInDeps } from '@/lib/citizen/firebase-sign-in';

/**
 * POST /api/citizen/auth/firebase — BharatDoc phone sign-in (docs/VAULT_BRIDGE_DESIGN.md D9).
 *
 * Public by design: the caller has no session yet. What authenticates it is the Firebase ID
 * token in the body, proved against Google's keys for our project before anything else runs.
 * Answers with a Supabase session for that number's citizen account, so it is never cached.
 */
export const POST = handler('api.citizen.auth.firebase', async (request) => {
  const input = await parseBody(request, citizenFirebaseSignInSchema);
  const session = await firebaseSignIn(input.idToken, firebaseSignInDeps(request));
  return ok(session, { headers: { 'cache-control': 'no-store' } });
});
