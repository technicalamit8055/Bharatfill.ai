import 'server-only';

import { randomUUID } from 'node:crypto';
import {
  CITIZEN_APP_ORGANIZATION_ID,
  DOCUMENT_BUCKET,
  documentStoragePath,
  isStoreOnlyDocumentType,
  mirrorFolderFrom,
  sniffMimeType,
  type DocumentType,
} from '@assistigo/core';
import { logger } from '../api/logger';
import { unwrapDocumentKey } from '../citizen/secrets';
import { openVaultFile } from '../citizen/vault-file';
import type { AssistigoSupabaseClient } from '../supabase/server';
import { sharingCentres, type AppAccount, type CentreLink } from './account';
import { PERMANENT_STEPS, SyncError, isSchemaBehind, stepOf, syncFailure, type SyncStep } from './errors';
import { queueExtraction } from './extraction';
import { mirrorDocumentType, mirrorFilename } from './names';

/**
 * The hub of a shared document (migration 0054; docs/VAULT_BRIDGE_DESIGN.md §19).
 *
 * A document the citizen shares lives once in their vault (`citizen_vault_documents`, sealed
 * with their document key). Everything an operator sees is a copy that names that row in
 * `documents.vault_document_id`, one per organization:
 *
 *   the app copy      in the BharatDoc app organization (0041): decrypted on the server and read
 *                     by the usual pipeline. What roaming visitors see, and the source of —
 *   centre copies     in each centre that holds the citizen as its own customer (0053), while
 *                     that centre is not locked (0046).
 *   the original      when a centre added the document, its own file is linked too, so it is
 *                     never copied back into that centre.
 *
 * `shareVaultDocument` makes whatever copies are missing and records the outcome on the vault
 * row (`share_state`), so a failure is visible and retried rather than a log line. Every step is
 * idempotent: the unique (organization, vault document) index turns a racing copy into a no-op.
 *
 * Service role. Ids, steps and codes only in logs — never a title, name or number.
 */

type Db = AssistigoSupabaseClient;

export const VAULT_BUCKET = 'citizen-vault';

/** How many documents one reconcile pass shares or copies, so a backlog never stalls a call. */
export const SHARE_BATCH_LIMIT = 5;

/** After this many failed attempts a document waits for the citizen to change it. */
export const MAX_SHARE_ATTEMPTS = 8;

/** Copy statuses whose bytes are verified and kept: not a reserved upload, not a rejected one. */
const COPYABLE_STATUSES = new Set(['processing', 'extracted', 'review_required', 'verified', 'stored']);

export const VAULT_COLUMNS =
  'id, citizen_id, document_type, category, title, storage_path, mime_type, status, deleted_at, share_state, share_error, share_attempts, origin_document_id, origin_derivative_id, added_by_organization_id';

export type VaultRow = {
  id: string;
  citizen_id: string;
  document_type: string;
  category: string;
  title: string;
  storage_path: string;
  mime_type: string;
  status: 'pending' | 'ready';
  deleted_at?: string | null;
  share_state?: 'pending' | 'shared' | 'failed';
  share_error?: string | null;
  share_attempts?: number;
  origin_document_id?: string | null;
  origin_derivative_id?: string | null;
  added_by_organization_id?: string | null;
};

/** A customer-side copy, as much of it as copying and following need. */
export type CopyRow = {
  id: string;
  organization_id: string;
  customer_id: string | null;
  original_filename: string;
  storage_bucket: string;
  storage_path: string;
  mime_type: string;
  size_bytes: number;
  document_type: DocumentType;
  status: string;
  label: string | null;
  folder?: string | null;
  deleted_at?: string | null;
};

const COPY_COLUMNS =
  'id, organization_id, customer_id, original_filename, storage_bucket, storage_path, mime_type, size_bytes, document_type, status, label, folder, deleted_at';

const FROM_APP_LABEL = 'BharatDoc app';

// ---------------------------------------------------------------------------
// Reading the vault
// ---------------------------------------------------------------------------

