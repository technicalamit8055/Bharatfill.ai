import 'server-only';

import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { notFound, providerUnavailable, rateLimited, unauthenticated } from '@assistigo/core';
import { publicEnv, serverEnv } from '../env';
import { createSupabaseAdminClient } from '../supabase/server';
import { forwardedClientHeaders } from '../supabase/forwarded-client';
import {
  firebaseSigningKeys,
  verifyFirebasePhoneToken,
  type VerifiedFirebasePhone,
} from './firebase-token';

/**
 * BharatDoc phone sign-in through Firebase (docs/VAULT_BRIDGE_DESIGN.md D9, §2).
 *
 * Firebase owns the SMS: it sends the code and checks it on the phone. The citizen's identity
 * on our side is still the Supabase auth user for that number — RLS, the citizen API, sign-out
 * and "sign out other phones" (D17) all run on it — so this exchanges a proven Firebase phone
 * sign-in for an ordinary Supabase session:
 *
 *   1. prove the Firebase ID token (`firebase-token.ts`);
 *   2. find the auth user that owns the number, or create it (0038's trigger tags a phone-only
 *      account as a citizen); a number owned by a non-citizen account is refused, never
 *      signed into;
 *   3. give that user a fresh random password and sign in with it once. The password is never
 *      stored or returned, and the next sign-in replaces it, so it is useless to anyone.
 *
 * The response is GoTrue's own session JSON (trimmed), so the phone keeps the session and
 * refreshes it against Supabase exactly as it did with Supabase's SMS.
 */

export type FirebaseSignInSession = {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  expires_at?: number;
  token_type: 'bearer';
  user: { id: string };
};

export type PhoneOwner = { userId: string; isCitizen: boolean };

type GrantResult =
  | { ok: true; session: FirebaseSignInSession }
  | { ok: false; reason: 'rate_limited' | 'invalid' | 'failed' };

export type FirebaseSignInDeps = {
  verify(idToken: string): Promise<VerifiedFirebasePhone | null>;
  findOwner(phoneStored: string): Promise<PhoneOwner | null>;
  /** Creates a confirmed phone user; `null` when the number is already taken (a race). */
  createUser(phoneE164: string, password: string): Promise<string | null>;
  setPassword(userId: string, password: string): Promise<void>;
  passwordGrant(phoneE164: string, password: string): Promise<GrantResult>;
  newPassword(): string;
};

const sessionSchema = z.object({
  access_token: z.string().min(20),
  refresh_token: z.string().min(1),
  expires_in: z.number().int().positive(),
  expires_at: z.number().int().positive().optional(),
  user: z.object({ id: z.string().uuid() }),
});

/** 32 random bytes, plus one of each character class so any password policy accepts it. */
export function newSignInPassword(): string {
  return `${randomBytes(32).toString('base64url')}aA1!`;
}

async function ownerFor(
  deps: FirebaseSignInDeps,
  phone: VerifiedFirebasePhone,
  password: string,
): Promise<string> {
  const existing = await deps.findOwner(phone.phoneStored);
  if (existing) {
    if (!existing.isCitizen) throw notFound();
    await deps.setPassword(existing.userId, password);
    return existing.userId;
  }

  const created = await deps.createUser(phone.phoneE164, password);
  if (created) return created;

  // Someone signed up with this number between the lookup and the insert: use their account.
  const raced = await deps.findOwner(phone.phoneStored);
  if (!raced) throw providerUnavailable();
  if (!raced.isCitizen) throw notFound();
  await deps.setPassword(raced.userId, password);
  return raced.userId;
}

export async function firebaseSignIn(
  idToken: string,
  deps: FirebaseSignInDeps,
): Promise<FirebaseSignInSession> {
  const phone = await deps.verify(idToken);
  if (!phone) throw unauthenticated();

  // Two phones signing in to one number at the same moment can overwrite each other's
  // password between set and grant; the loser simply sets a new one and tries once more.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const password = deps.newPassword();
    const userId = await ownerFor(deps, phone, password);
    const grant = await deps.passwordGrant(phone.phoneE164, password);
    if (grant.ok) {
      if (grant.session.user.id !== userId) throw providerUnavailable();
      return grant.session;
    }
    if (grant.reason === 'rate_limited') throw rateLimited();
    if (grant.reason === 'failed') throw providerUnavailable();
  }
  throw providerUnavailable();
}

/** The real dependencies: Google's keys, the service-role client and GoTrue's token endpoint. */
export function firebaseSignInDeps(
  request: Request,
  fetchImpl: typeof fetch = fetch,
): FirebaseSignInDeps {
  const projectId = serverEnv().FIREBASE_PROJECT_ID;
  if (!projectId) throw providerUnavailable();
  const env = publicEnv();
  const admin = createSupabaseAdminClient();

  return {
    verify: (idToken) =>
      verifyFirebasePhoneToken(idToken, { projectId, keys: firebaseSigningKeys() }),

    async findOwner(phoneStored) {
      const { data, error } = await admin.rpc('citizen_auth_user_for_phone', {
        p_phone: phoneStored,
      });
      if (error) throw error;
      const rows = z
        .array(z.object({ user_id: z.string().uuid(), is_citizen: z.boolean() }))
        .parse(data ?? []);
      const row = rows[0];
      return row ? { userId: row.user_id, isCitizen: row.is_citizen } : null;
    },

    async createUser(phoneE164, password) {
      const { data, error } = await admin.auth.admin.createUser({
        phone: phoneE164,
        phone_confirm: true,
        password,
      });
      if (error) {
        if (error.code === 'phone_exists' || error.status === 422) return null;
        throw error;
      }
      return data.user.id;
    },

    async setPassword(userId, password) {
      const { error } = await admin.auth.admin.updateUserById(userId, {
        password,
        phone_confirm: true,
      });
      if (error) throw error;
    },

    async passwordGrant(phoneE164, password) {
      let response: Response;
      try {
        response = await fetchImpl(
          `${env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/token?grant_type=password`,
          {
            method: 'POST',
            headers: {
              apikey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
              'content-type': 'application/json',
              // The session roster shows the citizen's phone, not this server.
              ...forwardedClientHeaders((name) => request.headers.get(name)),
            },
            body: JSON.stringify({ phone: phoneE164, password }),
            cache: 'no-store',
          },
        );
      } catch {
        return { ok: false, reason: 'failed' };
      }
      if (response.status === 429) return { ok: false, reason: 'rate_limited' };
      if (response.status === 400) return { ok: false, reason: 'invalid' };
      if (!response.ok) return { ok: false, reason: 'failed' };
      const parsed = sessionSchema.safeParse(await response.json().catch(() => null));
      if (!parsed.success) return { ok: false, reason: 'failed' };
      return { ok: true, session: { ...parsed.data, token_type: 'bearer' } };
    },

    newPassword: newSignInPassword,
  };
}
