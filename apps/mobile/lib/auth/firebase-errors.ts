/**
 * What a Firebase phone-auth error means to the citizen, as one of the app's existing sign-in
 * failures (`cloud.errors.*`). Pure, so it is tested in Node without the native module.
 *
 * Firebase's codes arrive as `auth/<code>` (sometimes without the prefix). Only the code is
 * read, never the message: messages can echo the phone number.
 */

import type { AuthFailure } from '../cloud/auth-client';

const BY_CODE: Readonly<Record<string, AuthFailure>> = {
  'invalid-verification-code': 'invalid_code',
  'invalid-verification-id': 'invalid_code',
  'missing-verification-code': 'invalid_code',
  'code-expired': 'invalid_code',
  'session-expired': 'invalid_code',
  'too-many-requests': 'rate_limited',
  'quota-exceeded': 'rate_limited',
  'network-request-failed': 'network',
  'internal-error': 'unavailable',
  unknown: 'unavailable',
  // The number, or this build of the app, was refused (bad number, region not enabled, or the
  // app's signing key / Play Integrity not registered in the Firebase project).
  'invalid-phone-number': 'rejected',
  'missing-phone-number': 'rejected',
  'operation-not-allowed': 'rejected',
  'app-not-authorized': 'rejected',
  'missing-client-identifier': 'rejected',
  'captcha-check-failed': 'rejected',
  'user-disabled': 'rejected',
};

/** The bare Firebase code (`invalid-verification-code`), or `null` when there is none. */
export function firebaseErrorCode(error: unknown): string | null {
  if (typeof error !== 'object' || error === null || !('code' in error)) return null;
  const code = (error as { code: unknown }).code;
  if (typeof code !== 'string' || code.trim() === '') return null;
  return code.trim().replace(/^auth\//, '');
}

export function firebaseFailure(error: unknown): AuthFailure {
  const code = firebaseErrorCode(error);
  return (code === null ? undefined : BY_CODE[code]) ?? 'unavailable';
}
