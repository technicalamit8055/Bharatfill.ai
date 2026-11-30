import 'server-only';

import { createHash, randomUUID } from 'node:crypto';
import {
  CITIZEN_APP_ORGANIZATION_ID,
  MAX_VAULT_FILE_BYTES,
  VAULT_FILE_MIME_TYPES,
  documentFolder,
  storedVaultCategory,
} from '@assistigo/core';
import { logger } from '../api/logger';
import { sealVaultFile } from '../citizen/vault-file';
import type { AssistigoSupabaseClient } from '../supabase/server';
import { appAccountForCustomer, type AppAccount } from './account';
import { PERMANENT_STEPS, SyncError, isSchemaBehind, stepOf, syncFailure, type SyncStep } from './errors';
import {
  VAULT_BUCKET,
  VAULT_COLUMNS,
  assertBytesAre,
  followVaultUpdate,
  loadDocumentKey,
  loadVaultRow,
  removeCopies,
  shareVaultDocument,
  type VaultRow,
} from './hub';
import { centreDocumentTitle, vaultTypeForCentreFile } from './names';

/**
 * A centre's file reaching the citizen's BharatDoc app (migrations 0047, 0054;
 * docs/VAULT_BRIDGE_DESIGN.md §19).
 *
 * Every way an operator puts a file on a customer record — the profile's upload panel, the main
 * upload page, Document Drop, a Document Tools file saved to the customer — ends in
 * `shareCentreFile`. When the record shares with an app account (`appAccountForCustomer`: the
 * app row itself, or a centre profile the citizen approved and has not locked) the server seals
 * the bytes with the citizen's document key into their vault, names the centre, links the file,
 * and then makes the account's other copies (app copy, other sharing centres) through the hub.
 *
 * The file's `app_sync_state` says what happened — `synced`, `failed` (with the step), or
 * `removed` once the citizen deletes it in the app — so the operator sees it and can retry.
 * Nothing here ever fails the upload itself: the customer record has the file either way.
 *
 * A citizen with cloud backup off gets nothing new in their vault; the file's state stays null,
 * the same as for a customer with no app, so the centre is not told the citizen's setting.
 */

type Db = AssistigoSupabaseClient;

export type CentreFileRef = { kind: 'document' | 'derivative'; id: string };

/** What the operator is told. `not_shared`: this customer record has no app to share with. */
export type CentreShareResult = 'synced' | 'failed' | 'removed' | 'not_shared';

type CentreFileRow = {
  kind: 'document' | 'derivative';
  id: string;
  organization_id: string;
  customer_id: string | null;
  storage_bucket: string;
  storage_path: string;
  mime_type: string;
  filename: string;
  document_type: string | null;
  folder: string | null;
  deleted_at: string | null;
  vault_document_id: string | null;
  app_sync_state: string | null;
  app_sync_error: string | null;
  app_sync_at: string | null;
  actor: string | null;
};

const TABLE = { document: 'documents', derivative: 'document_derivatives' } as const;

