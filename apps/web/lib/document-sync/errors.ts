/**
 * Why a document did not sync, as a short code (migration 0054). The code is what lands in
 * `app_sync_error` / `share_error` and in log lines: a step name, never a message, because a
 * database or storage message can quote row values (docs/SECURITY.md §5).
 */

export const SYNC_STEPS = [
  /** The citizen's wrapped document key could not be read. */
  'key_lookup',
  /** This server's VAULT_MASTER_KEY is not the one that wrapped the key. */
  'unwrap_key',
  /** The stored bytes could not be read back. */
  'download',
  /** The vault ciphertext did not open for this account and row. */
  'decrypt',
  /** The bytes are not the type the phone or operator declared. */
  'mime_mismatch',
  /** A file type the vault does not hold (only JPEG, PNG, WebP and PDF). */
  'unsupported_type',
  /** Over the vault's 15 MB file limit. */
  'too_large',
  /** Writing the bytes failed. */
  'upload',
  /** Writing the row failed. */
  'insert',
  /** Copying a file into a centre's profile failed. */
  'copy',
  /** Recording the link or the state failed. */
  'link',
  /** Anything not named above. */
  'unknown',
] as const;

export type SyncStep = (typeof SYNC_STEPS)[number];

/** Failures that another attempt cannot fix: the file stays unshared and the phone says why. */
export const PERMANENT_STEPS: ReadonlySet<SyncStep> = new Set([
  'decrypt',
  'mime_mismatch',
  'unsupported_type',
  'too_large',
]);

export class SyncError extends Error {
  readonly step: SyncStep;
  readonly code: string | null;
  constructor(step: SyncStep, cause?: unknown) {
    super(`document sync failed at ${step}`);
    this.name = 'SyncError';
    this.step = step;
    this.code = errorCode(cause);
  }
}

function errorCode(cause: unknown): string | null {
  if (!cause || typeof cause !== 'object') return null;
  const record = cause as { code?: unknown; statusCode?: unknown; name?: unknown };
  const code = record.code ?? record.statusCode ?? record.name;
  return typeof code === 'string' || typeof code === 'number' ? String(code).slice(0, 40) : null;
}

/** The step a thrown value failed at; anything that is not a `SyncError` is `unknown`. */
export function stepOf(thrown: unknown): SyncStep {
  return thrown instanceof SyncError ? thrown.step : 'unknown';
}

/** Log fields for a failure: step and database / storage code only. */
export function syncFailure(thrown: unknown): { step: SyncStep; code: string | null } {
  if (thrown instanceof SyncError) return { step: thrown.step, code: thrown.code };
  return { step: 'unknown', code: errorCode(thrown) };
}

/** Postgres / PostgREST codes for a table, column or function the database does not have yet. */
export function isSchemaBehind(error: { code?: string | null } | null | undefined): boolean {
  const code = error?.code;
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    code === '42883' ||
    code === 'PGRST202' ||
    code === '42P01' ||
    code === 'PGRST205'
  );
}
