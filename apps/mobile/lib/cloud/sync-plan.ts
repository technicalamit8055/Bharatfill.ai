/**
 * What document sync should do next, decided from the on-phone vault index alone.
 * docs/VAULT_BRIDGE_DESIGN.md §3.2. Pure, so it is tested without a device.
 *
 * Rules, in the order the actions run:
 *
 *   1. delete  every queued cloud copy (`cloudDeletes`): documents deleted here, or switched to
 *              "phone only", after they synced. Runs even with cloud backup off — removing a
 *              copy is always allowed.
 *   2. update  a synced document whose title, type or folder changed here since it synced (a
 *              copy synced before folders synced has no folder recorded, so it is sent once).
 *   3. upload  a document with no cloud copy, unless it is phone-only or cloud backup is off.
 *
 * Never: delete a cloud copy just because this phone does not have the document. A restored or
 * second phone starts with an empty local vault; reading absence as deletion would wipe the
 * citizen's cloud vault.
 */

import {
  DISPLAY_NAME_MAX_LENGTH,
  DOCUMENT_TYPES,
  isDocumentFolder,
  type DocumentFolder,
  type DocumentType,
} from '@assistigo/core';

import { VAULT_CATEGORIES, type VaultCategoryKey } from '../vault/categories';

import {
  type DocumentSource,
  type IncomingChange,
  MAX_TITLE_LENGTH,
  type VaultDocument,
  type VaultIndex,
} from '../vault/vault-index';

export type SyncAction =
  | { readonly kind: 'delete'; readonly cloudId: string }
  | {
      readonly kind: 'update';
      readonly documentId: string;
      readonly cloudId: string;
      readonly title: string;
      readonly documentType: DocumentType;
      readonly category: DocumentFolder;
    }
  | {
      readonly kind: 'upload';
      readonly documentId: string;
      readonly title: string;
      readonly documentType: DocumentType;
      readonly category: DocumentFolder;
    };

/** The server's title limit (120) is under the display-name limit; the vault's own is 80. */
const MAX_CLOUD_TITLE = Math.min(120, DISPLAY_NAME_MAX_LENGTH);

/** The title the cloud copy carries: the citizen's, or what the vault shows for an untitled one. */
export function cloudTitle(
  document: VaultDocument,
  untitled: (source: DocumentSource) => string,
): string {
  const title = (document.title ?? '').trim() || untitled(document.source).trim() || 'Document';
  return title.slice(0, MAX_CLOUD_TITLE);
}

/**
 * The folder the cloud copy carries, so the operator dashboard shows the document where the
 * citizen filed it. A document in no folder is `other`.
 */
export function cloudCategory(document: VaultDocument): DocumentFolder {
  return document.category ?? 'other';
}

/** A document saved without a type is synced as `generic`. */
export function cloudDocumentType(document: VaultDocument): DocumentType {
  return document.documentType ?? 'generic';
}

export function planSync(
  index: VaultIndex,
  options: { cloudEnabled: boolean; untitled: (source: DocumentSource) => string },
): SyncAction[] {
  const actions: SyncAction[] = [];

  for (const cloudId of index.cloudDeletes ?? []) actions.push({ kind: 'delete', cloudId });

  for (const document of index.documents) {
    const title = cloudTitle(document, options.untitled);
    const documentType = cloudDocumentType(document);
    const category = cloudCategory(document);

    // A family member's document never leaves the phone (lib/family/family.ts). The index
    // already marks it phone-only; this holds even for an index that somehow does not.
    const staysOnPhone = document.phoneOnly === true || document.memberId !== undefined;

    if (document.cloud) {
      if (staysOnPhone) continue; // withPhoneOnly / withDocumentMember queued the delete.
      if (
        document.cloud.title !== title ||
        document.cloud.documentType !== documentType ||
        document.cloud.category !== category
      ) {
        actions.push({
          kind: 'update',
          documentId: document.id,
          cloudId: document.cloud.id,
          title,
          documentType,
          category,
        });
      }
      continue;
    }

    if (!options.cloudEnabled || staysOnPhone) continue;
    actions.push({ kind: 'upload', documentId: document.id, title, documentType, category });
  }

  return actions;
}

