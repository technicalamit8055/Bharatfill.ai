import 'server-only';

import { auditSensitivityFor, redact, type AuditAction } from '@assistigo/core';
import type { Json } from '../supabase/database.types';
import type { AssistigoSupabaseClient } from '../supabase/server';

/**
 * An audit line in the centre's log written by the server on the citizen's behalf (an Approve,
 * a Stop, a lock): `system` actor, because the citizen is not a member of the centre. Best
 * effort, like `writeAuditLog`; metadata is redacted. Runs on the service-role client.
 */
export async function writeCentreAudit(
  db: AssistigoSupabaseClient,
  entry: {
    organizationId: string;
    action: AuditAction;
    entityType: string;
    entityId: string;
    metadata?: Record<string, unknown>;
  },
): Promise<void> {
  await db.from('audit_logs').insert({
    organization_id: entry.organizationId,
    actor_user_id: null,
    actor_type: 'system',
    action: entry.action,
    entity_type: entry.entityType,
    entity_id: entry.entityId,
    sensitivity: auditSensitivityFor(entry.action),
    metadata: (redact(entry.metadata ?? {}) ?? {}) as Json,
  });
}
