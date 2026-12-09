/**
 * "Share → Bharatfill": PDFs and photos another app (WhatsApp, Gmail, Files, the gallery) sends
 * to this app, through the local native module in `modules/share-intake` (Android only).
 *
 * The native side refuses anything but another app's `content://` files of the types Upload can
 * read, and copies each into the app's cache under a random name. `app/import.tsx` takes them
 * (`?shared=1`) and treats them exactly like file-picker copies: password PDFs, e-Aadhaar, the
 * page limit and the end-of-upload report all behave the same, and every copy is deleted once
 * sealed into the vault or discarded.
 *
 * A file's name is passed on only so Upload can recognise an e-Aadhaar; it is never stored,
 * shown back or logged.
 */

import { requireOptionalNativeModule } from 'expo';
import { z } from 'zod';

import { MULTI_PAGE_LIMIT, toFileUri } from './scan-session';

/** Name the native module registers (`ShareIntakeModule.kt`). */
export const SHARE_INTAKE_MODULE = 'BharatfillShareIntake';

/** Largest file taken from a share: well above any phone scan or e-Aadhaar, short of a video. */
export const SHARE_MAX_BYTES = 25 * 1024 * 1024;

type Subscription = { remove(): void };

type NativeShareIntake = {
  hasPending(): boolean;
  take(maxFiles: number, maxBytes: number): Promise<unknown>;
  discard(): void;
  addListener(event: 'onShare', listener: () => void): Subscription;
};

export type SharedFile = {
  readonly uri: string;
  readonly mimeType: string;
  readonly name: string | null;
};

/** What a share left out before anything reached Upload. */
export type ShareSkipped = {
  readonly unsupported: number;
  readonly tooLarge: number;
  readonly unreadable: number;
  readonly overLimit: number;
};

export type SharedIntake = {
  readonly files: readonly SharedFile[];
  readonly skipped: ShareSkipped;
};

export const EMPTY_SHARED_INTAKE: SharedIntake = {
  files: [],
  skipped: { unsupported: 0, tooLarge: 0, unreadable: 0, overLimit: 0 },
};

const count = z.number().int().min(0).max(10_000);

const intakeSchema = z.object({
  files: z
    .array(
      z.object({
        uri: z.string().min(1).max(4096),
        mimeType: z.enum(['application/pdf', 'image/jpeg', 'image/png']),
        name: z.string().max(255).nullable().optional(),
      }),
    )
    .max(100),
  skipped: z.object({
    unsupported: count,
    tooLarge: count,
    unreadable: count,
    overLimit: count,
  }),
});

/**
 * What the native module reported for `take`. Throws when the shape is wrong. A file outside the
 * app's cache folder is dropped and counted as unreadable: Upload only ever handles, and later
 * deletes, the app's own temporary copies.
 */
export function parseSharedIntake(raw: unknown, cacheUri: string): SharedIntake {
  const parsed = intakeSchema.parse(raw);
  const cache = cacheUri.endsWith('/') ? cacheUri : `${cacheUri}/`;
  const files: SharedFile[] = [];
  let outside = 0;
  for (const file of parsed.files) {
    const uri = toFileUri(file.uri);
    if (!uri.startsWith(cache) || uri.includes('/../')) {
      outside += 1;
      continue;
    }
    files.push({ uri, mimeType: file.mimeType, name: file.name ?? null });
  }
  return {
    files,
    skipped: { ...parsed.skipped, unreadable: parsed.skipped.unreadable + outside },
  };
}

function nativeIntake(): NativeShareIntake | null {
  try {
    return requireOptionalNativeModule<NativeShareIntake>(SHARE_INTAKE_MODULE);
  } catch {
    return null;
  }
}

/**
 * Set once Upload has been opened for the waiting share, until Upload takes it (or it is
 * dropped, or a new share arrives): so the same share never opens Upload twice while its files
 * are still being copied.
 */
let claimed = false;

/** Upload is being opened for the waiting share. */
export function claimPendingShare(): void {
  claimed = true;
}

/**
 * Whether a share is waiting to be taken and nobody has claimed it yet. False on iOS and on
 * builds without the module.
 */
export function hasPendingShare(): boolean {
  if (claimed) return false;
  try {
    return nativeIntake()?.hasPending() === true;
  } catch {
    return false;
  }
}

/** Calls `listener` whenever a share arrives while the app is running. */
export function addShareListener(listener: () => void): Subscription {
  const intake = nativeIntake();
  if (!intake) return { remove: () => undefined };
  return intake.addListener('onShare', () => {
    // A new share is new work, even if an earlier one is still being taken.
    claimed = false;
    listener();
  });
}

/** Copies the waiting share's files into the cache and forgets the share. */
export async function takeSharedFiles(cacheUri: string): Promise<SharedIntake> {
  const intake = nativeIntake();
  try {
    if (!intake) return EMPTY_SHARED_INTAKE;
    return parseSharedIntake(await intake.take(MULTI_PAGE_LIMIT, SHARE_MAX_BYTES), cacheUri);
  } finally {
    claimed = false;
  }
}

/** Forgets the waiting share without copying anything. */
export function discardPendingShare(): void {
  claimed = false;
  try {
    nativeIntake()?.discard();
  } catch {
    // Nothing was copied; an unreadable share simply goes.
  }
}