/** The citizen's document key, unwrapped with this server's master key. */
export async function loadDocumentKey(db: Db, citizenId: string): Promise<Buffer> {
  const { data, error } = await db
    .from('citizen_vault_keys')
    .select('wrapped_key')
    .eq('citizen_id', citizenId)
    .single();
  if (error || !data) throw new SyncError('key_lookup', error);
  try {
    return unwrapDocumentKey(citizenId, (data as { wrapped_key: string }).wrapped_key);
  } catch (thrown) {
    throw new SyncError('unwrap_key', thrown);
  }
}

/** The plaintext of a vault file, checked to be the type it claims. */
async function openVault(db: Db, vault: VaultRow): Promise<Buffer> {
  const { data: blob, error } = await db.storage.from(VAULT_BUCKET).download(vault.storage_path);
  if (error || !blob) throw new SyncError('download', error);
  const key = await loadDocumentKey(db, vault.citizen_id);
  let plaintext: Buffer;
  try {
    plaintext = openVaultFile(vault.citizen_id, vault.id, Buffer.from(await blob.arrayBuffer()), key);
  } catch (thrown) {
    throw new SyncError('decrypt', thrown);
  }
  assertBytesAre(plaintext, vault.mime_type);
  return plaintext;
}

/** The phone or operator said what the file is; the bytes decide (docs/SECURITY.md §4). */
export function assertBytesAre(bytes: Uint8Array, mimeType: string): void {
  if (sniffMimeType(new Uint8Array(bytes.subarray(0, 32))) !== mimeType) {
    throw new SyncError('mime_mismatch');
  }
}

export async function loadVaultRow(db: Db, vaultId: string): Promise<VaultRow | null> {
  const { data, error } = await db
    .from('citizen_vault_documents')
    .select(VAULT_COLUMNS)
    .eq('id', vaultId)
    .maybeSingle();
  if (error) throw error;
  return (data as VaultRow | null) ?? null;
}

// ---------------------------------------------------------------------------
// Copies
// ---------------------------------------------------------------------------

/** This organization's copy of a vault document, including one an operator deleted. */
async function copyIn(db: Db, organizationId: string, vaultId: string): Promise<CopyRow | null> {
  const { data, error } = await db
    .from('documents')
    .select(COPY_COLUMNS)
    .eq('organization_id', organizationId)
    .eq('vault_document_id', vaultId)
    .maybeSingle();
  if (error) throw new SyncError('link', error);
  return (data as CopyRow | null) ?? null;
}

/**
 * The app-organization copy of a vault document, made from the vault (or from `plaintext`, when
 * a centre's upload already has the bytes) if it does not exist yet.
 */
async function ensureAppCopy(
  db: Db,
  account: AppAccount,
  vault: VaultRow,
  plaintext?: Buffer,
): Promise<CopyRow> {
  const existing = await copyIn(db, CITIZEN_APP_ORGANIZATION_ID, vault.id);
  if (existing) return existing;

  const bytes = plaintext ?? (await openVault(db, vault));
  assertBytesAre(bytes, vault.mime_type);

  const documentId = randomUUID();
  const filename = mirrorFilename(vault.title, vault.mime_type);
  const storagePath = documentStoragePath({
    organizationId: CITIZEN_APP_ORGANIZATION_ID,
    customerId: account.appCustomerId,
    documentId,
    filename,
  });
  const documentType = mirrorDocumentType(vault.document_type);
  // A photo or signature is the value itself: kept, never read (§12.4).
  const storeOnly = isStoreOnlyDocumentType(documentType);

  const { error: uploadError } = await db.storage
    .from(DOCUMENT_BUCKET)
    .upload(storagePath, bytes, { contentType: vault.mime_type, upsert: false });
  if (uploadError) throw new SyncError('upload', uploadError);

  // The folder the citizen filed it in on the phone (0043), so the operator finds it there too.
  const folder = mirrorFolderFrom(vault.category);
  const row: CopyRow & Record<string, unknown> = {
    id: documentId,
    organization_id: CITIZEN_APP_ORGANIZATION_ID,
    customer_id: account.appCustomerId,
    original_filename: filename,
    storage_bucket: DOCUMENT_BUCKET,
    storage_path: storagePath,
    mime_type: vault.mime_type,
    size_bytes: bytes.length,
    document_type: documentType,
    status: storeOnly ? 'stored' : 'processing',
    // "From BharatDoc app" is for what the citizen synced; a centre's upload carries no tag.
    label: vault.added_by_organization_id ? null : FROM_APP_LABEL,
    vault_document_id: vault.id,
    app_sync_state: 'synced',
    app_sync_at: new Date().toISOString(),
    ...(folder === null ? {} : { folder }),
  };
  const { error: insertError } = await db.from('documents').insert(row);
  if (insertError) {
    await db.storage.from(DOCUMENT_BUCKET).remove([storagePath]);
    if (insertError.code === '23505') {
      // A racing call made the copy first: that one is the copy.
      const winner = await copyIn(db, CITIZEN_APP_ORGANIZATION_ID, vault.id);
      if (winner) return winner;
    }
    throw new SyncError('insert', insertError);
  }

  // The pre-0054 pointer, kept while code that reads it may still be deployed.
  await db
    .from('citizen_vault_documents')
    .update({ mirror_document_id: documentId })
    .eq('id', vault.id)
    .is('mirror_document_id', null);

  if (!storeOnly) await queueExtraction(db, documentId);
  logger.info('document_sync.app_copy_made', {
    citizenId: account.citizenId,
    vaultDocumentId: vault.id,
    documentId,
    storeOnly,
  });
  return row;
}

