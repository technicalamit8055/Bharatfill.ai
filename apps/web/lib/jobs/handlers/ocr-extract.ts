import 'server-only';

import { z } from 'zod';
import {
  documentStatusAfterExtraction,
  extractionModeSchema,
  extractionStatus,
  runExtraction,
  type OcrProviderConfig,
} from '@assistigo/ai';
import { isDocumentType, type AllowedUploadMimeType } from '@assistigo/core';
import { downloadObject } from '../../documents/storage';
import { serverEnv } from '../../env';
import { logger } from '../../api/logger';
import { AI_PROVIDER_PRESETS, loadOrgAiSettings, loadPlatformAiSettings } from '../../ai/vendor-settings';
import type { AssistigoSupabaseClient } from '../../supabase/server';
import type { DocumentRow, Json } from '../../supabase/database.types';
// Call-time only: document-sync's extraction step runs jobs through this module's runner.
import { followCentreRetype } from '../../document-sync/centre';

/**
 * `ocr.extract` — run the extraction pipeline for one uploaded document.
 * Master spec §12.1, §17.5; docs/AI_PIPELINE.md §1.
 *
 * Idempotent: it keys the extraction row on the document, so a retried job replaces its own
 * previous attempt rather than stacking duplicates in the review queue.
 *
 * Nothing here touches a customer profile. The job's whole output is a proposal that waits for
 * a human (§12.6).
 */

/**
 * `extractionMode` is absent on jobs queued before modes existed, and on any job queued by a
 * caller that did not care — `auto` is the right answer for both.
 */
const payloadSchema = z.object({
  documentId: z.string().uuid(),
  extractionMode: extractionModeSchema.default('auto'),
});

export type JobHandlerResult = { ok: true } | { ok: false; error: string };

/**
 * The AI reader's endpoint and credentials.
 *
 * The shared setup (`platform_ai_settings`) covers every centre and the citizen app. Until a Super
 * Admin saves it, a centre's earlier row (`organization_ai_settings`) and then the environment
 * apply, as before 0049 (docs/AI_PIPELINE.md §2).
 *
 * Assembled here rather than in `@assistigo/ai` — that package is pure domain logic and
 * deliberately has no access to secrets, and no database access at all.
 */
export async function resolveAiProviderConfig(
  supabase: AssistigoSupabaseClient,
  organizationId: string,
): Promise<{
  aiProviderName: string;
  providerConfig: OcrProviderConfig;
}> {
  const orgSettings =
    (await loadPlatformAiSettings(supabase)) ?? (await loadOrgAiSettings(supabase, organizationId));

  if (orgSettings) {
    const preset = AI_PROVIDER_PRESETS[orgSettings.provider];
    const model =
      orgSettings.model && orgSettings.model !== ''
        ? orgSettings.model
        : preset?.defaultModel ?? undefined;

    return {
      aiProviderName: 'org_ai_vendor',
      providerConfig: {
        apiKey: orgSettings.apiKey ?? undefined,
        baseUrl: orgSettings.baseUrl ?? undefined,
        model,
        wireFormat: orgSettings.wireFormat,
        customPrompt: orgSettings.customPrompt ?? undefined,
        name: orgSettings.provider,
      },
    };
  }

  const env = serverEnv();
  return {
    aiProviderName: env.OCR_AI_PROVIDER,
    providerConfig: {
      apiKey: env.OCR_AI_PROVIDER === 'deepseek' ? env.DEEPSEEK_API_KEY : env.ANTHROPIC_API_KEY,
      ...(env.OCR_AI_BASE_URL === undefined ? {} : { baseUrl: env.OCR_AI_BASE_URL }),
      ...(env.OCR_AI_MODEL === undefined ? {} : { model: env.OCR_AI_MODEL }),
    },
  };
}

