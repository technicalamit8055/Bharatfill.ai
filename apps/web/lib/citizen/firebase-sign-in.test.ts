import { exportJWK, generateKeyPair, SignJWT, createLocalJWKSet, type JWTPayload } from 'jose';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { isAppError } from '@assistigo/core';
import { MAX_SIGN_IN_AGE_SECONDS, verifyFirebasePhoneToken } from './firebase-token';
import {
  firebaseSignIn,
  newSignInPassword,
  type FirebaseSignInDeps,
  type FirebaseSignInSession,
} from './firebase-sign-in';

// Synthetic test values only — not a real person's number or a real project.
const PROJECT = 'bharatdoc-test';
const PHONE = '+919900012345';
const NOW = Date.UTC(2026, 11, 9, 10, 0, 0);
const NOW_S = Math.floor(NOW / 1000);
const USER = '11111111-1111-4111-8111-111111111111';
const OPERATOR = '22222222-2222-4222-8222-222222222222';

type Keys = Awaited<ReturnType<typeof generateKeyPair>>;
let signing: Keys;
let stranger: Keys;
let jwks: ReturnType<typeof createLocalJWKSet>;

beforeAll(async () => {
  signing = await generateKeyPair('RS256');
  stranger = await generateKeyPair('RS256');
  const jwk = await exportJWK(signing.publicKey);
  jwks = createLocalJWKSet({ keys: [{ ...jwk, kid: 'k1', alg: 'RS256', use: 'sig' }] });
});

function claims(overrides: Partial<JWTPayload> & Record<string, unknown> = {}) {
  return {
    auth_time: NOW_S - 30,
    phone_number: PHONE,
    firebase: { sign_in_provider: 'phone', identities: { phone: [PHONE] } },
    ...overrides,
  };
}

async function token(
  overrides: Record<string, unknown> = {},
  options: { key?: Keys; aud?: string; iss?: string; exp?: number; iat?: number } = {},
) {
  return new SignJWT(claims(overrides))
    .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
    .setIssuer(options.iss ?? `https://securetoken.google.com/${PROJECT}`)
    .setAudience(options.aud ?? PROJECT)
    .setSubject('firebase-uid-1')
    .setIssuedAt(options.iat ?? NOW_S - 30)
    .setExpirationTime(options.exp ?? NOW_S + 3600)
    .sign((options.key ?? signing).privateKey);
}

const verify = (idToken: string) =>
  verifyFirebasePhoneToken(idToken, { projectId: PROJECT, keys: jwks, now: NOW });

describe('verifyFirebasePhoneToken', () => {
  it('accepts a fresh phone sign-in for this project', async () => {
    await expect(verify(await token())).resolves.toEqual({
      firebaseUid: 'firebase-uid-1',
      phoneE164: PHONE,
      phoneStored: '919900012345',
    });
  });

  it('refuses a token signed by another key', async () => {
    await expect(verify(await token({}, { key: stranger }))).resolves.toBeNull();
  });

  it('refuses another project (audience or issuer)', async () => {
    await expect(verify(await token({}, { aud: 'someone-else' }))).resolves.toBeNull();
    await expect(
      verify(await token({}, { iss: 'https://securetoken.google.com/someone-else' })),
    ).resolves.toBeNull();
  });

  it('refuses an expired token', async () => {
    await expect(verify(await token({}, { exp: NOW_S - 120 }))).resolves.toBeNull();
  });

  it('refuses a sign-in older than the exchange window', async () => {
    const stale = await token({ auth_time: NOW_S - MAX_SIGN_IN_AGE_SECONDS - 5 });
    await expect(verify(stale)).resolves.toBeNull();
  });

  it('refuses a sign-in that was not by phone', async () => {
    const google = await token({ firebase: { sign_in_provider: 'google.com' } });
    await expect(verify(google)).resolves.toBeNull();
  });

  it('refuses a number outside India or a missing number', async () => {
    await expect(verify(await token({ phone_number: '+14155550100' }))).resolves.toBeNull();
    await expect(verify(await token({ phone_number: undefined }))).resolves.toBeNull();
  });

  it('refuses an unsigned token', async () => {
    const header = Buffer.from(JSON.stringify({ alg: 'none' })).toString('base64url');
    const body = Buffer.from(JSON.stringify(claims())).toString('base64url');
    await expect(verify(`${header}.${body}.`)).resolves.toBeNull();
  });

  it('refuses garbage', async () => {
    await expect(verify('not.a.token')).resolves.toBeNull();
  });
});

function session(userId = USER): FirebaseSignInSession {
  return {
    access_token: 'a'.repeat(40),
    refresh_token: 'r',
    expires_in: 3600,
    token_type: 'bearer',
    user: { id: userId },
  };
}

