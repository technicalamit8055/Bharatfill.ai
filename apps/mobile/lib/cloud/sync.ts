/**
 * Runs document sync on the phone (docs/VAULT_BRIDGE_DESIGN.md §3.2).
 *
 * For each action `planSync` returns:
 *   upload  build the document's one file in memory (`buildSyncFile`), ask the server for an
 *           upload slot, encrypt with the cloud document key — AES-256-GCM, AAD naming the
 *           citizen and the new row (format v1, `@assistigo/core`) — PUT the ciphertext to the
 *           signed URL, then confirm with its SHA-256. Plaintext never leaves the phone.
 *   update  send the new title / type / folder.
 *   delete  remove a queued cloud copy; "already gone" counts as done.
 *
 * Nothing is logged, and nothing is retried in a loop. Offline or signed out stops the run; the
 * next run (app foregrounded, document saved, the poll in `use-vault-sync.ts`) picks up where
 * this one stopped, because progress is written to the vault index after every action. What a
 * run found (whether sharing can work at all, whether one is running) goes to `sync-state.ts`
 * for the screens; per-document results go into the index, for the Vault.
 *
 * One run at a time; requests during a run share exactly one follow-up run.
 */

import { aesEncryptAsync, AESEncryptionKey, CryptoDigestAlgorithm, digest } from 'expo-crypto';
import { fetch as expoFetch } from 'expo/fetch';
import { MAX_VAULT_FILE_BYTES, vaultFileAad } from '@assistigo/core';

import { isPdfImportAvailable } from '../scan/pdf-pages';
import { buildSyncFile } from '../vault/document-export';
import {
  canSyncAs,
  type DocumentSource,
  type CloudStatus,
  findDocument,
  type UploadIssue,
  type VaultIndex,
  withCloudAccount,
  withCloudChanges,
  withCloudDeleteDone,
  withCloudForgotten,
  withCloudHeld,
  withCloudHeldPruned,
  withCloudStatus,
  withCloudSynced,
  withUploadFinished,
  withUploadIssue,
} from '../vault/vault-index';
import { readVaultIndex, removeWithdrawnDocuments, updateVaultIndex } from '../vault/vault-storage';
import type { ApiResult, CitizenApi } from './citizen-api';
import { loadCloudDeviceId, loadCloudDocumentKey, loadCloudSession } from './cloud-store';
import { cloudConfig } from './config';
import { citizenApi, currentSession } from './session';
import { pullDocument } from './pull';
import {
  planIncoming,
  planPulls,
  planSync,
  planWithdrawn,
  readinessAfter,
  readinessOf,
  type SyncAction,
  type SyncOutcome,
  syncFileKind,
} from './sync-plan';
import { syncState, updateSyncState } from './sync-state';

export type { SyncOutcome };

type StepResult = 'ok' | 'failed' | 'offline' | 'signed_out';

function stepOf<T>(result: ApiResult<T>): StepResult | null {
  if (result.ok) return null;
  if (result.error.code === 'NETWORK') return 'offline';
  if (result.error.code === 'SIGNED_OUT') return 'signed_out';
  return 'failed';
}

function hex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Documents found too big to sync during this app session. */
const tooLarge = new Set<string>();

type RunContext = {
  api: CitizenApi;
  deviceId: string;
  userId: string;
  key: AESEncryptionKey;
};

/** Records why an upload did not go through, so Document Details can say so. */
async function noteUploadIssue(documentId: string, issue: UploadIssue): Promise<void> {
  await updateVaultIndex((current) => withUploadIssue(current, documentId, issue));
}

async function upload(
  run: RunContext,
  index: VaultIndex,
  action: Extract<SyncAction, { kind: 'upload' }>,
): Promise<StepResult> {
  const step = await uploadOnce(run, index, action);
  if (step === 'failed') {
    await noteUploadIssue(
      action.documentId,
      tooLarge.has(action.documentId) ? 'too_large' : 'failed',
    );
  }
  return step;
}

