/**
 * The vault's documents for a checklist screen, read again each time it comes into view and
 * whenever the index is written while it is showing (a file a cyber cafe sent arriving). Null
 * while loading; `failed` when the vault cannot be read, so it never looks merely empty.
 *
 * Only the documents of the person picked on Home or the Vault tab (`lib/family`): Papa's
 * checklist ticks Papa's Aadhaar, not the citizen's.
 */

import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

import { useVaultRefresh } from '../cloud/use-vault-refresh';
import { useActiveMemberChoice } from '../family/active-member';
import { documentsOf, resolveMember } from '../family/family';
import type { VaultDocument } from '../vault/vault-index';
import { membersOf } from '../vault/vault-index';
import { readVaultIndex } from '../vault/vault-storage';

export type VaultDocumentsState = {
  readonly documents: readonly VaultDocument[] | null;
  readonly failed: boolean;
  /** When they were read; expiry is judged against it. */
  readonly now: Date;
};

export function useVaultDocuments(): VaultDocumentsState {
  const choice = useActiveMemberChoice();
  const [state, setState] = useState<VaultDocumentsState>(() => ({
    documents: null,
    failed: false,
    now: new Date(),
  }));

  /** Drops the result of a read that a newer one has overtaken, or one after leaving. */
  const latest = useRef(0);
  const load = useCallback(() => {
    const ticket = ++latest.current;
    readVaultIndex().then(
      (index) => {
        const owner = resolveMember(membersOf(index), choice);
        const documents = documentsOf(index.documents, owner);
        if (ticket === latest.current) setState({ documents, failed: false, now: new Date() });
      },
      () => {
        if (ticket === latest.current) setState({ documents: null, failed: true, now: new Date() });
      },
    );
  }, [choice]);

  useFocusEffect(
    useCallback(() => {
      load();
      return () => {
        latest.current += 1;
      };
    }, [load]),
  );
  useVaultRefresh(load);
  return state;
}
