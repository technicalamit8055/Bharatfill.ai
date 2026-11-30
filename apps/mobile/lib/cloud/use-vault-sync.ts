/**
 * Keeps the cloud vault following the phone's vault (docs/VAULT_BRIDGE_DESIGN.md §3.2): a sync
 * runs when the app shell mounts, whenever the app comes back to the foreground, shortly after
 * the citizen changes a document, and every `POLL_MS` while the app is open — so a file a cyber
 * cafe sends arrives while the citizen is looking, without a restart. Mounted once, in the tab
 * shell.
 *
 * Offline builds make no call; `requestVaultSync` also returns at once before sign-up, so it is
 * safe to mount unconditionally. Either way the screens learn whether sharing can work.
 */

import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

import { useTranslation } from '../i18n/I18nProvider';
import type { DocumentSource } from '../vault/vault-index';
import { onVaultChanged } from '../vault/vault-storage';
import { cloudConfig } from './config';
import { checkCloudReadiness, requestVaultSync } from './sync';

/** Lets a burst of edits (rename, then move, then tag) become one sync. */
const SETTLE_MS = 1500;
/** How often to look for files a cyber cafe sent while the app is open. */
export const POLL_MS = 60_000;

export function useVaultSync(): void {
  const { t } = useTranslation();
  // Read at run time, so a language switch names untitled documents in the new language.
  const untitled = useRef((source: DocumentSource) => t(`vault.untitled.${source}`));
  untitled.current = (source: DocumentSource) => t(`vault.untitled.${source}`);

  useEffect(() => {
    checkCloudReadiness().catch(() => undefined);
    if (!cloudConfig()) return;

    let timer: ReturnType<typeof setTimeout> | null = null;
    let poll: ReturnType<typeof setInterval> | null = null;
    const run = () => void requestVaultSync((source) => untitled.current(source));
    const runSoon = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(run, SETTLE_MS);
    };
    const startPolling = () => {
      if (poll) clearInterval(poll);
      poll = setInterval(run, POLL_MS);
    };
    const stopPolling = () => {
      if (poll) clearInterval(poll);
      poll = null;
    };

    run();
    if (AppState.currentState === 'active') startPolling();
    const unsubscribe = onVaultChanged(runSoon);
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        run();
        startPolling();
      } else {
        stopPolling();
      }
    });

    return () => {
      if (timer) clearTimeout(timer);
      stopPolling();
      unsubscribe();
      appState.remove();
    };
  }, []);
}