/**
 * One centre's copy of a vault document, from the app copy's bytes, then the centre's usual
 * reading pipeline. False when the centre already has it — or had it and an operator deleted it,
 * which is final for that centre.
 */
async function copyToCentre(
  db: Db,
  vaultId: string,
  source: CopyRow,
  target: CentreLink,
): Promise<boolean> {
  if (!COPYABLE_STATUSES.has(source.status)) return false;
  if (await copyIn(db, target.organizationId, vaultId)) return false;

  const documentId = randomUUID();
  const storagePath = documentStoragePath({
    organizationId: target.organizationId,
    customerId: target.customerId,
    documentId,
    filename: source.original_filename,
  });
  const storeOnly = isStoreOnlyDocumentType(source.document_type);

  const { error: copyError } = await db.storage
    .from(source.storage_bucket)
    .copy(source.storage_path, storagePath);
  if (copyError) throw new SyncError('copy', copyError);

  const folder = source.folder ?? null;
  const { error: insertError } = await db.from('documents').insert({
    id: documentId,
    organization_id: target.organizationId,
    customer_id: target.customerId,
    original_filename: source.original_filename,
    storage_bucket: source.storage_bucket,
    storage_path: storagePath,
    mime_type: source.mime_type,
    size_bytes: source.size_bytes,
    document_type: source.document_type,
    status: storeOnly ? 'stored' : 'processing',
    label: source.label,
    vault_document_id: vaultId,
    // The pre-0054 pointer (0053), kept while code that reads it may still be deployed.
    app_source_document_id: source.id,
    app_sync_state: 'synced',
    app_sync_at: new Date().toISOString(),
    ...(folder === null ? {} : { folder }),
  });
  if (insertError) {
    await db.storage.from(source.storage_bucket).remove([storagePath]);
    if (insertError.code === '23505') return false; // a racing pass made it first
    throw new SyncError('insert', insertError);
  }

  if (!storeOnly) await queueExtraction(db, documentId, 'auto', target.organizationId);
  logger.info('document_sync.centre_copy_made', {
    vaultDocumentId: vaultId,
    documentId,
    organizationId: target.organizationId,
  });
  return true;
}

// ---------------------------------------------------------------------------
// Sharing
// ---------------------------------------------------------------------------

export type ShareOutcome = { state: 'shared' | 'failed'; error: SyncStep | null };

async function recordShare(db: Db, vault: VaultRow, outcome: ShareOutcome): Promise<void> {
  const attempts = (vault.share_attempts ?? 0) + (outcome.state === 'failed' ? 1 : 0);
  const { error } = await db
    .from('citizen_vault_documents')
    .update({
      share_state: outcome.state,
      share_error: outcome.error,
      share_attempts: Math.min(attempts, 1000),
    })
    .eq('id', vault.id);
  if (error && !isSchemaBehind(error)) {
    logger.warn('document_sync.share_record_failed', { vaultDocumentId: vault.id });
  }
}