async function loadCentreFile(
  db: Db,
  file: CentreFileRef,
  organizationId: string,
): Promise<CentreFileRow | null> {
  if (file.kind === 'document') {
    const { data, error } = await db
      .from('documents')
      .select(
        'id, organization_id, customer_id, storage_bucket, storage_path, mime_type, original_filename, document_type, folder, deleted_at, vault_document_id, app_sync_state, app_sync_error, app_sync_at, uploaded_by, status',
      )
      .eq('id', file.id)
      .eq('organization_id', organizationId)
      .maybeSingle();
    if (error) {
      if (isSchemaBehind(error)) return null;
      throw error;
    }
    const row = data as
      | (Omit<CentreFileRow, 'kind' | 'filename' | 'actor'> & {
          original_filename: string;
          uploaded_by: string | null;
          status: string;
        })
      | null;
    // A file that was refused (bytes removed) or deleted is never shared. Everything else is
    // sniffed again before it is sealed, so a reserved upload that never arrived just fails.
    if (!row || row.status === 'failed' || row.status === 'deleted') return null;
    return { ...row, kind: 'document', filename: row.original_filename, actor: row.uploaded_by };
  }

  const { data, error } = await db
    .from('document_derivatives')
    .select(
      'id, organization_id, customer_id, storage_bucket, storage_path, mime_type, filename, source_document_id, vault_document_id, app_sync_state, app_sync_error, app_sync_at, created_by',
    )
    .eq('id', file.id)
    .eq('organization_id', organizationId)
    .maybeSingle();
  if (error) {
    if (isSchemaBehind(error)) return null;
    throw error;
  }
  const row = data as
    | (Omit<CentreFileRow, 'kind' | 'document_type' | 'folder' | 'deleted_at' | 'actor'> & {
        source_document_id: string | null;
        created_by: string | null;
      })
    | null;
  if (!row) return null;

  // A prepared file is the kind of document it was made from; without a source it is "Other".
  let documentType: string | null = null;
  if (row.source_document_id) {
    const { data: source } = await db
      .from('documents')
      .select('document_type')
      .eq('id', row.source_document_id)
      .maybeSingle();
    documentType = (source as { document_type: string } | null)?.document_type ?? null;
  }
  return {
    ...row,
    kind: 'derivative',
    document_type: documentType,
    folder: null,
    deleted_at: null,
    actor: row.created_by,
  };
}

async function recordFileState(
  db: Db,
  row: Pick<CentreFileRow, 'kind' | 'id'>,
  state: 'pending' | 'synced' | 'failed',
  error: SyncStep | null,
  vaultId?: string,
): Promise<void> {
  const { error: updateError } = await db
    .from(TABLE[row.kind])
    .update({
      app_sync_state: state,
      app_sync_error: error,
      app_sync_at: new Date().toISOString(),
      ...(vaultId ? { vault_document_id: vaultId } : {}),
    })
    .eq('id', row.id);
  if (updateError) {
    if (isSchemaBehind(updateError)) return;
    // Losing the link would make the next retry seal a second copy; the origin index stops it.
    throw new SyncError('link', updateError);
  }
}

async function centreName(db: Db, organizationId: string): Promise<string> {
  const { data } = await db
    .from('organizations')
    .select('name')
    .eq('id', organizationId)
    .maybeSingle();
  const name = (data as { name: string } | null)?.name?.trim().slice(0, 160);
  return name || 'Centre';
}