async function uploadOnce(
  run: RunContext,
  index: VaultIndex,
  action: Extract<SyncAction, { kind: 'upload' }>,
): Promise<StepResult> {
  const document = findDocument(index, action.documentId);
  if (!document) return 'ok';

  if (tooLarge.has(document.id)) return 'failed';
  let file;
  try {
    file = await buildSyncFile(document, syncFileKind(document));
  } catch {
    return 'failed';
  }
  // Too big for the cloud vault: it stays on the phone, and is not rebuilt again this session.
  if (file.bytes.length > MAX_VAULT_FILE_BYTES) {
    tooLarge.add(document.id);
    return 'failed';
  }

  const intent = await run.api.createUploadIntent(run.deviceId, {
    documentType: action.documentType,
    title: action.title,
    mimeType: file.mimeType,
    sizeBytes: file.bytes.length,
    pageCount: document.pages.length,
    category: action.category,
  });
  if (!intent.ok) return stepOf(intent) ?? 'failed';
  const cloudId = intent.value.document.id;

  const sealed = await aesEncryptAsync(file.bytes, run.key, {
    additionalData: btoa(vaultFileAad(run.userId, cloudId)),
  });
  // IV ‖ ciphertext ‖ tag — format v1. Copied into a plain ArrayBuffer-backed array for fetch.
  const ciphertext = new Uint8Array(await sealed.combined('bytes'));

  try {
    const put = await expoFetch(intent.value.uploadUrl, {
      method: 'PUT',
      headers: { 'content-type': 'application/octet-stream' },
      body: ciphertext,
    });
    if (!put.ok) return 'failed';
  } catch {
    return 'offline';
  }

  const sha256 = hex(await digest(CryptoDigestAlgorithm.SHA256, ciphertext));
  const confirmed = await run.api.confirmUpload(run.deviceId, cloudId, sha256);
  if (!confirmed.ok) return stepOf(confirmed) ?? 'failed';

  await updateVaultIndex((current) =>
    withUploadFinished(current, action.documentId, {
      id: cloudId,
      title: action.title,
      documentType: action.documentType,
      category: action.category,
    }),
  );
  return 'ok';
}

async function perform(
  run: RunContext,
  index: VaultIndex,
  action: SyncAction,
): Promise<StepResult> {
  switch (action.kind) {
    case 'delete': {
      const result = await run.api.deleteDocument(run.deviceId, action.cloudId);
      if (!result.ok && result.error.status !== 404) return stepOf(result) ?? 'failed';
      await updateVaultIndex((current) => withCloudDeleteDone(current, action.cloudId));
      return 'ok';
    }
    case 'update': {
      const result = await run.api.updateDocument(run.deviceId, action.cloudId, {
        title: action.title,
        documentType: action.documentType,
        category: action.category,
      });
      if (!result.ok && result.error.status === 404) {
        // A centre's file that is gone was taken back by the centre: the withdrawn list below
        // removes it here. Never upload it back as if it were the citizen's own.
        if (findDocument(index, action.documentId)?.addedByCentre) return 'ok';
        // The citizen's own cloud copy is gone: forget it here so the next run uploads it afresh.
        await updateVaultIndex((current) => withCloudForgotten(current, action.documentId));
        return 'ok';
      }
      if (!result.ok) return stepOf(result) ?? 'failed';
      await updateVaultIndex((current) =>
        withCloudSynced(current, action.documentId, {
          id: action.cloudId,
          title: action.title,
          documentType: action.documentType,
          category: action.category,
        }),
      );
      return 'ok';
    }
    case 'upload':
      return upload(run, index, action);
  }
}

async function runOnce(untitled: (source: DocumentSource) => string): Promise<SyncOutcome> {
  const api = citizenApi();
  if (!cloudConfig() || !api) return 'unavailable';

  const session = await currentSession();
  if (!session) return 'signed_out';
  const [keyBase64, deviceId] = await Promise.all([
    loadCloudDocumentKey(session.userId),
    loadCloudDeviceId(session.userId),
  ]);
  if (!keyBase64 || !deviceId) return 'not_set_up';

  const account = await api.getAccount();
  if (!account.ok) {
    const step = stepOf(account);
    return step === 'offline' || step === 'signed_out' ? step : 'partial';
  }
  if (!account.value) return 'no_account';
  updateSyncState({ cloudEnabled: account.value.cloudEnabled });

  const run: RunContext = {
    api,
    deviceId,
    userId: session.userId,
    key: await AESEncryptionKey.import(keyBase64, 'base64'),
  };

  // Bind an unbound vault to this account, under the index lock, before anything is uploaded.
  const claim = { bound: false };
  await updateVaultIndex((current) => {
    claim.bound = canSyncAs(current, session.userId);
    return claim.bound ? withCloudAccount(current, session.userId) : current;
  });
  if (!claim.bound) return 'other_account';

  const index = await readVaultIndex();
  let failed = false;
  for (const action of planSync(index, { cloudEnabled: account.value.cloudEnabled, untitled })) {
    const step = await perform(run, index, action);
    if (step === 'offline' || step === 'signed_out') return step;
    if (step === 'failed') failed = true;
  }

  // Then pull in what a centre added for the citizen (0047), after every queued delete has run,
  // so a document the citizen deleted here is never brought back.
  const listed = await api.listDocuments(deviceId);
  if (!listed.ok) {
    const step = stepOf(listed);
    return step === 'offline' || step === 'signed_out' ? step : 'partial';
  }
  const { documents: cloudDocuments, withdrawn } = listed.value;

  // A centre took back a file it added (0054): take the pulled copy off this phone too.
  await removeWithdrawnDocuments(planWithdrawn(await readVaultIndex(), withdrawn));

  // Server-side changes (a centre filed its file under the real type; a rename on another
  // phone), only where this phone has not changed the document itself since.
  const incoming = planIncoming(await readVaultIndex(), cloudDocuments, untitled);
  if (incoming.length > 0) await updateVaultIndex((current) => withCloudChanges(current, incoming));

  // Whether each synced document reached the cyber cafes it is shared with, for Details.
  const statuses = new Map<string, CloudStatus>(
    cloudDocuments.map((document) => [
      document.id,
      { shareState: document.shareState, shareProblem: document.shareProblem },
    ]),
  );
  await updateVaultIndex((current) => withCloudStatus(current, statuses));

  // Files held back earlier: forget ones the server no longer lists, and try PDFs again once
  // this phone can open them (an app update).
  const listedIds = new Set(cloudDocuments.map((document) => document.id));
  await updateVaultIndex((current) =>
    withCloudHeldPruned(current, { listed: listedIds, pdfAvailable: isPdfImportAvailable() }),
  );

  for (const document of planPulls(await readVaultIndex(), cloudDocuments)) {
    const step = await pullDocument(run, document);
    if (step === 'offline' || step === 'signed_out') return step;
    if (step === 'failed') failed = true;
    if (typeof step === 'object') {
      // Cannot be opened here: say so in the Vault, and do not download it again every run.
      await updateVaultIndex((current) => withCloudHeld(current, document.id, step.held));
    }
  }
  return failed ? 'partial' : 'done';
}

