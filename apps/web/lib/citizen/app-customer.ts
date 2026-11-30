import 'server-only';

import { CITIZEN_APP_ORGANIZATION_ID } from '@assistigo/core';
import { logger } from '../api/logger';
import { removeCopies } from '../document-sync';
import type { AssistigoSupabaseClient } from '../supabase/server';

/**
 * A BharatDoc app account as an ordinary customer (migration 0041; docs/VAULT_BRIDGE_DESIGN.md §13).
 *
 *   ensureAppCustomer    the citizen's `customers` row in the BharatDoc app organization — name
 *                        and verified mobile — made at sign-up (or on the next sync for an
 *                        account made before 0041).
 *   syncAppCustomerName  the app's name, until a centre has verified the profile.
 *   deleteAppCustomer    account deletion: every copy of the citizen's documents, then the row.
 *
 * The documents themselves — the app copy, centre copies, centre uploads into the vault — are
 * lib/document-sync (0054). This module runs on the service role after a citizen route has
 * proved who is calling; every query is pinned to the citizen's own ids. Ids only in logs.
 */

type Db = AssistigoSupabaseClient;

/** `customers.full_name` needs two characters; the vault allows one. */
export function customerNameFrom(displayName: string): string {
  const trimmed = displayName.trim();
  return trimmed.length >= 2 ? trimmed : 'Customer';
}

/** "919900012345" (how Supabase Auth stores it) → "9900012345"; anything else → null. */
export function mobileFromAuthPhone(phone: string | null | undefined): string | null {
  const digits = (phone ?? '').replace(/\D/g, '');
  const match = /^(?:91)?([6-9]\d{9})$/.exec(digits);
  return match?.[1] ?? null;
}

/**
 * The citizen's customer id, creating the row if this account has none yet. Safe to call on
 * every sync: it returns the existing id after the first time.
 */
export async function ensureAppCustomer(
  db: Db,
  citizen: { citizenId: string; phone: string | null },
): Promise<string | null> {
  const { data: account, error } = await db
    .from('citizen_accounts')
    .select('customer_id, display_name')
    .eq('id', citizen.citizenId)
    .maybeSingle();
  if (error) throw error;
  if (!account) return null;

  const row = account as { customer_id: string | null; display_name: string };
  if (row.customer_id) return row.customer_id;

  const mobile = mobileFromAuthPhone(citizen.phone);
  if (!mobile) {
    // Every citizen signs in by +91 OTP, so this is a broken account, not a normal path.
    logger.warn('citizen.app_customer_no_mobile', { citizenId: citizen.citizenId });
    return null;
  }

  const { data: customer, error: insertError } = await db
    .from('customers')
    .insert({
      organization_id: CITIZEN_APP_ORGANIZATION_ID,
      full_name: customerNameFrom(row.display_name),
      mobile,
    })
    .select('id')
    .single();
  if (insertError) throw insertError;
  const customerId = (customer as { id: string }).id;

  // Only claims the link if nobody else did in the meantime (two sync calls racing).
  const { data: claimed, error: linkError } = await db
    .from('citizen_accounts')
    .update({ customer_id: customerId })
    .eq('id', citizen.citizenId)
    .is('customer_id', null)
    .select('customer_id');
  if (linkError) throw linkError;

  if (!claimed || (claimed as unknown[]).length === 0) {
    await db.from('customers').delete().eq('id', customerId);
    const { data: again } = await db
      .from('citizen_accounts')
      .select('customer_id')
      .eq('id', citizen.citizenId)
      .maybeSingle();
    return (again as { customer_id: string | null } | null)?.customer_id ?? null;
  }

  logger.info('citizen.app_customer_created', { citizenId: citizen.citizenId, customerId });
  return customerId;
}

/**
 * Keeps the customer's name in step with the app — until a centre has checked the profile
 * against a document, after which the reviewed name is the better one and is left alone.
 */
export async function syncAppCustomerName(
  db: Db,
  citizenId: string,
  displayName: string,
): Promise<void> {
  const { data } = await db
    .from('citizen_accounts')
    .select('customer_id')
    .eq('id', citizenId)
    .maybeSingle();
  const customerId = (data as { customer_id: string | null } | null)?.customer_id;
  if (!customerId) return;

  const { error } = await db
    .from('customers')
    .update({ full_name: customerNameFrom(displayName) })
    .eq('id', customerId)
    .eq('organization_id', CITIZEN_APP_ORGANIZATION_ID)
    .eq('verification_status', 'unverified');
  if (error) throw error;
}

/**
 * Account deletion: every copy of every vault document (app copy, centre copies; a centre's own
 * originals stay with the centre, marked removed), then any app file left unlinked, then the
 * customer row (field values, grants, links and requests cascade from it). Runs before the auth
 * user is deleted.
 */
export async function deleteAppCustomer(db: Db, citizenId: string): Promise<void> {
  const { data } = await db
    .from('citizen_accounts')
    .select('customer_id')
    .eq('id', citizenId)
    .maybeSingle();
  const customerId = (data as { customer_id: string | null } | null)?.customer_id;
  if (!customerId) return;

  const { data: vaultRows, error: vaultError } = await db
    .from('citizen_vault_documents')
    .select('id, origin_document_id, origin_derivative_id')
    .eq('citizen_id', citizenId);
  if (vaultError) throw vaultError;
  for (const vault of (vaultRows ?? []) as {
    id: string;
    origin_document_id: string | null;
    origin_derivative_id: string | null;
  }[]) {
    await removeCopies(db, vault);
  }

  const { data: documents, error } = await db
    .from('documents')
    .select('id, storage_bucket, storage_path')
    .eq('organization_id', CITIZEN_APP_ORGANIZATION_ID)
    .eq('customer_id', customerId);
  if (error) throw error;
  for (const document of (documents ?? []) as {
    id: string;
    storage_bucket: string;
    storage_path: string;
  }[]) {
    const { error: removeError } = await db.storage
      .from(document.storage_bucket)
      .remove([document.storage_path]);
    if (removeError) logger.warn('citizen.app_file_remove_failed', { documentId: document.id });
    const { error: deleteError } = await db.from('documents').delete().eq('id', document.id);
    if (deleteError) throw deleteError;
  }

  const { error: customerError } = await db
    .from('customers')
    .delete()
    .eq('id', customerId)
    .eq('organization_id', CITIZEN_APP_ORGANIZATION_ID);
  if (customerError) throw customerError;
  logger.info('citizen.app_customer_deleted', { citizenId, customerId });
}
