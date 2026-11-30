import 'server-only';

import type { ExtractionMode } from '@assistigo/ai';
import { CITIZEN_APP_ORGANIZATION_ID } from '@assistigo/core';
import { logger } from '../api/logger';
import { serverEnv } from '../env';
import { runDocumentJob } from '../jobs/runner';
import type { AssistigoSupabaseClient } from '../supabase/server';

/**
 * Queues `ocr.extract` for a copy the server made and, unless a scheduler owns the queue, runs it
 * now — the same two steps as an operator upload (lib/documents/process.ts). `enqueue_job`
 * checks a membership the service role does not have, so the row is written directly; the
 * partial unique index on in-flight idempotency keys still deduplicates. Never throws: the
 * document already exists, and the job row (or "Read again") can finish it.
 */
export async function queueExtraction(
  db: AssistigoSupabaseClient,
  documentId: string,
  extractionMode: ExtractionMode = 'auto',
  /** The document's organization: the app's, or a centre's for a centre-profile copy (0053). */
  organizationId: string = CITIZEN_APP_ORGANIZATION_ID,
): Promise<void> {
  const { error } = await db.from('jobs').insert({
    organization_id: organizationId,
    type: 'ocr.extract',
    payload: { documentId, extractionMode },
    idempotency_key: `ocr.extract:${documentId}`,
  });
  if (error && error.code !== '23505') {
    logger.warn('document_sync.enqueue_failed', { documentId });
    return;
  }
  if (serverEnv().JOB_INLINE_RUNNER === 'off') return;
  try {
    await runDocumentJob(db, {
      documentId,
      workerId: 'inline-document-sync',
      ...(extractionMode === 'auto' ? {} : { extractionMode }),
    });
  } catch (thrown) {
    logger.warn('document_sync.inline_read_failed', {
      documentId,
      reason: thrown instanceof Error ? thrown.name : 'unknown',
    });
  }
}
