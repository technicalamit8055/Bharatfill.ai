import { after } from 'next/server';
import { z } from 'zod';
import { CITIZEN_APP_ORGANIZATION_ID, notFound } from '@assistigo/core';
import { requirePermission, resolveContext } from '@/lib/api/context';
import { handler, ok } from '@/lib/api/response';
import { shareCentreFile } from '@/lib/document-sync';
import { appCopyFor } from '@/lib/document-sync/app-copy';
import { loadOwnAppCustomerUpload } from '@/lib/documents/app-customer-upload';
import { createSupabaseAdminClient } from '@/lib/supabase/server';

const idSchema = z.string().uuid();

/**
 * POST /api/documents/:id/app-sync — "Retry" on a document that did not reach the customer's
 * BharatDoc app (migration 0054; docs/VAULT_BRIDGE_DESIGN.md §19).
 *
 * The server also retries on its own whenever the citizen's phone syncs or the profile is
 * opened; this is the operator not wanting to wait. Idempotent: a document already in the app
 * answers `added` and nothing is sealed twice.
 *
 * Only this centre's own document, or an upload this operator made on an app customer's row
 * while the citizen's grant is live (0047). Anything else is a 404.
 */
export const POST = handler(
  'api.documents.app_sync',
  async (request, ctx: { params: Promise<{ id: string }> }) => {
    const context = await resolveContext(request);
    requirePermission(context, 'document.upload');
    const id = idSchema.parse((await ctx.params).id);
    const admin = createSupabaseAdminClient();

    const { data, error } = await context.supabase
      .from('documents')
      .select('id')
      .eq('id', id)
      .eq('organization_id', context.organization.id)
      .is('deleted_at', null)
      .maybeSingle();
    if (error) throw error;

    let organizationId = context.organization.id;
    if (!data) {
      if (!(await loadOwnAppCustomerUpload(context, admin, id))) throw notFound('errors.not_found');
      organizationId = CITIZEN_APP_ORGANIZATION_ID;
    }

    const result = await shareCentreFile(admin, {
      file: { kind: 'document', id },
      organizationId,
      centre: { organizationId: context.organization.id, name: context.organization.name },
      operatorId: context.userId,
      schedule: after,
    });
    const appCopy = appCopyFor(result, { appRow: organizationId === CITIZEN_APP_ORGANIZATION_ID });
    return ok({ appCopy: appCopy ?? null, state: result });
  },
);
