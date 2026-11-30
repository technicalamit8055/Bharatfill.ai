/**
 * What the app says about syncing: whether sharing with a cyber cafe can work at all (so the
 * "Ready for your cyber cafe" switch is never shown on while nothing can be shared), each card's
 * sync mark, the Vault banner, and files a cyber cafe sent that this phone could not open.
 * Pure; titles and ids are placeholders, not anyone's documents.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  type CloudReadiness,
  planPulls,
  readinessAfter,
  readinessOf,
  type SyncOutcome,
  syncBadgeOf,
  vaultSyncSummary,
} from '../lib/cloud/sync-plan';
import {
  INITIAL_SYNC_STATE,
  resetSyncState,
  subscribeSyncState,
  syncState,
  updateSyncState,
} from '../lib/cloud/sync-state';
import {
  EMPTY_VAULT_INDEX,
  parseVaultIndex,
  serialiseVaultIndex,
  type VaultDocument,
  withCloudDetached,
  withCloudHeld,
  withCloudHeldPruned,
} from '../lib/vault/vault-index';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';
const CLOUD_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CLOUD_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const cloud = {
  id: CLOUD_A,
  title: 'Demo',
  documentType: 'generic' as const,
  category: 'other' as const,
};

function doc(id: string, extra: Partial<VaultDocument> = {}): VaultDocument {
  return {
    id,
    createdAt: '2026-11-17T10:00:00.000Z',
    source: 'scanner',
    pages: [{ mimeType: 'image/jpeg' }],
    ...extra,
  };
}

const READY_FACTS = {
  configured: true,
  signedIn: true,
  unlocked: true,
  boundElsewhere: false,
  cloudEnabled: true,
} as const;

describe('readinessOf', () => {
  it('is ready only when every condition holds', () => {
    expect(readinessOf(READY_FACTS)).toBe('ready');
    // Not known yet this session: the account is assumed to keep backup on until a sync says.
    expect(readinessOf({ ...READY_FACTS, cloudEnabled: null })).toBe('ready');
  });

  it('names the first thing missing', () => {
    expect(readinessOf({ ...READY_FACTS, configured: false, signedIn: false })).toBe('unavailable');
    expect(readinessOf({ ...READY_FACTS, signedIn: false, unlocked: false })).toBe('signed_out');
    expect(readinessOf({ ...READY_FACTS, unlocked: false })).toBe('locked');
    expect(readinessOf({ ...READY_FACTS, boundElsewhere: true })).toBe('other_account');
    expect(readinessOf({ ...READY_FACTS, cloudEnabled: false })).toBe('backup_off');
  });
});

describe('readinessAfter', () => {
  it('follows what the sync run found', () => {
    const cases: [SyncOutcome, CloudReadiness][] = [
      ['unavailable', 'unavailable'],
      ['signed_out', 'signed_out'],
      ['no_account', 'signed_out'],
      ['not_set_up', 'locked'],
      ['other_account', 'other_account'],
      ['done', 'ready'],
      ['partial', 'ready'],
    ];
    for (const [outcome, readiness] of cases) {
      expect(readinessAfter(outcome, 'signed_out', true), outcome).toBe(readiness);
    }
  });

  it('turns a working run into backup_off when the account has backup off', () => {
    expect(readinessAfter('done', 'ready', false)).toBe('backup_off');
    expect(readinessAfter('partial', 'ready', false)).toBe('backup_off');
  });

  it('keeps what was known through an offline run', () => {
    expect(readinessAfter('offline', 'ready', true)).toBe('ready');
    expect(readinessAfter('offline', 'locked', null)).toBe('locked');
  });
});

describe('syncBadgeOf', () => {
  it('marks each card by its status while sharing works', () => {
    const cases: [Partial<VaultDocument>, string][] = [
      [{ phoneOnly: true }, 'phone_only'],
      [{ phoneOnly: false }, 'pending'],
      [{ phoneOnly: false, uploadIssue: 'failed' }, 'failed'],
      [{ phoneOnly: false, uploadIssue: 'too_large' }, 'failed'],
      [{ phoneOnly: false, cloud }, 'synced'],
      [{ phoneOnly: false, cloud, cloudShare: 'pending' }, 'pending'],
      [{ phoneOnly: false, cloud, cloudShare: 'failed', cloudProblem: 'retrying' }, 'pending'],
      [{ phoneOnly: false, cloud, cloudShare: 'failed', cloudProblem: 'unreadable' }, 'failed'],
    ];
    for (const [extra, badge] of cases) {
      expect(syncBadgeOf(doc(A, extra), 'ready')).toBe(badge);
    }
  });

  it('shows no mark when sharing cannot work, rather than "waiting" on everything', () => {
    for (const readiness of [
      'unavailable',
      'signed_out',
      'locked',
      'other_account',
      'backup_off',
    ] as const) {
      expect(syncBadgeOf(doc(A, { phoneOnly: false }), readiness)).toBeNull();
      expect(syncBadgeOf(doc(A, { phoneOnly: false, cloud }), readiness)).toBeNull();
    }
  });
});

describe('vaultSyncSummary', () => {
  const summary = (
    documents: VaultDocument[],
    readiness: CloudReadiness = 'ready',
    extra: { heldCount?: number; syncing?: boolean } = {},
  ) =>
    vaultSyncSummary({
      documents,
      readiness,
      heldCount: extra.heldCount ?? 0,
      syncing: extra.syncing ?? false,
    });

  it('says nothing in an offline build or for a vault that never leaves the phone', () => {
    expect(summary([doc(A, { phoneOnly: false })], 'unavailable')).toBeNull();
    expect(summary([doc(A, { phoneOnly: true })])).toBeNull();
    expect(summary([doc(A, { phoneOnly: true })], 'signed_out')).toBeNull();
    expect(summary([])).toBeNull();
  });

  it('says why nothing syncs, with the step that fixes it', () => {
    const documents = [doc(A, { phoneOnly: false }), doc(B, { phoneOnly: true })];
    expect(summary(documents, 'signed_out')).toEqual({
      kind: 'signed_out',
      tone: 'neutral',
      count: 1,
      action: 'sign_in',
    });
    expect(summary(documents, 'locked')).toMatchObject({ kind: 'locked', action: 'unlock' });
    expect(summary(documents, 'other_account')).toMatchObject({ action: null });
    expect(summary(documents, 'backup_off')).toMatchObject({ kind: 'backup_off', action: null });
  });

  it('puts failures before waiting files and waiting uploads, each with Try again', () => {
    const failed = doc(A, { phoneOnly: false, uploadIssue: 'failed' });
    const waiting = doc(B, { phoneOnly: false });
    const synced = doc(C, { phoneOnly: false, cloud });
    expect(summary([failed, waiting, synced], 'ready', { heldCount: 2 })).toEqual({
      kind: 'failed',
      tone: 'warning',
      count: 1,
      action: 'retry',
    });
    expect(summary([waiting, synced], 'ready', { heldCount: 2 })).toMatchObject({
      kind: 'held',
      count: 2,
      action: 'retry',
    });
    expect(summary([waiting, synced])).toMatchObject({
      kind: 'pending',
      count: 1,
      action: 'retry',
    });
    expect(summary([synced])).toEqual({ kind: 'synced', tone: 'success', count: 1, action: null });
  });

  it('says a sync is running while anything is left to send', () => {
    const waiting = doc(B, { phoneOnly: false });
    expect(summary([waiting], 'ready', { syncing: true })).toMatchObject({
      kind: 'syncing',
      tone: 'progress',
      count: 1,
    });
    // Nothing left: the run is background bookkeeping, not worth a spinner.
    expect(
      summary([doc(C, { phoneOnly: false, cloud })], 'ready', { syncing: true }),
    ).toMatchObject({ kind: 'synced' });
  });

  it('still mentions waiting cafe files when signed out with nothing to send', () => {
    expect(summary([], 'signed_out', { heldCount: 1 })).toMatchObject({ kind: 'signed_out' });
  });
});

describe('files a cyber cafe sent that this phone cannot open', () => {
  it('records each once, with its latest reason', () => {
    const once = withCloudHeld(EMPTY_VAULT_INDEX, CLOUD_A, 'pdf_unsupported');
    expect(once.cloudHeld).toEqual([{ id: CLOUD_A, reason: 'pdf_unsupported' }]);
    expect(withCloudHeld(once, CLOUD_A, 'pdf_unsupported')).toBe(once);
    expect(withCloudHeld(once, CLOUD_A, 'pdf_locked').cloudHeld).toEqual([
      { id: CLOUD_A, reason: 'pdf_locked' },
    ]);
  });

  it('is not downloaded again while held', () => {
    const listed = [
      { id: CLOUD_A, status: 'ready' as const, addedByCentre: 'Demo Centre' },
      { id: CLOUD_B, status: 'ready' as const, addedByCentre: 'Demo Centre' },
    ];
    const held = withCloudHeld(EMPTY_VAULT_INDEX, CLOUD_A, 'pdf_too_long');
    expect(planPulls(held, listed).map((document) => document.id)).toEqual([CLOUD_B]);
  });

  it('forgets files the server no longer lists, and retries PDFs once the phone can open them', () => {
    const held = withCloudHeld(
      withCloudHeld(EMPTY_VAULT_INDEX, CLOUD_A, 'pdf_unsupported'),
      CLOUD_B,
      'pdf_locked',
    );
    expect(withCloudHeldPruned(held, { listed: new Set([CLOUD_A, CLOUD_B]) })).toBe(held);
    expect(withCloudHeldPruned(held, { listed: new Set([CLOUD_B]) }).cloudHeld).toEqual([
      { id: CLOUD_B, reason: 'pdf_locked' },
    ]);
    expect(
      withCloudHeldPruned(held, { listed: new Set([CLOUD_A, CLOUD_B]), pdfAvailable: true })
        .cloudHeld,
    ).toEqual([{ id: CLOUD_B, reason: 'pdf_locked' }]);
  });

  it('lets Try again attempt every file once more', () => {
    const held = withCloudHeld(EMPTY_VAULT_INDEX, CLOUD_A, 'pdf_locked');
    const retried = withCloudHeldPruned(held, { retry: true });
    expect(retried).not.toHaveProperty('cloudHeld');
    expect(withCloudHeldPruned(EMPTY_VAULT_INDEX, { retry: true })).toBe(EMPTY_VAULT_INDEX);
  });

  it('survives a save and reload, and goes when the vault is detached from the cloud', () => {
    const held = withCloudHeld(EMPTY_VAULT_INDEX, CLOUD_A, 'pdf_unreadable');
    expect(parseVaultIndex(serialiseVaultIndex(held))).toEqual(held);
    expect(withCloudDetached(held)).not.toHaveProperty('cloudHeld');
  });

  it('rejects an index whose held entry is not a known reason', () => {
    const raw = JSON.stringify({
      ...EMPTY_VAULT_INDEX,
      cloudHeld: [{ id: CLOUD_A, reason: 'something_else' }],
    });
    expect(parseVaultIndex(raw)).toBeNull();
  });
});

describe('sync state store', () => {
  afterEach(() => resetSyncState());

  it('starts unsure, so no screen offers sharing before the first check', () => {
    expect(syncState()).toEqual(INITIAL_SYNC_STATE);
    expect(syncState().checking).toBe(true);
  });

  it('tells listeners about real changes only', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeSyncState(listener);
    updateSyncState({ readiness: 'ready', checking: false });
    updateSyncState({ readiness: 'ready', checking: false });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(syncState()).toMatchObject({ readiness: 'ready', checking: false });

    unsubscribe();
    updateSyncState({ syncing: true });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('keeps going when one listener throws', () => {
    const good = vi.fn();
    const stops = [
      subscribeSyncState(() => {
        throw new Error('listener failed');
      }),
      subscribeSyncState(good),
    ];
    updateSyncState({ syncing: true });
    expect(good).toHaveBeenCalledTimes(1);
    for (const stop of stops) stop();
  });
});