/** Seals the bytes into the citizen's vault as a ready row the phone will pull (format v1). */
async function sealIntoVault(
  db: Db,
  account: AppAccount,
  row: CentreFileRow,
  bytes: Buffer,
  centre: { organizationId: string; name: string; operatorId: string | null },
): Promise<VaultRow> {
  const key = await loadDocumentKey(db, account.citizenId);
  const vaultId = randomUUID();
  const storagePath = `citizen/${account.citizenId}/${vaultId}`;
  const sealed = sealVaultFile(account.citizenId, vaultId, bytes, key);
  const documentType = vaultTypeForCentreFile(row.document_type);
  const origin = row.kind === 'document' ? 'origin_document_id' : 'origin_derivative_id';

  const { error: uploadError } = await db.storage
    .from(VAULT_BUCKET)
    .upload(storagePath, sealed, { contentType: 'application/octet-stream', upsert: false });
  if (uploadError) throw new SyncError('upload', uploadError);

  const vault: VaultRow & Record<string, unknown> = {
    id: vaultId,
    citizen_id: account.citizenId,
    document_type: documentType,
    category: documentFolder(documentType, row.folder),
    title: centreDocumentTitle(row.filename),
    storage_path: storagePath,
    mime_type: row.mime_type,
    status: 'ready',
    share_state: 'pending',
    size_bytes: bytes.length,
    page_count: 1,
    sha256: createHash('sha256').update(sealed).digest('hex'),
    added_by_organization_id: centre.organizationId,
    added_by_centre_name: centre.name,
    [origin]: row.id,
    // A file on the app row (0047) is itself the app copy; the pre-0054 pointer names it.
    ...(row.organization_id === CITIZEN_APP_ORGANIZATION_ID && row.kind === 'document'
      ? { mirror_document_id: row.id }
      : {}),
  };
  const { error: insertError } = await db.from('citizen_vault_documents').insert(vault);
  if (insertError) {
    await db.storage.from(VAULT_BUCKET).remove([storagePath]);
    if (insertError.code === '23505') {
      // A racing share of the same file sealed it first: link to that one.
      const { data: winner } = await db
        .from('citizen_vault_documents')
        .select(VAULT_COLUMNS)
        .eq(origin, row.id)
        .maybeSingle();
      if (winner) return winner as VaultRow;
    }
    throw new SyncError('insert', insertError);
  }

  // The citizen's own history: which centre added what kind of document. Never the title.
  const { error: eventError } = await db.from('vault_access_events').insert({
    citizen_id: account.citizenId,
    organization_id: centre.organizationId,
    centre_name: centre.name,
    operator_id: centre.operatorId,
    document_id: vaultId,
    document_type: documentType,
    action: 'added',
  });
  if (eventError) logger.warn('document_sync.added_event_failed', { vaultDocumentId: vaultId });

  logger.info('document_sync.centre_file_sealed', {
    citizenId: account.citizenId,
    vaultDocumentId: vaultId,
    kind: row.kind,
    fileId: row.id,
  });
  return vault;
}

async function readBytes(db: Db, row: CentreFileRow): Promise<Buffer> {
  const { data, error } = await db.storage.from(row.storage_bucket).download(row.storage_path);
  if (error || !data) throw new SyncError('download', error);
  return Buffer.from(await data.arrayBuffer());
}

export type ShareCentreFileInput = {
  file: CentreFileRef;
  /** The organization the file is in: the centre's, or the app's for an upload on the app row. */
  organizationId: string;
  /**
   * The centre to credit in the app ("Added by …"). Defaults to the file's organization; an
   * upload on the app row (0047) names the operator's centre here.
   */
  centre?: { organizationId: string; name: string };
  operatorId?: string | null;
  /** The verified bytes, when the caller has them, to save a download. */
  bytes?: Uint8Array;
  /**
   * Runs the account's other copies (app copy, other centres — each read by the usual pipeline)
   * after the response (Next's `after`). Absent, they are awaited.
   */
  schedule?: (task: () => Promise<void>) => void;
};

/**
 * Shares one centre file with the customer's app, when the customer record has one. The citizen's
 * vault copy is made before this returns, so the answer is the real outcome. Never throws.
 */
