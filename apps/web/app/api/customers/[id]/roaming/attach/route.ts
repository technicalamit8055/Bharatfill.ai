import { after } from 'next/server';
import { z } from 'zod';
import { appProfileAttachSchema, checkCustomerLimit, entitlementExceeded } from '@assistigo/core';
import { requirePermission, resolveContext } from '@/lib/api/context';
import { writeAuditLog } from '@/lib/api/audit';
import { handler, ok, parseBody } from '@/lib/api/response';
import { loadEntitlementContext } from '@/lib/billing/entitlements';
import { attachAppCustomer } from '@/lib/citizen/centre-profile';
import { createSupabaseAdminClient } from '@/lib/supabase/server';

const idSchema = z.string().uuid();

/**
 * POST /api/customers/:id/roaming/attach   { existingCustomerId: uuid | null }
 *
 * `:id` is a BharatDoc app customer the citizen has just approved this operator for. Joins the
 * account to one of this centre's own customers on the citizen's verified number, or adds the
 * person as a new customer (`null`), so the centre has one profile for them with every operator
 * feature (migration 0053; docs/VAULT_BRIDGE_DESIGN.md §18). Answers with the centre's row id.
 */
export const POST = handler(
  'api.customers.roaming.attach',
  async (request, ctx: { params: Promise<{ id: string }> }) => {
    const context = await resolveContext(request);
    requirePermission(context, 'customer.roaming_authenticate');

    const id = idSchema.parse((await ctx.params).id);
    const input = await parseBody(request, appProfileAttachSchema);

    if (input.existingCustomerId) {
      requirePermission(context, 'customer.update');
    } else {
      requirePermission(context, 'customer.create');
      const limit = checkCustomerLimit(await loadEntitlementContext(context));
      if (!limit.allowed) throw entitlementExceeded(limit.reason);
    }

    const result = await attachAppCustomer(
      {
        supabase: context.supabase,
        admin: createSupabaseAdminClient(),
        organizationId: context.organization.id,
        operatorId: context.userId,
        audit: (entry) => writeAuditLog(context, entry),
        schedule: after,
      },
      id,
      input,
    );
    return ok(result);
  },
);
