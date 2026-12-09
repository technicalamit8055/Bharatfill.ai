/**
 * Firebase phone sign-in, the parts that run without the native module
 * (docs/VAULT_BRIDGE_DESIGN.md D9): what a Firebase error means to the citizen, and the
 * exchange of a Firebase ID token for this app's session. Network calls are faked; no real
 * citizen data.
 */

import { describe, expect, it, vi } from 'vitest';

import { firebaseErrorCode, firebaseFailure } from '../lib/auth/firebase-errors';
import { exchangeFirebaseIdToken } from '../lib/cloud/auth-client';
import type { CloudConfig } from '../lib/cloud/config';

const CONFIG: CloudConfig = {
  supabaseUrl: 'https://demo.supabase.test',
  supabaseAnonKey: 'anon-demo-key',
  apiUrl: 'https://app.bharatfill.test',
};
const USER = '11111111-1111-4111-8111-111111111111';
const NOW = 1_800_000_000_000;
const ID_TOKEN = 'header.payload.signature';

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('firebaseFailure', () => {
  it('reads codes with or without the auth/ prefix', () => {
    expect(firebaseErrorCode({ code: 'auth/invalid-verification-code' })).toBe(
      'invalid-verification-code',
    );
    expect(firebaseErrorCode({ code: 'too-many-requests' })).toBe('too-many-requests');
  });

  it('maps a wrong or expired code to invalid_code', () => {
    expect(firebaseFailure({ code: 'auth/invalid-verification-code' })).toBe('invalid_code');
    expect(firebaseFailure({ code: 'auth/session-expired' })).toBe('invalid_code');
    expect(firebaseFailure({ code: 'auth/code-expired' })).toBe('invalid_code');
  });

  it('maps Firebase limits to rate_limited', () => {
    expect(firebaseFailure({ code: 'auth/too-many-requests' })).toBe('rate_limited');
    expect(firebaseFailure({ code: 'auth/quota-exceeded' })).toBe('rate_limited');
  });

  it('maps a refused number or app to rejected', () => {
    expect(firebaseFailure({ code: 'auth/invalid-phone-number' })).toBe('rejected');
    expect(firebaseFailure({ code: 'auth/app-not-authorized' })).toBe('rejected');
    expect(firebaseFailure({ code: 'auth/missing-client-identifier' })).toBe('rejected');
  });

  it('maps no network to network', () => {
    expect(firebaseFailure({ code: 'auth/network-request-failed' })).toBe('network');
  });

  it('treats anything unknown as unavailable', () => {
    expect(firebaseFailure({ code: 'auth/something-new' })).toBe('unavailable');
    expect(firebaseFailure(new Error('boom'))).toBe('unavailable');
    expect(firebaseFailure(null)).toBe('unavailable');
    expect(firebaseFailure({ code: 42 })).toBe('unavailable');
  });
});

describe('exchangeFirebaseIdToken', () => {
  it('posts the token to the citizen API and returns the session', async () => {
    const fetchImpl = vi.fn(async () =>
      json(200, {
        data: {
          access_token: 'a'.repeat(40),
          refresh_token: 'r-1',
          expires_in: 3600,
          token_type: 'bearer',
          user: { id: USER },
        },
      }),
    );
    const result = await exchangeFirebaseIdToken(CONFIG, ID_TOKEN, fetchImpl, () => NOW);

    expect(result).toEqual({
      ok: true,
      value: {
        userId: USER,
        accessToken: 'a'.repeat(40),
        refreshToken: 'r-1',
        expiresAt: NOW / 1000 + 3600,
      },
    });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://app.bharatfill.test/api/citizen/auth/firebase');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ idToken: ID_TOKEN });
    // The Supabase anon key is not needed by our own API and is not sent there.
    expect(JSON.stringify(init.headers)).not.toContain('anon-demo-key');
  });

  it('keeps the expiry the server gave', async () => {
    const fetchImpl = vi.fn(async () =>
      json(200, {
        data: {
          access_token: 'a'.repeat(40),
          refresh_token: 'r-1',
          expires_in: 3600,
          expires_at: 1_900_000_000,
          user: { id: USER },
        },
      }),
    );
    const result = await exchangeFirebaseIdToken(CONFIG, ID_TOKEN, fetchImpl, () => NOW);
    expect(result.ok && result.value.expiresAt).toBe(1_900_000_000);
  });

  it('maps refusals, limits and outages', async () => {
    const respond = (status: number) => vi.fn(async () => json(status, { error: {} }));
    const reason = async (status: number) => {
      const result = await exchangeFirebaseIdToken(CONFIG, ID_TOKEN, respond(status));
      return result.ok ? 'ok' : result.reason;
    };
    expect(await reason(401)).toBe('rejected');
    expect(await reason(404)).toBe('rejected');
    expect(await reason(429)).toBe('rate_limited');
    expect(await reason(503)).toBe('unavailable');
  });

  it('reports a network failure', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('Network request failed');
    });
    const result = await exchangeFirebaseIdToken(CONFIG, ID_TOKEN, fetchImpl);
    expect(result).toEqual({ ok: false, reason: 'network' });
  });

  it('refuses a malformed session', async () => {
    const fetchImpl = vi.fn(async () => json(200, { data: { access_token: 'short' } }));
    const result = await exchangeFirebaseIdToken(CONFIG, ID_TOKEN, fetchImpl);
    expect(result).toEqual({ ok: false, reason: 'unavailable' });
  });
});
