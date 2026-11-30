/**
 * Keeps a screen that shows the vault (Vault, Home, the checklist) current while it is in view:
 * it reads the vault again whenever the index is written — a file a cyber cafe sent arriving, an
 * upload finishing, a status changing — without the citizen switching screens or restarting.
 *
 * Coming into view it also re-checks whether sharing can work (on the phone, no network) and
 * syncs if the last sync is more than `FOCUS_STALE_MS` old, so a file sent a moment ago shows
 * up straight away rather than at the next poll.
 */

import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';

import { onVaultUpdated } from '../vault/vault-storage';
import { checkCloudReadiness, syncIfStale } from './sync';

/** Lets a burst of writes (one per synced document) become one read. */
const SETTLE_MS = 300;
/** A screen coming into view syncs if the last sync ended longer ago than this. */
export const FOCUS_STALE_MS = 20_000;

export function useVaultRefresh(reload: () => void): void {
  useFocusEffect(
    useCallback(() => {
      let timer: ReturnType<typeof setTimeout> | null = null;
      const unsubscribe = onVaultUpdated(() => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(reload, SETTLE_MS);
      });
      checkCloudReadiness().catch(() => undefined);
      syncIfStale(FOCUS_STALE_MS);
      return () => {
        if (timer) clearTimeout(timer);
        unsubscribe();
      };
    }, [reload]),
  );
}
