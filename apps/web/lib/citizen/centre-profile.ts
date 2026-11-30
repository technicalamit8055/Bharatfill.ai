import 'server-only';

import {
  CITIZEN_APP_ORGANIZATION_ID,
  conflict,
  notFound,
  type AppProfileAttachInput,
  auditSensitivityFor,
  redact,
  type AuditAction,
} from '@assistigo/core';
import { logger } from '../api/logger';
import { SHARE_BATCH_LIMIT, copyMissingToCentres } from '../document-sync';
import type { Json } from '../supabase/database.types';
import { isMissingColumnError } from '../supabase/missing-column';
import type { AssistigoSupabaseClient } from '../supabase/server';
import { customerNameFrom } from './app-customer';

/**
 * One profile per person at each centre (migration 0053; docs/VAULT_BRIDGE_DESIGN.md §18).
 *
 * A BharatDoc app account is a `customers` row in the app organization (0041), which a centre
 * reaches only through a time-boxed roaming grant — a read, with no applications, fills, portal
 * logins, document tools or edits. Here the centre gets the person as one of its OWN customers:
 *
 *   findCentreProfile    the centre's row for this app customer, if it already has one — the
 *                        dashboard sends the app row's id there.
 *   loadAttachOffer      after the citizen approved this centre: the centre's customers on the
 *                        citizen's verified number, for the operator to say which one this is
 *                        (a family shares a phone, so the server never guesses), or none.
 *   attachAppCustomer    joins the account to that row, or adds the person as a new one, then
 *                        copies the app's documents in and drops the 0044 bookmark.
 *
 * Documents then flow through lib/document-sync (0054): the citizen's copies arrive here, and
 * what the centre uploads on this row reaches the citizen's app.
 *
 * Consent: a live grant over the app row, which only the citizen gives (app tap, WhatsApp code,
 * trusted centre), is checked with the operator's own JWT before anything else is read. The
 * citizen's "Centres that saved your profile" lists the linked row like any centre row on their
 * number, so the 0046 lock applies to it unchanged.
 *
 * Ids only in logs and audit lines — never a name, number or file title.
 */

type Db = AssistigoSupabaseClient;

export type CentreProfileContext = {
  /** The operator's own client: RLS scopes every read of the centre's customers. */
  supabase: Db;
  /** Service role, for the app organization and the link table (no write policies). */
  admin: Db;
  organizationId: string;
  operatorId: string;
  audit: (entry: {
    action: AuditAction;
    entityType: string;
    entityId: string | null;
    metadata?: Record<string, unknown>;
  }) => Promise<void>;
  /** Runs the document copy after the response (Next's `after`); absent, it is awaited. */
  schedule?: (task: () => Promise<void>) => void;
};

/**
 * The audit writer for a Server Component, which has a verified page session but no request
 * context: the same line `writeAuditLog` writes, with the operator as the actor. Best effort.
 */
export function operatorAuditWriter(
  admin: Db,
  organizationId: string,
  operatorId: string,
): CentreProfileContext['audit'] {
  return async (entry) => {
    const { error } = await admin.from('audit_logs').insert({
      organization_id: organizationId,
      actor_user_id: operatorId,
      actor_type: 'user',
      action: entry.action,
      entity_type: entry.entityType,
      entity_id: entry.entityId,
      sensitivity: auditSensitivityFor(entry.action),
      metadata: (redact(entry.metadata ?? {}) ?? {}) as Json,
    });
    if (error) logger.warn('audit.write_failed', { action: entry.action });
  };
}

export type CentreProfileCandidate = { customerId: string; fullName: string; createdAt: string };

export type AttachOffer = {
  /** The name on the app account, for the "add as new" choice. */
  appName: string;
  candidates: CentreProfileCandidate[];
};

/** A family sharing one number, at most; more rows than this is not one person. */
const MAX_CANDIDATES = 20;

