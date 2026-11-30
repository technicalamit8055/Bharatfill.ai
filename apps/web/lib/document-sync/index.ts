import 'server-only';

import { CITIZEN_APP_ORGANIZATION_ID } from '@assistigo/core';
import { logger } from '../api/logger';
import type { AssistigoSupabaseClient } from '../supabase/server';
import { accountForCitizen, appAccountForCustomer, sharingCentres } from './account';
import { retryCentreFiles } from './centre';
import { syncFailure } from './errors';
import { SHARE_BATCH_LIMIT, copyMissingToCentres, shareBacklog } from './hub';

/**
 * Document sync between centres and the BharatDoc app — one structure, both directions
 * (migration 0054; docs/VAULT_BRIDGE_DESIGN.md §19).
 *
 *   phone → centres   lib/citizen/documents.ts confirms an upload, then `shareVaultDocument`
 *                     makes the app copy and each sharing centre's copy.
 *   centre → phone    every operator upload path calls `shareCentreFile`; the phone pulls the
 *                     sealed copy on its next sync.
 *   follow-through    rename / retype / move (`followVaultUpdate`), delete (`removeCopies`), a
 *                     centre taking back what it added (`withdrawCentreFile`), the centre's reader
 *                     typing an untyped upload (`followCentreRetype`).
 *   retries           `reconcileCitizen` on every phone listing, `reconcileCustomer` whenever an
 *                     operator opens the customer: anything pending or failed gets another go.
 *
 * Phone-only documents never reach any of this: the phone never uploads them (planSync), and the
 * server only shares what is in the vault.
 */

export { appAccountForCustomer, type AppAccount } from './account';
export {
  followCentreRetype,
  retryCentreFiles,
  shareCentreFile,
  withdrawCentreFile,
  type CentreFileRef,
  type CentreShareResult,
  type ShareCentreFileInput,
} from './centre';
export { SyncError, syncFailure, type SyncStep } from './errors';
export { queueExtraction } from './extraction';
export {
  SHARE_BATCH_LIMIT,
  VAULT_COLUMNS,
  copyMissingToCentres,
  followVaultUpdate,
  removeCopies,
  shareVaultDocument,
  type VaultRow,
} from './hub';

type Db = AssistigoSupabaseClient;

/**
 * The phone listed its vault: share what is still unshared, fill copies a centre is missing, and
 * retry centre files that did not reach this citizen. Bounded and never throws.
 */
export async function reconcileCitizen(db: Db, citizenId: string): Promise<void> {
  try {
    const account = await accountForCitizen(db, citizenId);
    if (!account) return;
    const tried = await shareBacklog(db, account, SHARE_BATCH_LIMIT);
    await copyMissingToCentres(db, account, SHARE_BATCH_LIMIT - tried);
    for (const centre of await sharingCentres(db, account)) {
      await retryCentreFiles(db, centre.organizationId, centre.customerId, 2);
    }
  } catch (thrown) {
    logger.warn('document_sync.reconcile_citizen_failed', { citizenId, ...syncFailure(thrown) });
  }
}

/**
 * An operator opened this customer: when the record shares with an app account, retry this
 * centre's files that did not reach the app and copy in the citizen's documents the centre is
 * missing. Returns whether the record shares with an app. Bounded and never throws.
 */
export async function reconcileCustomer(
  db: Db,
  organizationId: string,
  customerId: string,
): Promise<boolean> {
  try {
    const account = await appAccountForCustomer(db, organizationId, customerId);
    if (!account) return false;
    await retryCentreFiles(db, organizationId, customerId, 3);
    const tried = await shareBacklog(db, account, 2);
    if (organizationId !== CITIZEN_APP_ORGANIZATION_ID) {
      await copyMissingToCentres(db, account, SHARE_BATCH_LIMIT - tried, {
        organizationId,
        customerId,
      });
    }
    return true;
  } catch (thrown) {
    logger.warn('document_sync.reconcile_customer_failed', {
      organizationId,
      customerId,
      ...syncFailure(thrown),
    });
    return false;
  }
}
