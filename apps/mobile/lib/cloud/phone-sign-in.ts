/**
 * The sign-in SMS, whichever service sends it (docs/VAULT_BRIDGE_DESIGN.md D9).
 *
 *   - Firebase (builds with google-services.json): Firebase sends and checks the code on the
 *     phone, and its ID token is exchanged for our Supabase session.
 *   - Supabase (fallback): Supabase Auth sends and checks the code itself. Needs an SMS sender
 *     configured on the Supabase project.
 *
 * Either way the result is the same `CloudSession`, so everything after sign-in is unchanged.
 */

import {
  exchangeFirebaseIdToken,
  requestPhoneOtp,
  verifyPhoneOtp,
  type AuthResult,
  type CloudSession,
} from './auth-client';
import type { CloudConfig } from './config';
import {
  endFirebaseSignIn,
  firebaseAutoVerified,
  firebaseIdTokenForAutoVerification,
  firebaseIdTokenForCode,
  firebasePhoneAvailable,
  onFirebaseAutoVerified,
  requestFirebaseCode,
} from '../auth/firebase-phone';

function usesFirebase(): boolean {
  return firebasePhoneAvailable();
}

/** Sends (or, with `resend`, sends again) a sign-in code to `+91XXXXXXXXXX`. */
export async function requestSignInCode(
  config: CloudConfig,
  phoneE164: string,
  resend = false,
): Promise<AuthResult<null>> {
  if (!usesFirebase()) return requestPhoneOtp(config, phoneE164);
  const sent = await requestFirebaseCode(phoneE164, resend);
  return sent.ok ? { ok: true, value: null } : sent;
}

async function exchange(
  config: CloudConfig,
  idToken: AuthResult<string>,
): Promise<AuthResult<CloudSession>> {
  if (!idToken.ok) return idToken;
  const session = await exchangeFirebaseIdToken(config, idToken.value);
  // The Firebase sign-in has done its job (or failed for good); our session is the one kept.
  if (session.ok) await endFirebaseSignIn();
  return session;
}

/** Checks the code the citizen typed and returns this app's session. */
export async function verifySignInCode(
  config: CloudConfig,
  phoneE164: string,
  code: string,
): Promise<AuthResult<CloudSession>> {
  if (!usesFirebase()) return verifyPhoneOtp(config, phoneE164, code);
  return exchange(config, await firebaseIdTokenForCode(code));
}

/** True when Android has already verified the number, so no code needs typing. */
export function signInAutoVerified(): boolean {
  return usesFirebase() && firebaseAutoVerified();
}

/** Calls `listener` if Android verifies the number while the OTP screen is open. */
export function onSignInAutoVerified(listener: () => void): () => void {
  return usesFirebase() ? onFirebaseAutoVerified(listener) : () => undefined;
}

/** Finishes an Android auto-verification and returns this app's session. */
export async function completeAutoVerifiedSignIn(
  config: CloudConfig,
): Promise<AuthResult<CloudSession>> {
  return exchange(config, await firebaseIdTokenForAutoVerification());
}