function isMissingRelation(error: { code?: string | null } | null | undefined): boolean {
  // Function or table not there yet: the database has not run 0053.
  return (
    error?.code === '42883' ||
    error?.code === 'PGRST202' ||
    error?.code === '42P01' ||
    error?.code === 'PGRST205' ||
    isMissingColumnError(error)
  );
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

/** The centre's own customer row for this app customer, or null. Caller's JWT (member roles). */
export async function findCentreProfile(
  supabase: Db,
  organizationId: string,
  appCustomerId: string,
): Promise<string | null> {
  const { data, error } = await supabase.rpc('centre_profile_for_app_customer', {
    p_app_customer_id: appCustomerId,
    p_organization_id: organizationId,
  });
  if (error) {
    if (isMissingRelation(error)) return null;
    throw error;
  }
  return typeof data === 'string' ? data : null;
}

type AppAccount = { citizenId: string; appCustomerId: string; mobile: string; fullName: string };

/**
 * The account behind an app customer, with the number the citizen signs in with. The row's
 * mobile must still be that verified number (`citizen_id_for_mobile`), as for an approval.
 */
async function appAccountFor(admin: Db, appCustomerId: string): Promise<AppAccount | null> {
  const { data: customer, error } = await admin
    .from('customers')
    .select('id, organization_id, full_name, mobile_normalized, deleted_at')
    .eq('id', appCustomerId)
    .maybeSingle();
  if (error) throw error;
  const row = customer as {
    organization_id: string;
    full_name: string;
    mobile_normalized: string | null;
    deleted_at: string | null;
  } | null;
  if (!row || row.deleted_at || row.organization_id !== CITIZEN_APP_ORGANIZATION_ID) return null;
  if (!row.mobile_normalized) return null;

  const { data: account, error: accountError } = await admin
    .from('citizen_accounts')
    .select('id')
    .eq('customer_id', appCustomerId)
    .maybeSingle();
  if (accountError) throw accountError;
  const citizenId = (account as { id: string } | null)?.id;
  if (!citizenId) return null;

  const { data: verified, error: verifyError } = await admin.rpc('citizen_id_for_mobile', {
    p_mobile: row.mobile_normalized,
  });
  if (verifyError) throw verifyError;
  if (verified !== citizenId) return null;

  return {
    citizenId,
    appCustomerId,
    mobile: row.mobile_normalized,
    fullName: customerNameFrom(row.full_name),
  };
}

/** The citizen approved this operator: a live grant over the app row (caller's JWT). */
async function holdsAppGrant(supabase: Db, appCustomerId: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('can_review_app_customer', {
    p_customer_id: appCustomerId,
  });
  if (error) throw error;
  return data === true;
}

/**
 * The centre's customers on the citizen's number, through the operator's RLS (a record the
 * citizen locked is not readable, so it is not offered), minus any already joined to an account.
 */
async function sameMobileCustomers(
  ctx: CentreProfileContext,
  mobile: string,
): Promise<CentreProfileCandidate[]> {
  const { data, error } = await ctx.supabase
    .from('customers')
    .select('id, full_name, created_at')
    .eq('organization_id', ctx.organizationId)
    .eq('mobile_normalized', mobile)
    .is('deleted_at', null)
    .order('created_at', { ascending: true })
    .limit(MAX_CANDIDATES);
  if (error) throw error;
  const rows = (data ?? []) as { id: string; full_name: string; created_at: string }[];
  if (rows.length === 0) return [];

  const { data: links, error: linkError } = await ctx.admin
    .from('citizen_centre_customers')
    .select('customer_id')
    .in(
      'customer_id',
      rows.map((row) => row.id),
    );
  if (linkError && !isMissingRelation(linkError)) throw linkError;
  const taken = new Set(((links ?? []) as { customer_id: string }[]).map((l) => l.customer_id));

  return rows
    .filter((row) => !taken.has(row.id))
    .map((row) => ({ customerId: row.id, fullName: row.full_name, createdAt: row.created_at }));
}

/**
 * What the operator chooses between after the citizen approved: null when there is nothing to
 * offer (no live grant, not an app customer, or the centre already has the person).
 */
export async function loadAttachOffer(
  ctx: CentreProfileContext,
  appCustomerId: string,
): Promise<AttachOffer | null> {
  if (!(await holdsAppGrant(ctx.supabase, appCustomerId))) return null;
  if (await findCentreProfile(ctx.supabase, ctx.organizationId, appCustomerId)) return null;
  const account = await appAccountFor(ctx.admin, appCustomerId);
  if (!account) return null;
  return {
    appName: account.fullName,
    candidates: await sameMobileCustomers(ctx, account.mobile),
  };
}

// ---------------------------------------------------------------------------
// Attach
// ---------------------------------------------------------------------------

export type AttachResult = { customerId: string; created: boolean; documentsCopied: number };

async function existingLink(
  admin: Db,
  citizenId: string,
  organizationId: string,
): Promise<string | null> {
  const { data, error } = await admin
    .from('citizen_centre_customers')
    .select('customer_id')
    .eq('citizen_id', citizenId)
    .eq('organization_id', organizationId)
    .maybeSingle();
  if (error) throw error;
  return (data as { customer_id: string } | null)?.customer_id ?? null;
}

/**
 * Joins the app account to one of the centre's customers (`existingCustomerId`), or adds the
 * person as a new customer (`null`). Idempotent: a centre that already has a profile for the
 * account gets that one back. The route has checked `customer.update` / `customer.create` and,
 * for a new customer, the plan's customer limit.
 */
export async function attachAppCustomer(
  ctx: CentreProfileContext,
  appCustomerId: string,
  input: AppProfileAttachInput,
): Promise<AttachResult> {
  if (!(await holdsAppGrant(ctx.supabase, appCustomerId))) throw notFound('errors.not_found');
  const account = await appAccountFor(ctx.admin, appCustomerId);
  if (!account) throw notFound('errors.not_found');

  const already = await existingLink(ctx.admin, account.citizenId, ctx.organizationId);
  if (already) return { customerId: already, created: false, documentsCopied: 0 };

  let customerId: string;
  let created = false;
  if (input.existingCustomerId) {
    // Only a row the operator can read at this centre, on the citizen's verified number.
    const candidates = await sameMobileCustomers(ctx, account.mobile);
    if (!candidates.some((c) => c.customerId === input.existingCustomerId)) {
      throw notFound('errors.not_found');
    }
    customerId = input.existingCustomerId;
  } else {
    // The operator's own client: the customers insert policy is the check.
    const { data, error } = await ctx.supabase
      .from('customers')
      .insert({
        organization_id: ctx.organizationId,
        full_name: account.fullName,
        mobile: account.mobile,
        created_by: ctx.operatorId,
        updated_by: ctx.operatorId,
      })
      .select('id')
      .single();
    if (error) throw error;
    customerId = (data as { id: string }).id;
    created = true;
  }

  const { error: linkError } = await ctx.admin.from('citizen_centre_customers').insert({
    citizen_id: account.citizenId,
    organization_id: ctx.organizationId,
    customer_id: customerId,
    linked_by: ctx.operatorId,
  });
  if (linkError) {
    // Two presses (or two operators) racing: keep the first link, drop the extra new row.
    if (created) await ctx.admin.from('customers').delete().eq('id', customerId);
    if (linkError.code === '23505') {
      const winner = await existingLink(ctx.admin, account.citizenId, ctx.organizationId);
      if (winner) return { customerId: winner, created: false, documentsCopied: 0 };
      throw conflict('errors.app_profile_taken');
    }
    throw linkError;
  }

  // The own row replaces the 0044 bookmark, so the person is listed once.
  const { error: unlinkError } = await ctx.admin
    .from('customer_roaming_links')
    .delete()
    .eq('organization_id', ctx.organizationId)
    .eq('customer_id', appCustomerId);
  if (unlinkError) logger.warn('citizen.centre_profile_unlink_failed', { customerId });

  await ctx.audit({
    action: 'customer.app_profile_linked',
    entityType: 'customer',
    entityId: customerId,
    metadata: { created, appCustomerId },
  });
  logger.info('citizen.centre_profile_linked', {
    citizenId: account.citizenId,
    organizationId: ctx.organizationId,
    customerId,
    created,
  });

  const copy = async (): Promise<number> => {
    try {
      return await copyMissingToCentres(
        ctx.admin,
        { citizenId: account.citizenId, appCustomerId, cloudEnabled: true },
        SHARE_BATCH_LIMIT,
        { organizationId: ctx.organizationId, customerId },
      );
    } catch (thrown) {
      // The link stands; the phone's next sync copies what is missing.
      logger.warn('citizen.centre_copy_failed', { customerId, ...failureFields(thrown) });
      return 0;
    }
  };
  if (ctx.schedule) {
    // Reading the copies can take a while; the operator lands on the profile first.
    ctx.schedule(async () => void (await copy()));
    return { customerId, created, documentsCopied: 0 };
  }
  return { customerId, created, documentsCopied: await copy() };
}

function failureFields(thrown: unknown): { reason: string; code: string | null } {
  const record = (thrown ?? {}) as { code?: unknown; name?: unknown };
  return {
    reason: thrown instanceof Error ? thrown.name : 'unknown',
    code: typeof record.code === 'string' ? record.code.slice(0, 40) : null,
  };
}