export async function shareCentreFile(
  db: Db,
  input: ShareCentreFileInput,
): Promise<CentreShareResult> {
  let row: CentreFileRow | null;
  let account: AppAccount | null;
  try {
    row = await loadCentreFile(db, input.file, input.organizationId);
    if (!row || row.deleted_at || !row.customer_id) return 'not_shared';
    if (row.vault_document_id) return row.app_sync_state === 'removed' ? 'removed' : 'synced';
    account = await appAccountForCustomer(db, row.organization_id, row.customer_id);
    if (!account || !account.cloudEnabled) return 'not_shared';
  } catch (thrown) {
    logger.warn('document_sync.centre_lookup_failed', {
      kind: input.file.kind,
      fileId: input.file.id,
      ...syncFailure(thrown),
    });
    return 'failed';
  }

  let vault: VaultRow;
  let bytes: Buffer;
  try {
    await recordFileState(db, row, 'pending', null);
    if (!(VAULT_FILE_MIME_TYPES as readonly string[]).includes(row.mime_type)) {
      throw new SyncError('unsupported_type');
    }
    bytes = input.bytes ? Buffer.from(input.bytes) : await readBytes(db, row);
    if (bytes.length > MAX_VAULT_FILE_BYTES) throw new SyncError('too_large');
    assertBytesAre(bytes, row.mime_type);
    const credited = input.centre ?? {
      organizationId: row.organization_id,
      name: await centreName(db, row.organization_id),
    };
    vault = await sealIntoVault(db, account, row, bytes, {
      organizationId: credited.organizationId,
      name: credited.name.trim().slice(0, 160) || 'Centre',
      operatorId: input.operatorId ?? row.actor,
    });
    await recordFileState(db, row, 'synced', null, vault.id);
  } catch (thrown) {
    const step = stepOf(thrown);
    logger.warn('document_sync.centre_share_failed', {
      kind: row.kind,
      fileId: row.id,
      organizationId: row.organization_id,
      ...syncFailure(thrown),
    });
    try {
      await recordFileState(db, row, 'failed', step);
    } catch {
      // Already logged above; the state stays `pending` and the retry pass picks it up.
    }
    return 'failed';
  }

  // The citizen has it. The account's other copies follow; their failures are the vault row's
  // (`share_state`), retried on the next phone sync or profile view.
  const fanOut = async () => void (await shareVaultDocument(db, account, vault, { plaintext: bytes }));
  if (input.schedule) input.schedule(fanOut);
  else await fanOut();
  return 'synced';
}

/** A share that has been `pending` this long was interrupted, not still running. */
const STALE_PENDING_MS = 2 * 60 * 1000;

/**
 * Retries this centre's files for this customer that did not reach the app — failed for a reason
 * another attempt can fix, or interrupted — within `budget`. Never throws. Returns how many it
 * retried. Not for the app row: who to credit there is the operator's centre, which only a
 * request knows (the retry route passes it).
 */
export async function retryCentreFiles(
  db: Db,
  organizationId: string,
  customerId: string,
  budget = 3,
): Promise<number> {
  if (organizationId === CITIZEN_APP_ORGANIZATION_ID) return 0;
  try {
    const due: CentreFileRef[] = [];
    const stale = Date.now() - STALE_PENDING_MS;
    for (const kind of ['document', 'derivative'] as const) {
      let query = db
        .from(TABLE[kind])
        .select('id, app_sync_state, app_sync_error, app_sync_at')
        .eq('organization_id', organizationId)
        .eq('customer_id', customerId)
        .in('app_sync_state', ['pending', 'failed'])
        .is('vault_document_id', null)
        .limit(20);
      if (kind === 'document') query = query.is('deleted_at', null);
      const { data, error } = await query;
      if (error) {
        if (isSchemaBehind(error)) return 0;
        throw error;
      }
      for (const row of (data ?? []) as {
        id: string;
        app_sync_state: string;
        app_sync_error: string | null;
        app_sync_at: string | null;
      }[]) {
        if (row.app_sync_state === 'failed' && PERMANENT_STEPS.has(row.app_sync_error as SyncStep)) {
          continue;
        }
        if (row.app_sync_state === 'pending' && Date.parse(row.app_sync_at ?? '') > stale) continue;
        due.push({ kind, id: row.id });
      }
    }
    const batch = due.slice(0, budget);
    if (batch.length === 0) return 0;
    const centre = { organizationId, name: await centreName(db, organizationId) };
    for (const file of batch) {
      await shareCentreFile(db, { file, organizationId, centre });
    }
    return batch.length;
  } catch (thrown) {
    logger.warn('document_sync.centre_retry_failed', { organizationId, ...syncFailure(thrown) });
    return 0;
  }
}

/**
 * An operator is deleting a centre file. When the centre added it to the citizen's app, it is
 * taken back from there too — the vault row, its bytes, and every other copy — and the phone
 * drops its pulled copy on the next sync. A copy of the citizen's own document is the centre's
 * to delete, never the citizen's: their vault is left alone. Never throws.
 */
