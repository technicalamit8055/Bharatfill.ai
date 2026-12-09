/**
 * Checks a Firebase Authentication ID token from the BharatDoc app's phone sign-in
 * (docs/VAULT_BRIDGE_DESIGN.md D9, §2).
 *
 * Firebase sends and checks the SMS code on the phone; what reaches us is the ID token Firebase
 * signs afterwards. This file proves that token the way Firebase documents it — RS256 signature
 * against Google's published keys, issuer and audience for our project, not expired, not from
 * the future — and then adds our own rules: the sign-in must have been by phone, very recently,
 * and to a +91 mobile number.
 *
 * No `server-only` import: nothing here touches a secret, and the tests run it directly with a
 * key pair of their own. Never log the token or the number it carries.
 */

import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { z } from 'zod';

const GOOGLE_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

/**
 * A token is exchanged once, straight after the code is checked on the phone. Ten minutes is
 * plenty for a slow network and short enough that a token lifted from a phone later is useless.
 */
export const MAX_SIGN_IN_AGE_SECONDS = 10 * 60;

/** Allowed difference between the phone's, Google's and our clocks. */
const CLOCK_TOLERANCE_SECONDS = 60;

const claimsSchema = z.object({
  sub: z.string().min(1).max(128),
  auth_time: z.number().int().positive(),
  phone_number: z.string().regex(/^\+91[6-9]\d{9}$/),
  firebase: z.object({ sign_in_provider: z.literal('phone') }),
});

export type VerifiedFirebasePhone = {
  readonly firebaseUid: string;
  /** E.164 with the plus: "+91XXXXXXXXXX". */
  readonly phoneE164: string;
  /** How Supabase Auth stores it: "91XXXXXXXXXX". */
  readonly phoneStored: string;
};

let googleKeys: JWTVerifyGetKey | null = null;

/** Google's signing keys for Firebase ID tokens, fetched and cached by `jose`. */
export function firebaseSigningKeys(): JWTVerifyGetKey {
  googleKeys ??= createRemoteJWKSet(new URL(GOOGLE_JWKS_URL), { cooldownDuration: 60_000 });
  return googleKeys;
}

export type VerifyOptions = {
  readonly projectId: string;
  readonly keys: JWTVerifyGetKey;
  /** Epoch ms; tests pin it. */
  readonly now?: number;
};

/** The verified phone sign-in, or `null` for any token that fails any check. */
export async function verifyFirebasePhoneToken(
  idToken: string,
  options: VerifyOptions,
): Promise<VerifiedFirebasePhone | null> {
  const nowMs = options.now ?? Date.now();
  let payload: unknown;
  try {
    const result = await jwtVerify(idToken, options.keys, {
      algorithms: ['RS256'],
      issuer: `https://securetoken.google.com/${options.projectId}`,
      audience: options.projectId,
      currentDate: new Date(nowMs),
      clockTolerance: CLOCK_TOLERANCE_SECONDS,
      requiredClaims: ['iat', 'exp', 'sub', 'auth_time'],
    });
    payload = result.payload;
  } catch {
    return null;
  }

  const claims = claimsSchema.safeParse(payload);
  if (!claims.success) return null;

  const nowSeconds = Math.floor(nowMs / 1000);
  const age = nowSeconds - claims.data.auth_time;
  if (age < -CLOCK_TOLERANCE_SECONDS || age > MAX_SIGN_IN_AGE_SECONDS) return null;

  const phoneE164 = claims.data.phone_number;
  return {
    firebaseUid: claims.data.sub,
    phoneE164,
    phoneStored: phoneE164.slice(1),
  };
}