/**
 * The single file a document syncs as — what an operator later attaches to a portal: a lone
 * JPEG, PNG or WebP page as itself; anything else (several pages, or HEIC) as one PDF.
 */
export function syncFileKind(document: VaultDocument): 'image' | 'pdf' {
  const [first] = document.pages;
  if (document.pages.length === 1 && first && first.mimeType !== 'image/heic') return 'image';
  return 'pdf';
}

/** What `planPulls` needs from a cloud document listing. */
export type PullCandidate = {
  readonly id: string;
  readonly status: 'pending' | 'ready';
  readonly addedByCentre?: string | null | undefined;
};

/**
 * Cloud documents a centre added for the citizen (0047; design §17) that this phone does not
 * hold yet, oldest listing order kept. Never one this phone already links to, and never one
 * whose delete is queued here — a document the citizen deleted must not come back.
 *
 * Only centre-added documents are pulled: the phone's own uploads are already on some phone,
 * and pulling those would be a restore, which has its own rules (design §3.3).
 */
export function planPulls<T extends PullCandidate>(index: VaultIndex, cloud: readonly T[]): T[] {
  const held = new Set(index.documents.flatMap((document) => document.cloud?.id ?? []));
  const deleting = new Set(index.cloudDeletes ?? []);
  // Already found not to open on this phone: not downloaded again until the citizen retries.
  const waiting = new Set((index.cloudHeld ?? []).map((entry) => entry.id));
  return cloud.filter(
    (document) =>
      document.status === 'ready' &&
      typeof document.addedByCentre === 'string' &&
      document.addedByCentre.length > 0 &&
      !held.has(document.id) &&
      !deleting.has(document.id) &&
      !waiting.has(document.id),
  );
}

/** The local details for a pulled document: the vault's own limits and vocabularies. */
export function pulledDetails(document: {
  readonly title: string;
  readonly documentType: string;
  readonly category: string;
}): {
  title: string;
  documentType: DocumentType;
  category: VaultCategoryKey | null;
  cloudCategory: DocumentFolder;
} {
  const title =
    document.title.replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE_LENGTH).trim() || 'Document';
  const known = (DOCUMENT_TYPES as readonly string[]).includes(document.documentType);
  const documentType =
    known && document.documentType !== 'unknown'
      ? (document.documentType as DocumentType)
      : 'generic';
  const cloudCategory: DocumentFolder = isDocumentFolder(document.category)
    ? document.category
    : 'other';
  const category = (VAULT_CATEGORIES as readonly string[]).includes(cloudCategory)
    ? (cloudCategory as VaultCategoryKey)
    : null;
  return { title, documentType, category, cloudCategory };
}

/** What `planIncoming` needs from a cloud document listing. */
export type IncomingCandidate = {
  readonly id: string;
  readonly title: string;
  readonly documentType: string;
  readonly category: string;
};

/**
 * Changes made on the server side since this phone last synced a document — a centre filed the
 * file it added under its real type, or the citizen renamed it on another phone — to bring in
 * here. Three-way: only when the server copy differs from what this phone last recorded AND the
 * phone has not changed the document itself since (otherwise the phone's own edit wins and
 * `planSync` sends it). A copy recorded before folders synced is left to `planSync`.
 */
export function planIncoming(
  index: VaultIndex,
  cloud: readonly IncomingCandidate[],
  untitled: (source: DocumentSource) => string,
): IncomingChange[] {
  const byId = new Map(cloud.map((document) => [document.id, document]));
  const changes: IncomingChange[] = [];
  for (const document of index.documents) {
    const recorded = document.cloud;
    if (!recorded || recorded.category === undefined || document.phoneOnly) continue;
    const server = byId.get(recorded.id);
    if (!server) continue;

    const unchangedHere =
      cloudTitle(document, untitled) === recorded.title &&
      cloudDocumentType(document) === recorded.documentType &&
      cloudCategory(document) === recorded.category;
    if (!unchangedHere) continue;

    const details = pulledDetails(server);
    const serverTitle = server.title.trim().slice(0, MAX_CLOUD_TITLE) || details.title;
    const next = {
      id: recorded.id,
      title: serverTitle,
      documentType: details.documentType,
      category: details.cloudCategory,
    };
    if (
      next.title === recorded.title &&
      next.documentType === recorded.documentType &&
      next.category === recorded.category
    ) {
      continue;
    }
    changes.push({
      documentId: document.id,
      expected: recorded,
      cloud: next,
      title: details.title,
      documentType: details.documentType,
      category: details.category,
    });
  }
  return changes;
}

