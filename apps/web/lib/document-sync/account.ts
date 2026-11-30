import 'server-only';

import { CITIZEN_APP_ORGANIZATION_ID } from '@assistigo/core';
import type { AssistigoSupabaseClient } from '../supabase/server';
import { isSchemaBehind } from './errors';

/**
 * Which BharatDoc app account, if any, a customer record shares documents with (migrations 0041,
 * 0046, 0053; docs/VAULT_BRIDGE_DESIGN.md §19).
 *
 * Exactly two kinds of record do:
 *
 *   * the account's own row in the BharatDoc app organization (0041), and
 *   * a centre's own customer joined to the account (0053) — while the citizen has not locked
 *     that centre (0046) and the row's mobile is still the citizen's sign-in number (someone
 *     edited it away, so it may not be this person any more).
 *
 * Everything else — an ordinary customer, a row on the same number that nobody joined (a family
 * shares a phone, so the server never guesses) — shares nothing. Service role; ids only.
 */

type Db = AssistigoSupabaseClient;

export type AppAccount = {
  citizenId: string;
  /** The account's row in the app organization. */
  appCustomerId: string;
  /** The citizen's "cloud backup" switch. Off: nothing new goes into their vault. */
  cloudEnabled: boolean;
};

export type CentreLink = { organizationId: string; customerId: string };

async function accountRow(
  db: Db,
  column: 'id' | 'customer_id',
  value: string,
): Promise<AppAccount | null> {
  const { data, error } = await db
    .from('citizen_accounts')
    .select('id, customer_id, cloud_enabled')
    .eq(column, value)
    .maybeSingle();
  if (error) throw error;
  const row = data as { id: string; customer_id: string | null; cloud_enabled: boolean } | null;
  if (!row?.customer_id) return null;
  return { citizenId: row.id, appCustomerId: row.customer_id, cloudEnabled: row.cloud_enabled };
}

export function accountForCitizen(db: Db, citizenId: string): Promise<AppAccount | null> {
  return accountRow(db, 'id', citizenId);
}

async function mobileOf(db: Db, customerId: string): Promise<string | null> {
  const { data, error } = await db
    .from('customers')
    .select('mobile_normalized, deleted_at')
    .eq('id', customerId)
    .maybeSingle();
  if (error) throw error;
  const row = data as { mobile_normalized: string | null; deleted_at: string | null } | null;
  return row && !row.deleted_at ? row.mobile_normalized : null;
}

async function isLocked(db: Db, customerId: string): Promise<boolean> {
  const { data, error } = await db
    .from('customer_citizen_locks')
    .select('customer_id')
    .eq('customer_id', customerId)
    .maybeSingle();
  if (error && !isSchemaBehind(error)) throw error;
  return Boolean(data);
}

/** A joined centre row still shares: not locked, not deleted, still on the citizen's number. */
async function centreRowShares(db: Db, customerId: string, appMobile: string): Promise<boolean> {
  if ((await mobileOf(db, customerId)) !== appMobile) return false;
  return !(await isLocked(db, customerId));
}

/** The app account behind this customer record, or null when the record shares nothing. */
export async function appAccountForCustomer(
  db: Db,
  organizationId: string,
  customerId: string,
): Promise<AppAccount | null> {
  if (organizationId === CITIZEN_APP_ORGANIZATION_ID) {
    return accountRow(db, 'customer_id', customerId);
  }

  const { data, error } = await db
    .from('citizen_centre_customers')
    .select('citizen_id')
    .eq('organization_id', organizationId)
    .eq('customer_id', customerId)
    .maybeSingle();
  if (error) {
    if (isSchemaBehind(error)) return null;
    throw error;
  }
  const citizenId = (data as { citizen_id: string } | null)?.citizen_id;
  if (!citizenId) return null;

  const account = await accountForCitizen(db, citizenId);
  if (!account) return null;
  const appMobile = await mobileOf(db, account.appCustomerId);
  if (!appMobile || !(await centreRowShares(db, customerId, appMobile))) return null;
  return account;
}

/** Every centre row joined to this account that shares documents right now. */
export async function sharingCentres(db: Db, account: AppAccount): Promise<CentreLink[]> {
  const { data, error } = await db
    .from('citizen_centre_customers')
    .select('organization_id, customer_id')
    .eq('citizen_id', account.citizenId);
  if (error) {
    if (isSchemaBehind(error)) return [];
    throw error;
  }
  const links = (data ?? []) as { organization_id: string; customer_id: string }[];
  if (links.length === 0) return [];

  const appMobile = await mobileOf(db, account.appCustomerId);
  if (!appMobile) return [];

  const sharing: CentreLink[] = [];
  for (const link of links) {
    if (await centreRowShares(db, link.customer_id, appMobile)) {
      sharing.push({ organizationId: link.organization_id, customerId: link.customer_id });
    }
  }
  return sharing;
}