/**
 * Makes every copy of one ready vault document that is missing — the app copy, then one per
 * sharing centre — and records the outcome on the vault row. Never throws.
 */
export async function shareVaultDocument(
  db: Db,
  account: AppAccount,
  vault: VaultRow,
  options: { plaintext?: Buffer } = {},
): Promise<ShareOutcome> {
  if (vault.status !== 'ready' || vault.deleted_at) return { state: 'failed', error: null };
  let outcome: ShareOutcome;
  try {
    const appCopy = await ensureAppCopy(db, account, vault, options.plaintext);
    let copyFailed: unknown = null;
    for (const centre of await sharingCentres(db, account)) {
      try {
        await copyToCentre(db, vault.id, appCopy, centre);
      } catch (thrown) {
        // One centre's failure must not cost the others their copy.
        logger.warn('document_sync.centre_copy_failed', {
          vaultDocumentId: vault.id,
          organizationId: centre.organizationId,
          ...syncFailure(thrown),
        });
        copyFailed = thrown;
      }
    }
    if (copyFailed) throw copyFailed;
    outcome = { state: 'shared', error: null };
  } catch (thrown) {
    logger.warn('document_sync.share_failed', {
      citizenId: account.citizenId,
      vaultDocumentId: vault.id,
      ...syncFailure(thrown),
    });
    outcome = { state: 'failed', error: stepOf(thrown) };
  }
  await recordShare(db, vault, outcome);
  return outcome;
}

/** Whether a failed document is worth another attempt. */
export function shouldRetryShare(vault: Pick<VaultRow, 'share_error' | 'share_attempts'>): boolean {
  if ((vault.share_attempts ?? 0) >= MAX_SHARE_ATTEMPTS) return false;
  return !PERMANENT_STEPS.has((vault.share_error ?? 'unknown') as SyncStep);
}

/**
 * Ready documents not fully shared yet — new, failed, or synced before this server could read
 * them — oldest first, within `budget`. Returns how many it tried.
 */
export async function shareBacklog(db: Db, account: AppAccount, budget: number): Promise<number> {
  if (budget <= 0) return 0;
  const { data, error } = await db
    .from('citizen_vault_documents')
    .select(VAULT_COLUMNS)
    .eq('citizen_id', account.citizenId)
    .eq('status', 'ready')
    .is('deleted_at', null)
    .neq('share_state', 'shared')
    .order('created_at', { ascending: true })
    .limit(50);
  if (error) {
    if (isSchemaBehind(error)) return 0;
    throw error;
  }
  const due = ((data ?? []) as VaultRow[]).filter(shouldRetryShare).slice(0, budget);
  for (const vault of due) await shareVaultDocument(db, account, vault);
  return due.length;
}

/**
 * Copies of shared documents a sharing centre is still missing — a centre joined after the
 * documents synced, or a lock was lifted — within `budget`. Returns how many it made.
 */
export async function copyMissingToCentres(
  db: Db,
  account: AppAccount,
  budget: number,
  only?: CentreLink,
): Promise<number> {
  if (budget <= 0) return 0;
  const centres = only ? [only] : await sharingCentres(db, account);
  if (centres.length === 0) return 0;

  const { data, error } = await db
    .from('documents')
    .select(`${COPY_COLUMNS}, vault_document_id`)
    .eq('organization_id', CITIZEN_APP_ORGANIZATION_ID)
    .eq('customer_id', account.appCustomerId)
    .is('deleted_at', null)
    .order('created_at', { ascending: true })
    .limit(100);
  if (error) {
    if (isSchemaBehind(error)) return 0;
    throw error;
  }
  const sources = ((data ?? []) as (CopyRow & { vault_document_id: string | null })[]).filter(
    (row) => row.vault_document_id !== null && COPYABLE_STATUSES.has(row.status),
  );
  if (sources.length === 0) return 0;

  let made = 0;
  for (const centre of centres) {
    const { data: held, error: heldError } = await db
      .from('documents')
      .select('vault_document_id')
      .eq('organization_id', centre.organizationId)
      .in(
        'vault_document_id',
        sources.map((row) => row.vault_document_id),
      );
    if (heldError) throw heldError;
    const have = new Set(
      ((held ?? []) as { vault_document_id: string }[]).map((row) => row.vault_document_id),
    );
    for (const source of sources) {
      if (made >= budget) return made;
      const vaultId = source.vault_document_id as string;
      if (have.has(vaultId)) continue;
      try {
        if (await copyToCentre(db, vaultId, source, centre)) made += 1;
      } catch (thrown) {
        logger.warn('document_sync.centre_copy_failed', {
          vaultDocumentId: vaultId,
          organizationId: centre.organizationId,
          ...syncFailure(thrown),
        });
      }
    }
  }
  return made;
}