let running: Promise<SyncOutcome> | null = null;
let queued: Promise<SyncOutcome> | null = null;
/** The latest `untitled` a caller gave, for runs started without one (`syncIfStale`). */
let lastUntitled: ((source: DocumentSource) => string) | null = null;

function start(untitled: (source: DocumentSource) => string): Promise<SyncOutcome> {
  updateSyncState({ syncing: true });
  const run = runOnce(untitled)
    .catch((): SyncOutcome => 'partial')
    .then((outcome) => {
      const current = syncState();
      updateSyncState({
        // A follow-up already asked for starts straight away: stay "syncing" through it.
        syncing: queued !== null,
        checking: false,
        lastOutcome: outcome,
        lastFinishedAt: Date.now(),
        readiness: readinessAfter(outcome, current.readiness, current.cloudEnabled),
      });
      return outcome;
    });
  running = run;
  void run.finally(() => {
    if (running === run) running = null;
  });
  return run;
}

/**
 * Starts a sync, or — if one is running — makes sure one more runs after it, and resolves with
 * that follow-up's outcome, so a caller always sees a run that started after it asked. Never
 * throws. `untitled` names a document saved without a title, as the vault shows it.
 */
export function requestVaultSync(
  untitled: (source: DocumentSource) => string,
): Promise<SyncOutcome> {
  lastUntitled = untitled;
  if (!running) return start(untitled);
  queued ??= running.then(() => {
    queued = null;
    return start(lastUntitled ?? untitled);
  });
  return queued;
}

/**
 * Syncs unless one ran in the last `maxAgeMs` or one is running: for a screen coming into view,
 * so a file a cyber cafe just sent shows up without waiting for the next poll. Needs a run to
 * have been requested before (the tab shell does that on mount).
 */
export function syncIfStale(maxAgeMs: number): void {
  if (!lastUntitled || running) return;
  const { lastFinishedAt } = syncState();
  if (lastFinishedAt !== null && Date.now() - lastFinishedAt < maxAgeMs) return;
  void requestVaultSync(lastUntitled);
}

/**
 * The citizen's Try again: files from a cyber cafe that could not be opened are tried once more
 * as well, then a sync runs. Resolves with that run's outcome.
 */
export async function retryVaultSync(
  untitled: (source: DocumentSource) => string,
): Promise<SyncOutcome> {
  try {
    await updateVaultIndex((current) => withCloudHeldPruned(current, { retry: true }));
  } catch {
    // The vault could not be opened; the sync below reports it the same way.
  }
  return requestVaultSync(untitled);
}

/**
 * Works out, on the phone alone, whether documents can reach a cyber cafe from here, and records
 * it in `sync-state.ts`. No network call: whether backup is on comes from the last sync.
 */
export async function checkCloudReadiness(): Promise<void> {
  const configured = cloudConfig() !== null;
  let signedIn = false;
  let unlocked = false;
  let boundElsewhere = false;
  if (configured) {
    const session = await loadCloudSession();
    signedIn = session !== null;
    if (session) {
      const [key, device] = await Promise.all([
        loadCloudDocumentKey(session.userId),
        loadCloudDeviceId(session.userId),
      ]);
      unlocked = key !== null && device !== null;
      try {
        boundElsewhere = !canSyncAs(await readVaultIndex(), session.userId);
      } catch {
        // An unreadable vault has nothing to share either way; sync reports it.
      }
    }
  }
  updateSyncState({
    checking: false,
    readiness: readinessOf({
      configured,
      signedIn,
      unlocked,
      boundElsewhere,
      cloudEnabled: syncState().cloudEnabled,
    }),
  });
}