function deps(overrides: Partial<FirebaseSignInDeps> = {}): FirebaseSignInDeps {
  return {
    verify: vi.fn(async () => ({
      firebaseUid: 'firebase-uid-1',
      phoneE164: PHONE,
      phoneStored: '919900012345',
    })),
    findOwner: vi.fn(async () => ({ userId: USER, isCitizen: true })),
    createUser: vi.fn(async () => USER),
    setPassword: vi.fn(async () => undefined),
    passwordGrant: vi.fn(async () => ({ ok: true as const, session: session() })),
    newPassword: vi.fn(() => 'pw-1'),
    ...overrides,
  };
}

async function appErrorCode(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    if (isAppError(error)) return error.code;
    throw error;
  }
  throw new Error('expected a failure');
}

describe('firebaseSignIn', () => {
  it('refuses an unproven token before touching any account', async () => {
    const d = deps({ verify: vi.fn(async () => null) });
    expect(await appErrorCode(firebaseSignIn('t', d))).toBe('UNAUTHENTICATED');
    expect(d.findOwner).not.toHaveBeenCalled();
    expect(d.passwordGrant).not.toHaveBeenCalled();
  });

  it('signs an existing citizen in with a fresh password', async () => {
    const d = deps();
    await expect(firebaseSignIn('t', d)).resolves.toEqual(session());
    expect(d.setPassword).toHaveBeenCalledWith(USER, 'pw-1');
    expect(d.passwordGrant).toHaveBeenCalledWith(PHONE, 'pw-1');
    expect(d.createUser).not.toHaveBeenCalled();
  });

  it('creates the account for a new number', async () => {
    const d = deps({ findOwner: vi.fn(async () => null) });
    await expect(firebaseSignIn('t', d)).resolves.toEqual(session());
    expect(d.createUser).toHaveBeenCalledWith(PHONE, 'pw-1');
    expect(d.setPassword).not.toHaveBeenCalled();
  });

  it('never signs into an operator account that holds the number', async () => {
    const d = deps({ findOwner: vi.fn(async () => ({ userId: OPERATOR, isCitizen: false })) });
    expect(await appErrorCode(firebaseSignIn('t', d))).toBe('NOT_FOUND');
    expect(d.setPassword).not.toHaveBeenCalled();
    expect(d.passwordGrant).not.toHaveBeenCalled();
  });

  it('uses the account that won a sign-up race', async () => {
    const findOwner = vi
      .fn<FirebaseSignInDeps['findOwner']>()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ userId: USER, isCitizen: true });
    const d = deps({ findOwner, createUser: vi.fn(async () => null) });
    await expect(firebaseSignIn('t', d)).resolves.toEqual(session());
    expect(d.setPassword).toHaveBeenCalledWith(USER, 'pw-1');
  });

  it('retries once when another sign-in replaced the password first', async () => {
    const passwordGrant = vi
      .fn<FirebaseSignInDeps['passwordGrant']>()
      .mockResolvedValueOnce({ ok: false, reason: 'invalid' })
      .mockResolvedValueOnce({ ok: true, session: session() });
    const newPassword = vi.fn().mockReturnValueOnce('pw-1').mockReturnValueOnce('pw-2');
    const d = deps({ passwordGrant, newPassword });
    await expect(firebaseSignIn('t', d)).resolves.toEqual(session());
    expect(d.setPassword).toHaveBeenLastCalledWith(USER, 'pw-2');
  });

  it('gives up after the retry', async () => {
    const d = deps({ passwordGrant: vi.fn(async () => ({ ok: false as const, reason: 'invalid' as const })) });
    expect(await appErrorCode(firebaseSignIn('t', d))).toBe('PROVIDER_UNAVAILABLE');
    expect(d.passwordGrant).toHaveBeenCalledTimes(2);
  });

  it('passes on Supabase rate limiting', async () => {
    const d = deps({
      passwordGrant: vi.fn(async () => ({ ok: false as const, reason: 'rate_limited' as const })),
    });
    expect(await appErrorCode(firebaseSignIn('t', d))).toBe('RATE_LIMITED');
  });

  it('refuses a session for a different user than the one prepared', async () => {
    const d = deps({
      passwordGrant: vi.fn(async () => ({ ok: true as const, session: session(OPERATOR) })),
    });
    expect(await appErrorCode(firebaseSignIn('t', d))).toBe('PROVIDER_UNAVAILABLE');
  });
});

describe('newSignInPassword', () => {
  it('is long, random and carries every character class', () => {
    const a = newSignInPassword();
    expect(a.length).toBeGreaterThanOrEqual(40);
    expect(a).toMatch(/[a-z]/);
    expect(a).toMatch(/[A-Z]/);
    expect(a).toMatch(/\d/);
    expect(a).toMatch(/[^A-Za-z0-9]/);
    expect(newSignInPassword()).not.toBe(a);
  });
});