/**
 * Documents to take off this phone because the centre that added them took them back (0054):
 * only ones pulled in from a centre (`addedByCentre`). The citizen's own documents are never
 * removed by anything a centre does.
 */
export function planWithdrawn(index: VaultIndex, withdrawn: readonly string[]): string[] {
  const gone = new Set(withdrawn);
  return index.documents.flatMap((document) =>
    document.addedByCentre && document.cloud && gone.has(document.cloud.id)
      ? [document.cloud.id]
      : [],
  );
}

/**
 * What Document Details says about a document's trip to the cyber cafes it is shared with:
 * `shared` (there), `sending` (not uploaded or not copied yet), `retrying` (the server could
 * not copy it yet and keeps trying), `unreadable` (the server cannot open it: re-save it),
 * `tooLarge` / `uploadFailed` (the upload from this phone did not go through). Null for a
 * document kept on this phone, which never leaves it.
 */
export type CloudSyncStatus =
  'shared' | 'sending' | 'retrying' | 'unreadable' | 'tooLarge' | 'uploadFailed';

export function cloudSyncStatus(document: VaultDocument): CloudSyncStatus | null {
  if (document.phoneOnly === true) return null;
  if (!document.cloud) {
    if (document.uploadIssue === 'too_large') return 'tooLarge';
    if (document.uploadIssue === 'failed') return 'uploadFailed';
    return 'sending';
  }
  if (document.cloudShare === 'failed') {
    return document.cloudProblem === 'unreadable' ? 'unreadable' : 'retrying';
  }
  if (document.cloudShare === 'pending') return 'sending';
  // `shared`, or an older server that does not say: the copy is in the cloud vault.
  return 'shared';
}

/** Whether Retry on Document Details can help. */
export function canRetrySync(status: CloudSyncStatus | null): boolean {
  return status === 'sending' || status === 'retrying' || status === 'uploadFailed';
}

// ---- What the screens say about sync ------------------------------------------------------

/**
 * How a sync run ended. `unavailable`: this build has no cloud. `no_account`: signed in but
 * never signed up. `not_set_up`: signed in, but this phone does not hold the vault key yet
 * (Vault PIN not entered here). `other_account`: this phone's vault is bound to a different
 * cloud account (someone else signed in here before), so nothing is synced.
 */
export type SyncOutcome =
  | 'done'
  | 'partial'
  | 'offline'
  | 'signed_out'
  | 'unavailable'
  | 'no_account'
  | 'not_set_up'
  | 'other_account';

/**
 * Whether documents can reach a cyber cafe from this phone right now — what decides if the
 * "Ready for your cyber cafe" switch is offered at all, or the screen says what is missing.
 *
 *   unavailable    offline-only build: nothing about the cloud is shown
 *   signed_out     not signed in (or never signed up)
 *   locked         signed in, but the Vault PIN has not been entered on this phone
 *   other_account  the vault here belongs to another account
 *   backup_off     the citizen turned cloud backup off
 *   ready          documents marked for cyber cafes will be uploaded
 */
export type CloudReadiness =
  'unavailable' | 'signed_out' | 'locked' | 'other_account' | 'backup_off' | 'ready';

/** What this phone knows without asking the server. */
export type LocalCloudFacts = {
  readonly configured: boolean;
  readonly signedIn: boolean;
  /** The vault key and device id for this account are on the phone. */
  readonly unlocked: boolean;
  /** The vault is bound to a different account. */
  readonly boundElsewhere: boolean;
  /** As the last sync saw the account; null before any sync this session. */
  readonly cloudEnabled: boolean | null;
};

