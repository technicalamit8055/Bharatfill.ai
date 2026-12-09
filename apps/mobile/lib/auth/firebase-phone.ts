/**
 * Firebase phone verification on the device (docs/VAULT_BRIDGE_DESIGN.md D9, changed
 * 2026-12-09): Firebase sends the sign-in SMS and checks the code. What comes out is a Firebase
 * ID token, which `lib/cloud/phone-sign-in.ts` exchanges for our own Supabase session; Firebase
 * is signed out straight after, so it never holds a lasting session on the phone.
 *
 * Android may verify the number without the citizen typing anything — instantly, or by reading
 * the SMS itself. That is reported through `onFirebaseAutoVerified`.
 *
 * Needs a build with `google-services.json` (see apps/mobile/README.md). Without it the native
 * default app does not exist, `firebasePhoneAvailable()` is false, and sign-in falls back to
 * Supabase's own SMS. Nothing here logs or stores the number or the code; the pending
 * verification lives in memory only.
 */

import { getApps } from '@react-native-firebase/app';
import {
  getAuth,
  getIdToken,
  PhoneAuthProvider,
  signInWithCredential,
  signOut,
  verifyPhoneNumber,
  type AuthCredential,
} from '@react-native-firebase/auth';

import type { AuthFailure, AuthResult } from '../cloud/auth-client';
import { firebaseErrorCode, firebaseFailure } from './firebase-errors';

type Pending = {
  readonly phoneE164: string;
  verificationId: string | null;
  /** The code Android read from the SMS itself, or null (instant verification has none). */
  autoCode: string | null;
  autoVerified: boolean;
};

let pending: Pending | null = null;
const autoVerifiedListeners = new Set<() => void>();

function failed(error: unknown): AuthFailure {
  // The code only: Firebase's messages can carry the phone number.
  if (__DEV__) console.warn('[firebase-phone] failed:', firebaseErrorCode(error) ?? 'no code');
  return firebaseFailure(error);
}

/** True when this build carries a Firebase project (google-services.json). */
export function firebasePhoneAvailable(): boolean {
  try {
    return getApps().length > 0;
  } catch {
    return false;
  }
}

export type CodeRequest = { ok: true } | { ok: false; reason: AuthFailure };

/**
 * Asks Firebase to send a code to `+91XXXXXXXXXX`. Resolves once the SMS is on its way, or once
 * Android has already verified the number (then `firebaseAutoVerified()` is true).
 */
export async function requestFirebaseCode(
  phoneE164: string,
  forceResend = false,
): Promise<CodeRequest> {
  // A Firebase user left from an earlier, unfinished sign-in (another number, perhaps) goes.
  if (currentUserFor(null)) await endFirebaseSignIn();

  return new Promise((resolve) => {
    let settled = false;
    const settle = (result: CodeRequest) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    const current: Pending = { phoneE164, verificationId: null, autoCode: null, autoVerified: false };
    pending = current;

    try {
      verifyPhoneNumber(getAuth(), phoneE164, forceResend).on(
        'state_changed',
        (snapshot) => {
          if (pending !== current) return; // a newer request replaced this one
          switch (snapshot.state) {
            case 'sent':
            case 'timeout':
              current.verificationId = snapshot.verificationId || current.verificationId;
              settle({ ok: true });
              break;
            case 'verified':
              current.verificationId = snapshot.verificationId || current.verificationId;
              current.autoCode = snapshot.code;
              current.autoVerified = true;
              if (settled) autoVerifiedListeners.forEach((listener) => listener());
              settle({ ok: true });
              break;
            case 'error':
              settle({ ok: false, reason: failed(snapshot.error) });
              break;
          }
        },
        // Errors also arrive above as an 'error' snapshot; this only keeps them from going
        // unhandled.
        () => undefined,
      );
    } catch (error) {
      settle({ ok: false, reason: failed(error) });
    }
  });
}

/** True when Android verified the pending number without a typed code. */
export function firebaseAutoVerified(): boolean {
  return pending?.autoVerified === true;
}

/** Called when Android verifies the pending number after the OTP screen is already open. */
export function onFirebaseAutoVerified(listener: () => void): () => void {
  autoVerifiedListeners.add(listener);
  return () => {
    autoVerifiedListeners.delete(listener);
  };
}

/** The signed-in Firebase user, if it is for `phoneE164` (or any user, given `null`). */
function currentUserFor(phoneE164: string | null) {
  try {
    const user = getAuth().currentUser;
    if (!user) return null;
    return phoneE164 === null || user.phoneNumber === phoneE164 ? user : null;
  } catch {
    return null;
  }
}

async function idTokenFor(credential: () => AuthCredential): Promise<AuthResult<string>> {
  // Verified already, but the exchange with our server failed (no network, say): the Firebase
  // sign-in still stands, so retrying needs no new code.
  const verified = pending ? currentUserFor(pending.phoneE164) : null;
  try {
    if (verified) return { ok: true, value: await getIdToken(verified, true) };
    const { user } = await signInWithCredential(getAuth(), credential());
    return { ok: true, value: await getIdToken(user, true) };
  } catch (error) {
    return { ok: false, reason: failed(error) };
  }
}

/** Checks the code the citizen typed; on success, a fresh Firebase ID token. */
export function firebaseIdTokenForCode(code: string): Promise<AuthResult<string>> {
  if (!pending?.verificationId) return Promise.resolve({ ok: false, reason: 'invalid_code' });
  const { verificationId } = pending;
  return idTokenFor(() => PhoneAuthProvider.credential(verificationId, code));
}

/** Finishes an Android auto-verification; on success, a fresh Firebase ID token. */
export function firebaseIdTokenForAutoVerification(): Promise<AuthResult<string>> {
  if (!pending?.autoVerified) return Promise.resolve({ ok: false, reason: 'invalid_code' });
  const { verificationId, autoCode } = pending;
  return idTokenFor(() =>
    verificationId && autoCode
      ? PhoneAuthProvider.credential(verificationId, autoCode)
      : // Instant verification carries no code. With no verification id, the native module
        // signs in with the credential it cached from that verification.
        PhoneAuthProvider.credential(null as unknown as string, null as unknown as string),
  );
}

/** Forgets the pending verification and signs out of Firebase (best effort). */
export async function endFirebaseSignIn(): Promise<void> {
  pending = null;
  try {
    await signOut(getAuth());
  } catch {
    // Nobody signed in — nothing to do.
  }
}