// ---------------------------------------------------------------------------
// Following the citizen
// ---------------------------------------------------------------------------

type Spoke = { id: string; organization_id: string; storage_bucket: string; storage_path: string };

async function spokesOf(db: Db, vaultId: string): Promise<Spoke[]> {
  const { data, error } = await db
    .from('documents')
    .select('id, organization_id, storage_bucket, storage_path')
    .eq('vault_document_id', vaultId);
  if (error) {
    if (isSchemaBehind(error)) return [];
    throw error;
  }
  return (data ?? []) as Spoke[];
}

/** A centre's own file the vault row was made from: it belongs to the centre, not the copy set. */
function isCentreOriginal(vault: Pick<VaultRow, 'origin_document_id'>, spoke: Spoke): boolean {
  return (
    spoke.id === vault.origin_document_id && spoke.organization_id !== CITIZEN_APP_ORGANIZATION_ID
  );
}

export type VaultPatch = { title?: string; documentType?: string; category?: string };

/**
 * The citizen renamed, retyped or moved a document: every copy follows. A centre's own original
 * keeps the centre's name for it. Throws, so the phone's update fails and is sent again.
 */
export async function followVaultUpdate(
  db: Db,
  vault: Pick<VaultRow, 'id' | 'mime_type' | 'origin_document_id'>,
  patch: VaultPatch,
): Promise<void> {
  const update: Record<string, unknown> = {};
  if (patch.title !== undefined) update.original_filename = mirrorFilename(patch.title, vault.mime_type);
  if (patch.documentType !== undefined) update.document_type = mirrorDocumentType(patch.documentType);
  if (patch.category !== undefined) update.folder = mirrorFolderFrom(patch.category);
  if (Object.keys(update).length === 0) return;

  for (const spoke of await spokesOf(db, vault.id)) {
    if (isCentreOriginal(vault, spoke)) continue;
    const { error } = await db.from('documents').update(update).eq('id', spoke.id);
    if (error) throw new SyncError('link', error);
  }
}

/**
 * Removes every copy of a vault document, bytes first. A centre's own original stays with the
 * centre (§18), marked `removed` so the operator sees the customer took it out of their app.
 * `keep` is a file the caller is deleting itself. Throws, so the caller can be retried.
 */
export async function removeCopies(
  db: Db,
  vault: Pick<VaultRow, 'id' | 'origin_document_id' | 'origin_derivative_id'>,
  options: { keep?: string } = {},
): Promise<void> {
  const now = new Date().toISOString();
  for (const spoke of await spokesOf(db, vault.id)) {
    if (spoke.id === options.keep) continue;
    if (isCentreOriginal(vault, spoke)) {
      const { error } = await db
        .from('documents')
        .update({ app_sync_state: 'removed', app_sync_error: null, app_sync_at: now })
        .eq('id', spoke.id);
      if (error) throw new SyncError('link', error);
      continue;
    }
    const { error: removeError } = await db.storage
      .from(spoke.storage_bucket)
      .remove([spoke.storage_path]);
    if (removeError) logger.warn('document_sync.copy_bytes_remove_failed', { documentId: spoke.id });
    const { error } = await db.from('documents').delete().eq('id', spoke.id);
    if (error) throw new SyncError('link', error);
  }

  if (vault.origin_derivative_id && vault.origin_derivative_id !== options.keep) {
    const { error } = await db
      .from('document_derivatives')
      .update({ app_sync_state: 'removed', app_sync_error: null, app_sync_at: now })
      .eq('id', vault.origin_derivative_id);
    if (error && !isSchemaBehind(error)) throw new SyncError('link', error);
  }
}
