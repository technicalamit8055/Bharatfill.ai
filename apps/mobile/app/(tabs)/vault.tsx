/**
 * Vault tab route. The screen lives in `components/vault/VaultScreen.tsx`; this route reads the
 * encrypted on-device vault, turns its documents into list items, and owns what opening,
 * starring, deleting and the menus do.
 *
 * The vault is re-read every time the tab comes into focus, so a document saved from the
 * scanner shows up straight away, and again whenever the index is written while the tab is in
 * view (`useVaultRefresh`), so a file a cyber cafe sends, or an upload finishing, shows up
 * without switching screens. Each card says whether it is backed up; the banner above says how
 * syncing is going as a whole and offers Sign in or Try again; pulling down syncs now. Documents carry the name, type, folder and tags chosen on the
 * Save Document screen; ones saved before it existed are listed as "Scanned document" /
 * "Imported document" without a folder. Thumbnails are decrypted into memory only, one row at
 * a time.
 *
 * Development builds show the mockup's sample documents while the phone's vault is empty
 * (`components/vault/demo.tsx`); starring or deleting those only changes what is on screen.
 */

import { useFocusEffect, useIsFocused, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { FileUp, Files, ScanLine, Star, StarOff, Trash2 } from 'lucide-react-native';
import { useCallback, useMemo, useRef, useState } from 'react';

import { showActionSheet, showDialog } from '../../lib/dialog/dialog-store';
import { DEMO_ID_PREFIX, demoVaultItems } from '../../components/vault/demo';
import { VaultScreen, type VaultScreenState } from '../../components/vault/VaultScreen';
import { requestVaultSync, retryVaultSync } from '../../lib/cloud/sync';
import { syncBadgeOf, type VaultSyncSummary, vaultSyncSummary } from '../../lib/cloud/sync-plan';
import { useSyncState } from '../../lib/cloud/sync-state';
import { useVaultRefresh } from '../../lib/cloud/use-vault-refresh';
import type { Translate } from '../../lib/i18n';
import { useTranslation } from '../../lib/i18n/I18nProvider';
import { documentTypeLabelKey } from '../../lib/vault/save-document';
import type { VaultDocument } from '../../lib/vault/vault-index';
import type { VaultItem } from '../../lib/vault/vault-screen';
import {
  deleteDocument,
  documentSizeBytes,
  readPageDataUri,
  readVaultIndex,
  setStarred,
} from '../../lib/vault/vault-storage';

function sizeOf(document: VaultDocument): number | null {
  try {
    return documentSizeBytes(document);
  } catch {
    return null;
  }
}

function toItem(document: VaultDocument, t: Translate): VaultItem {
  return {
    id: document.id,
    title: document.title ?? t(`vault.untitled.${document.source}`),
    category: document.category ?? null,
    tag: document.documentType
      ? t(documentTypeLabelKey(document.documentType))
      : t(`vault.source.${document.source}`),
    tags: document.tags ?? [],
    createdAt: new Date(document.createdAt),
    pageCount: document.pages.length,
    mimeType: document.pages[0]?.mimeType ?? 'image/jpeg',
    sizeBytes: sizeOf(document),
    starred: document.starred === true,
    thumbnail: { kind: 'vault' },
  };
}

function isDemo(item: VaultItem): boolean {
  return item.id.startsWith(DEMO_ID_PREFIX);
}

export default function VaultRoute() {
  const router = useRouter();
  const { t } = useTranslation();
  const isFocused = useIsFocused();

  const [state, setState] = useState<VaultScreenState>({ status: 'loading' });
  const [now, setNow] = useState(() => new Date());
  /** The vault documents behind the items on screen, for decrypting their thumbnails. */
  const documents = useRef<ReadonlyMap<string, VaultDocument>>(new Map());
  /** Drops the result of a read that a newer one has overtaken. */
  const latestLoad = useRef(0);
  /** The real documents and held cafe files as last read, for the sync marks and banner. */
  const [listed, setListed] = useState<{
    readonly documents: readonly VaultDocument[];
    readonly heldCount: number;
  }>({ documents: [], heldCount: 0 });
  const sync = useSyncState();
  const [syncBusy, setSyncBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const ticket = ++latestLoad.current;
    try {
      const index = await readVaultIndex();
      const found = index.documents;
      if (ticket !== latestLoad.current) return;

      const openedAt = new Date();
      documents.current = new Map(found.map((document) => [document.id, document]));
      setListed({ documents: found, heldCount: index.cloudHeld?.length ?? 0 });
      setNow(openedAt);
      setState({
        status: 'ready',
        items:
          __DEV__ && found.length === 0
            ? demoVaultItems(openedAt, t)
            : found.map((document) => toItem(document, t)),
      });
    } catch {
      if (ticket === latestLoad.current) setState({ status: 'error' });
    }
  }, [t]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );
  // Read again whenever the vault changes while the tab is showing: sync's writes included.
  const reload = useCallback(() => void load(), [load]);
  useVaultRefresh(reload);

  /** Cards with their sync marks, recomputed when sharing starts or stops working. */
  const shownState = useMemo<VaultScreenState>(() => {
    if (state.status !== 'ready' || sync.checking) return state;
    return {
      status: 'ready',
      items: state.items.map((item) => {
        const document = documents.current.get(item.id);
        return document ? { ...item, syncBadge: syncBadgeOf(document, sync.readiness) } : item;
      }),
    };
  }, [state, sync.checking, sync.readiness]);

  const syncSummary = useMemo(
    () =>
      sync.checking
        ? null
        : vaultSyncSummary({
            documents: listed.documents,
            heldCount: listed.heldCount,
            readiness: sync.readiness,
            syncing: sync.syncing,
          }),
    [listed, sync.checking, sync.readiness, sync.syncing],
  );

  const untitled = useCallback(
    (source: VaultDocument['source']) => t(`vault.untitled.${source}`),
    [t],
  );

  const syncAction = useCallback(
    (action: NonNullable<VaultSyncSummary['action']>) => {
      if (action === 'sign_in') {
        router.push('/(auth)/mobile-number');
        return;
      }
      if (action === 'unlock') {
        router.push('/(auth)/restore');
        return;
      }
      setSyncBusy(true);
      void retryVaultSync(untitled)
        .then(() => load())
        .finally(() => setSyncBusy(false));
    },
    [load, router, untitled],
  );

  const refresh = useCallback(() => {
    setRefreshing(true);
    void requestVaultSync(untitled)
      .then(() => load())
      .finally(() => setRefreshing(false));
  }, [load, untitled]);

  const retry = useCallback(() => {
    setState({ status: 'loading' });
    void load();
  }, [load]);

  const loadThumbnail = useCallback(async (documentId: string) => {
    const document = documents.current.get(documentId);
    if (!document) throw new RangeError('No such document.');
    return readPageDataUri(document, 0);
  }, []);

  const updateItems = useCallback((change: (items: readonly VaultItem[]) => VaultItem[]) => {
    setState((current) =>
      current.status === 'ready' ? { status: 'ready', items: change(current.items) } : current,
    );
  }, []);

  const toggleStar = useCallback(
    async (item: VaultItem) => {
      const starred = !item.starred;
      const mark = (value: boolean) =>
        updateItems((items) =>
          items.map((each) => (each.id === item.id ? { ...each, starred: value } : each)),
        );

      mark(starred);
      if (isDemo(item)) return;
      try {
        await setStarred(item.id, starred);
      } catch {
        mark(!starred);
        showDialog(t('common.errorTitle'), t('vault.starFailed'), [{ text: t('common.ok') }], {
          tone: 'danger',
        });
      }
    },
    [t, updateItems],
  );

  const remove = useCallback(
    async (item: VaultItem) => {
      if (isDemo(item)) {
        updateItems((items) => items.filter((each) => each.id !== item.id));
        return;
      }
      try {
        await deleteDocument(item.id);
      } catch {
        showDialog(t('common.errorTitle'), t('vault.deleteFailed'), [{ text: t('common.ok') }], {
          tone: 'danger',
        });
      }
      await load();
    },
    [load, t, updateItems],
  );

  const confirmDelete = useCallback(
    (item: VaultItem) => {
      showDialog(
        t('vault.actions.deleteTitle'),
        t('vault.actions.deleteBody', { title: item.title }),
        [
          { text: t('vault.actions.cancel'), style: 'cancel' },
          {
            text: t('vault.actions.delete'),
            style: 'destructive',
            onPress: () => void remove(item),
          },
        ],
        { icon: Trash2 },
      );
    },
    [remove, t],
  );

  const documentActions = useCallback(
    (item: VaultItem) => {
      showActionSheet({
        title: item.title,
        cancelLabel: t('vault.actions.cancel'),
        actions: [
          {
            key: 'star',
            label: t(item.starred ? 'vault.actions.unstar' : 'vault.actions.star'),
            icon: item.starred ? StarOff : Star,
            onPress: () => void toggleStar(item),
          },
          {
            key: 'delete',
            label: t('vault.actions.delete'),
            icon: Trash2,
            destructive: true,
            onPress: () => confirmDelete(item),
          },
        ],
      });
    },
    [confirmDelete, t, toggleStar],
  );

  const open = useCallback(
    (item: VaultItem) => {
      router.push({ pathname: '/document-details', params: { id: item.id } });
    },
    [router],
  );

  const scan = useCallback(
    (mode: 'single' | 'multi' = 'single') => {
      router.push({ pathname: '/scanner', params: { mode } });
    },
    [router],
  );

  const upload = useCallback(() => {
    router.push('/import');
  }, [router]);

  const more = useCallback(() => {
    showActionSheet({
      title: t('vault.more'),
      cancelLabel: t('vault.actions.cancel'),
      actions: [
        {
          key: 'scan',
          label: t('vault.actions.scan'),
          description: t('vault.actions.scanHint'),
          icon: ScanLine,
          onPress: () => scan('single'),
        },
        {
          key: 'scan-multi',
          label: t('vault.actions.scanMulti'),
          description: t('vault.actions.scanMultiHint'),
          icon: Files,
          onPress: () => scan('multi'),
        },
        {
          key: 'upload',
          label: t('vault.actions.upload'),
          description: t('vault.actions.uploadHint'),
          icon: FileUp,
          onPress: upload,
        },
      ],
    });
  }, [scan, t, upload]);

  return (
    <>
      {/* The vault is light-only artwork; claim the status bar only while this tab is showing. */}
      {isFocused ? <StatusBar style="dark" /> : null}
      <VaultScreen
        state={shownState}
        now={now}
        loadThumbnail={loadThumbnail}
        onOpenDocument={open}
        onToggleStar={(item) => void toggleStar(item)}
        onDocumentActions={documentActions}
        onMore={more}
        onScan={() => scan('single')}
        onUpload={upload}
        onRetry={retry}
        syncSummary={syncSummary}
        syncBusy={syncBusy}
        onSyncAction={syncAction}
        refreshing={refreshing}
        onRefresh={refresh}
      />
    </>
  );
}