export async function withdrawCentreFile(
  db: Db,
  input: { file: CentreFileRef; organizationId: string; operatorId: string | null },
): Promise<'withdrawn' | 'kept'> {
  try {
    const { data, error } = await db
      .from(TABLE[input.file.kind])
      .select('id, vault_document_id')
      .eq('id', input.file.id)
      .eq('organization_id', input.organizationId)
      .maybeSingle();
    if (error) {
      if (isSchemaBehind(error)) return 'kept';
      throw error;
    }
    const vaultId = (data as { vault_document_id: string | null } | null)?.vault_document_id;
    if (!vaultId) return 'kept';

    const vault = await loadVaultRow(db, vaultId);
    const isOriginal =
      input.file.kind === 'document'
        ? vault?.origin_document_id === input.file.id
        : vault?.origin_derivative_id === input.file.id;
    if (
      !vault ||
      vault.deleted_at ||
      !isOriginal ||
      vault.added_by_organization_id !== input.organizationId
    ) {
      return 'kept';
    }

    await removeCopies(db, vault, { keep: input.file.id });
    const now = new Date().toISOString();
    const { error: hideError } = await db
      .from('citizen_vault_documents')
      .update({ deleted_at: now, withdrawn_at: now })
      .eq('id', vault.id);
    if (hideError) throw new SyncError('link', hideError);

    const { error: removeError } = await db.storage.from(VAULT_BUCKET).remove([vault.storage_path]);
    if (removeError) logger.warn('document_sync.vault_bytes_remove_failed', { vaultDocumentId: vault.id });

    const { error: eventError } = await db.from('vault_access_events').insert({
      citizen_id: vault.citizen_id,
      organization_id: input.organizationId,
      centre_name: await centreName(db, input.organizationId),
      operator_id: input.operatorId,
      document_id: vault.id,
      document_type: vault.document_type,
      action: 'withdrawn',
    });
    if (eventError) logger.warn('document_sync.withdrawn_event_failed', { vaultDocumentId: vault.id });

    logger.info('document_sync.centre_file_withdrawn', {
      vaultDocumentId: vault.id,
      organizationId: input.organizationId,
    });
    return 'withdrawn';
  } catch (thrown) {
    logger.warn('document_sync.withdraw_failed', {
      kind: input.file.kind,
      fileId: input.file.id,
      ...syncFailure(thrown),
    });
    return 'kept';
  }
}

/**
 * The centre's reader classified a file the centre added untyped: the citizen's copy takes the
 * type, unless the citizen has filed it themselves since. The phone picks the change up on its
 * next sync. Never throws.
 */
export async function followCentreRetype(db: Db, documentId: string): Promise<void> {
  try {
    const { data, error } = await db
      .from('documents')
      .select('id, document_type, vault_document_id')
      .eq('id', documentId)
      .maybeSingle();
    if (error) {
      if (isSchemaBehind(error)) return;
      throw error;
    }
    const row = data as { document_type: string; vault_document_id: string | null } | null;
    if (!row?.vault_document_id) return;
    const documentType = vaultTypeForCentreFile(row.document_type);
    if (documentType === 'generic') return;

    const vault = await loadVaultRow(db, row.vault_document_id);
    if (!vault || vault.deleted_at || vault.origin_document_id !== documentId) return;
    if (vault.document_type !== 'generic' || vault.category !== 'other') return;

    const category = storedVaultCategory(documentType);
    const { error: updateError } = await db
      .from('citizen_vault_documents')
      .update({ document_type: documentType, category })
      .eq('id', vault.id)
      .eq('document_type', 'generic');
    if (updateError) throw updateError;
    await followVaultUpdate(db, vault, { documentType, category });
  } catch (thrown) {
    logger.warn('document_sync.retype_follow_failed', { documentId, ...syncFailure(thrown) });
  }
}
