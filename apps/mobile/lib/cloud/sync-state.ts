/**
 * What the screens know about cloud sync right now: whether documents can reach a cyber cafe
 * from this phone (`readiness`), whether a sync is running, and when the last one ended.
 *
 * Written by `sync.ts` (each run) and by `checkCloudReadiness` (a quick on-phone check when a
 * screen opens); read with `useSyncState`. Memory only — nothing here is stored or sent, and it
 * holds no document, title or account detail.
 */

import { useSyncExternalStore } from 'react';

import type { CloudReadiness, SyncOutcome } from './sync-plan';

export type SyncState = {
  readonly readiness: CloudReadiness;
  /** True until the first check this session has finished: readiness is a guess. */
  readonly checking: boolean;
  readonly syncing: boolean;
  readonly lastOutcome: SyncOutcome | null;
  /** `Date.now()` when the last run ended, or null. */
  readonly lastFinishedAt: number | null;
  /** The account's backup setting as the last run saw it; null before one this session. */
  readonly cloudEnabled: boolean | null;
};

export const INITIAL_SYNC_STATE: SyncState = {
  readiness: 'signed_out',
  checking: true,
  syncing: false,
  lastOutcome: null,
  lastFinishedAt: null,
  cloudEnabled: null,
};

let state: SyncState = INITIAL_SYNC_STATE;
const listeners = new Set<() => void>();

export function syncState(): SyncState {
  return state;
}

/** Applies a change; listeners hear only real changes. */
export function updateSyncState(change: Partial<SyncState>): void {
  const next = { ...state, ...change };
  const keys = Object.keys(next) as (keyof SyncState)[];
  if (keys.every((key) => next[key] === state[key])) return;
  state = next;
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // One screen's failure is its own.
    }
  }
}

export function subscribeSyncState(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** For tests: back to a fresh session. */
export function resetSyncState(): void {
  state = INITIAL_SYNC_STATE;
}

export function useSyncState(): SyncState {
  return useSyncExternalStore(subscribeSyncState, syncState, syncState);
}
