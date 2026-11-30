/**
 * The inbox's data, for the inbox screen and Home's bell. The vault, the follows and the
 * catalogue are on the phone; centre access is asked of the server while `active`, and only
 * kept in memory. Offline builds and signed-out phones make no call for it.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';

import type { ProfileRequest } from '../cloud/citizen-api';
import { citizenApi, currentSession } from '../cloud/session';
import { useCentreAccess } from '../cloud/use-centre-access';
import { useVaultDocuments } from '../checklist/use-vault-documents';
import { useOpportunities } from '../opportunities/use-opportunities';
import { buildInbox, type InboxItem, unreadIds } from './inbox';

export type InboxData = {
  readonly items: readonly InboxItem[];
  readonly unread: ReadonlySet<string>;
  /** False until the on-phone sources have been read. */
  readonly ready: boolean;
  readonly vaultFailed: boolean;
  /** `error`: centre activity is missing from the list, not absent. */
  readonly access: 'loading' | 'signed_out' | 'error' | 'ready';
  readonly refresh: () => void;
};

export function useInbox(options: { readonly active: boolean }): InboxData {
  const { documents, failed, now } = useVaultDocuments();
  const { record, schemes, failed: recordFailed } = useOpportunities();
  const { state: access, refresh: refreshAccess } = useCentreAccess({ active: options.active });
  const [requests, setRequests] = useState<readonly ProfileRequest[]>([]);

  // Waiting requests also pop up on their own (`ProfileRequestHost`); read here whenever the
  // access list is, rather than on a second timer.
  useEffect(() => {
    if (access.status !== 'ready') {
      if (access.status === 'signed_out') setRequests([]);
      return;
    }
    let cancelled = false;
    void (async () => {
      const api = citizenApi();
      if (!api || !(await currentSession())) return;
      const result = await api.listProfileRequests();
      if (!cancelled && result.ok) setRequests(result.value);
    })().catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [access]);

  const items = useMemo(
    () =>
      buildInbox(
        {
          documents: documents ?? [],
          sessions: access.status === 'ready' ? access.sessions : [],
          requests,
          follows: record?.follows ?? [],
          schemes,
        },
        // Access arrives after the vault was read, so judge it against the current time.
        new Date(Math.max(now.getTime(), Date.now())),
      ),
    [access, documents, now, record, requests, schemes],
  );
  const unread = useMemo(
    () => (record ? unreadIds(items, record.seen) : new Set<string>()),
    [items, record],
  );

  const refresh = useCallback(() => refreshAccess(), [refreshAccess]);

  return {
    items,
    unread,
    ready: (documents !== null || failed) && (record !== null || recordFailed),
    vaultFailed: failed,
    access: access.status,
    refresh,
  };
}