export function readinessOf(facts: LocalCloudFacts): CloudReadiness {
  if (!facts.configured) return 'unavailable';
  if (!facts.signedIn) return 'signed_out';
  if (!facts.unlocked) return 'locked';
  if (facts.boundElsewhere) return 'other_account';
  if (facts.cloudEnabled === false) return 'backup_off';
  return 'ready';
}

/**
 * Readiness after a sync run ended with `outcome`. Offline and partial runs say nothing new
 * about the account, so they keep what was known — except that a run that got as far as
 * syncing proves the account works, so `backup_off` comes from `cloudEnabled`.
 */
export function readinessAfter(
  outcome: SyncOutcome,
  previous: CloudReadiness,
  cloudEnabled: boolean | null,
): CloudReadiness {
  switch (outcome) {
    case 'unavailable':
      return 'unavailable';
    case 'signed_out':
    case 'no_account':
      return 'signed_out';
    case 'not_set_up':
      return 'locked';
    case 'other_account':
      return 'other_account';
    case 'done':
    case 'partial':
      return cloudEnabled === false ? 'backup_off' : 'ready';
    case 'offline':
      return previous;
  }
}

/** The small sync mark on a Vault card. */
export type SyncBadge = 'synced' | 'pending' | 'failed' | 'phone_only';

/**
 * The card's mark from Details' status. Only shown while sharing works (`ready`): otherwise
 * every document would read "pending", and the banner says why instead.
 */
export function syncBadgeOf(document: VaultDocument, readiness: CloudReadiness): SyncBadge | null {
  if (readiness !== 'ready') return null;
  const status = cloudSyncStatus(document);
  switch (status) {
    case null:
      return 'phone_only';
    case 'shared':
      return 'synced';
    case 'sending':
    case 'retrying':
      return 'pending';
    case 'unreadable':
    case 'tooLarge':
    case 'uploadFailed':
      return 'failed';
  }
}

/** The Vault's sync banner: what it says, and the one thing it offers. */
export type VaultSyncSummary = {
  readonly kind:
    | 'signed_out'
    | 'locked'
    | 'other_account'
    | 'backup_off'
    | 'syncing'
    | 'failed'
    | 'held'
    | 'pending'
    | 'synced';
  readonly tone: 'neutral' | 'progress' | 'warning' | 'success';
  readonly count: number;
  readonly action: 'sign_in' | 'unlock' | 'retry' | null;
};

/**
 * One line for the whole vault, most urgent first: why nothing can sync; a sync running; uploads
 * that failed; cafe files that wait (PDFs this phone cannot open); uploads still waiting; all
 * done. Null when there is nothing to say (offline build, or no document that leaves the phone
 * and nothing held).
 */
export function vaultSyncSummary(input: {
  readonly documents: readonly VaultDocument[];
  readonly heldCount: number;
  readonly readiness: CloudReadiness;
  readonly syncing: boolean;
}): VaultSyncSummary | null {
  const { documents, heldCount, readiness, syncing } = input;
  if (readiness === 'unavailable') return null;
  const leaving = documents.filter((document) => document.phoneOnly !== true);

  if (readiness !== 'ready') {
    if (leaving.length === 0 && heldCount === 0) return null;
    const action =
      readiness === 'signed_out' ? 'sign_in' : readiness === 'locked' ? 'unlock' : null;
    return { kind: readiness, tone: 'neutral', count: leaving.length, action };
  }

  const badges = leaving.map((document) => syncBadgeOf(document, readiness));
  const failed = badges.filter((badge) => badge === 'failed').length;
  const pending = badges.filter((badge) => badge === 'pending').length;
  const synced = badges.filter((badge) => badge === 'synced').length;

  if (syncing && (pending > 0 || failed > 0)) {
    return { kind: 'syncing', tone: 'progress', count: pending + failed, action: null };
  }
  if (failed > 0) return { kind: 'failed', tone: 'warning', count: failed, action: 'retry' };
  if (heldCount > 0) return { kind: 'held', tone: 'warning', count: heldCount, action: 'retry' };
  if (pending > 0) return { kind: 'pending', tone: 'neutral', count: pending, action: 'retry' };
  if (synced > 0) return { kind: 'synced', tone: 'success', count: synced, action: null };
  return null;
}