export async function handleOcrExtract(
  supabase: AssistigoSupabaseClient,
  payload: unknown,
): Promise<JobHandlerResult> {
  const { documentId, extractionMode } = payloadSchema.parse(payload);

  const { data, error } = await supabase
    .from('documents')
    .select('*')
    .eq('id', documentId)
    .is('deleted_at', null)
    .maybeSingle();

  if (error) throw error;
  if (!data) {
    // Deleted between enqueue and run. Nothing to do, and nothing wrong.
    return { ok: true };
  }

  const document = data as DocumentRow;

  try {
    const bytes = await downloadObject(supabase, document.storage_path, document.storage_bucket);
    const { aiProviderName, providerConfig } = await resolveAiProviderConfig(
      supabase,
      document.organization_id,
    );

    const { extraction, rawText, mode } = await runExtraction({
      bytes,
      mimeType: document.mime_type as AllowedUploadMimeType,
      filename: document.original_filename,
      hintedType:
        isDocumentType(document.document_type) && document.document_type !== 'unknown'
          ? document.document_type
          : null,
      extractionMode,
      providerName: serverEnv().OCR_PROVIDER,
      // A name the pipeline will not be able to run (`none`, or `org_ai_vendor` with no key)
      // reaches it as a name it refuses, which is how "AI reading is not set up" becomes a
      // warning rather than a crash.
      aiProviderName,
      providerConfig,
      // Always on, for centres and the citizen app (product owner, 2026-11-24; DEVELOPMENT_RULES
      // rule 10). The pipeline keeps its gate, so restoring a switch means changing only this.
      aiProcessingEnabled: true,
    });

    // One extraction row per document. `upsert` on document_id keeps a retry from queueing the
    // same fields for review twice.
    const { error: upsertError } = await supabase.from('document_extractions').upsert(
      {
        organization_id: document.organization_id,
        document_id: document.id,
        provider: extraction.provider,
        provider_request_id: extraction.providerRequestId,
        document_type: extraction.documentType,
        // Already masked by the pipeline; retained only until review (docs/AI_PIPELINE.md §7).
        raw_text: rawText,
        extracted_fields: extraction.fields as unknown as Json,
        warnings: extraction.warnings as unknown as Json,
        confidence: extraction.confidence,
        status: extractionStatus(extraction),
        error_code: null,
        reviewed_by: null,
        reviewed_at: null,
      },
      { onConflict: 'document_id' },
    );

    if (upsertError) throw upsertError;

    const { error: documentError } = await supabase
      .from('documents')
      .update({
        status: documentStatusAfterExtraction(extraction),
        // Classification is more trustworthy than the operator's guess on upload, but only
        // when it actually landed on something.
        document_type:
          extraction.documentType === 'unknown' ? document.document_type : extraction.documentType,
      })
      .eq('id', document.id);

    if (documentError) {
      // If the database has an older check constraint that does not yet include a new document type:
      if (documentError.code === '23514') {
        logger.warn('jobs.ocr_extract.document_type_constraint_fallback', {
          documentId: document.id,
          attemptedType: extraction.documentType,
        });
        const { error: fallbackError } = await supabase
          .from('documents')
          .update({
            status: documentStatusAfterExtraction(extraction),
          })
          .eq('id', document.id);
        if (fallbackError) throw fallbackError;
      } else {
        throw documentError;
      }
    }

    // A file the centre put into a citizen's BharatDoc app untyped takes the type there too
    // (lib/document-sync, 0054). Best effort, never fails the job.
    if (extraction.documentType !== 'unknown') await followCentreRetype(supabase, document.id);

    // Counts, modes and provider names only — never a key, a label or a value (§24.2).
    logger.info('jobs.ocr_extract.completed', {
      documentId: document.id,
      provider: extraction.provider,
      requestedMode: extractionMode,
      usedMode: mode,
      fieldCount: extraction.fields.length,
      confidence: extraction.confidence,
      warningCodes: extraction.warnings.map((warning) => warning.code).join(','),
    });

    return { ok: true };
  } catch (failure) {
    const message = failure instanceof Error ? failure.message : 'unknown';

    await supabase.from('document_extractions').upsert(
      {
        organization_id: document.organization_id,
        document_id: document.id,
        provider: serverEnv().OCR_PROVIDER,
        document_type: document.document_type,
        extracted_fields: [] as unknown as Json,
        warnings: [] as unknown as Json,
        status: 'failed',
        // The reason is logged, not stored: a provider error string can echo back page content.
        error_code: 'EXTRACTION_FAILED',
      },
      { onConflict: 'document_id' },
    );

    await supabase.from('documents').update({ status: 'failed' }).eq('id', document.id);

    logger.error('jobs.ocr_extract.failed', { documentId: document.id, reason: message });
    return { ok: false, error: message };
  }
}
