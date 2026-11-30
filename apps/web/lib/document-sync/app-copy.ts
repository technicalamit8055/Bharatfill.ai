/**
 * What an operator is told after an upload about the customer's BharatDoc app (0047, 0054).
 *
 *   added      the file is in the citizen's app; the phone fetches it on its next sync.
 *   failed     it did not get there. The document's badge offers Retry, and the server retries
 *              on its own whenever the citizen's phone syncs or the profile is opened.
 *   not_added  an upload on the app row that did not go in for the citizen's own reasons (cloud
 *              backup off). Never says which: that is the citizen's setting, not the centre's
 *              business.
 *
 * Absent (undefined): the customer has no app to share with, so there is nothing to say.
 * Pure and client-safe: the upload forms import the type.
 */

export type AppCopy = 'added' | 'failed' | 'not_added';

export type ShareResultLike = 'synced' | 'failed' | 'removed' | 'not_shared';

export function appCopyFor(
  result: ShareResultLike,
  options: { appRow: boolean },
): AppCopy | undefined {
  if (result === 'synced') return 'added';
  if (result === 'failed') return 'failed';
  return options.appRow ? 'not_added' : undefined;
}
