/**
 * Safe Share route (`/safe-share?id=`) — opened from Document Details → More. Shares a copy of a
 * vault document stamped with what it is for ("Only for SIM card · 03-12-2026"), with the
 * Aadhaar number or VID optionally covered except its last four digits. The rules and layout are
 * `lib/vault/safe-share.ts`; the drawing is `lib/vault/safe-share-render.ts`; the screen is
 * `components/safe-share/SafeShareScreen.tsx`.
 *
 * The route decrypts the document's pages into memory for the preview, reads them with the
 * phone's text reader to find numbers, and on Share makes the copy and opens the share sheet.
 * Nothing is stored, uploaded or logged: the purpose the citizen types lives in this screen's
 * state only.
 */

import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { z } from 'zod';

import {
  type PreviewPage,
  type SafeShareCovers,
  SafeShareScreen,
} from '../components/safe-share/SafeShareScreen';
import { showDialog } from '../lib/dialog/dialog-store';
import { useTranslation } from '../lib/i18n/I18nProvider';
import { isCancellation } from '../lib/vault/document-details';
import { ExportUnavailableError, pageBase64 } from '../lib/vault/document-export';
import {
  cleanPurposeText,
  type NumberCover,
  pictureSize,
  type SafeSharePurpose,
  stampDate,
} from '../lib/vault/safe-share';
import {
  buildSafeShare,
  findDocumentCovers,
  isSafeShareAvailable,
  shareSafeCopy,
} from '../lib/vault/safe-share-render';
import { decodeBase64 } from '../lib/vault/scan-pdf';
import type { VaultDocument } from '../lib/vault/vault-index';
import { readVaultIndex } from '../lib/vault/vault-storage';

const idSchema = z.string().uuid();

type Load =
  | { readonly status: 'loading' | 'notFound' | 'unavailable' }
  | { readonly status: 'ready'; readonly document: VaultDocument };

export default function SafeShareRoute() {
  const router = useRouter();
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ id?: string }>();
  const parsedId = idSchema.safeParse(params.id);
  const documentId = parsedId.success ? parsedId.data : null;

  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [covers, setCovers] = useState<SafeShareCovers>({ status: 'searching' });
  const [purpose, setPurpose] = useState<SafeSharePurpose | null>(null);
  const [customText, setCustomText] = useState('');
  const [hideNumbers, setHideNumbers] = useState(true);
  const [pageIndex, setPageIndex] = useState(0);
  const [preview, setPreview] = useState<PreviewPage | null>(null);
  const [busy, setBusy] = useState(false);
  const today = useMemo(() => new Date(), []);
  /** Pages decrypted for the preview, by index: in memory while the screen is open. */
  const previews = useRef(new Map<number, PreviewPage>());
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      previews.current.clear();
    };
  }, []);

  // The document, and the numbers on its pages.
  useEffect(() => {
    if (!documentId) {
      setLoad({ status: 'notFound' });
      return;
    }
    if (!isSafeShareAvailable()) {
      setLoad({ status: 'unavailable' });
      return;
    }
    let cancelled = false;
    void (async () => {
      let document: VaultDocument | undefined;
      try {
        document = (await readVaultIndex()).documents.find((each) => each.id === documentId);
      } catch {
        document = undefined;
      }
      if (cancelled) return;
      if (!document) {
        setLoad({ status: 'notFound' });
        return;
      }
      setLoad({ status: 'ready', document });
      let found: NumberCover[][] | null;
      try {
        found = await findDocumentCovers(document);
      } catch {
        found = null;
      }
      if (!cancelled) setCovers(found ? { status: 'found', pages: found } : { status: 'cannotRead' });
    })();
    return () => {
      cancelled = true;
    };
  }, [documentId]);

  // The page on show in the preview, decrypted on first view.
  useEffect(() => {
    if (load.status !== 'ready') return;
    const cached = previews.current.get(pageIndex);
    if (cached) {
      setPreview(cached);
      return;
    }
    setPreview(null);
    let cancelled = false;
    void (async () => {
      try {
        const page = load.document.pages[pageIndex];
        const base64 = await pageBase64(load.document, pageIndex);
        const size = pictureSize(decodeBase64(base64));
        if (!page || !size || cancelled) return;
        const shown: PreviewPage = { uri: `data:${page.mimeType};base64,${base64}`, ...size };
        previews.current.set(pageIndex, shown);
        if (!cancelled) setPreview(shown);
      } catch {
        // The preview stays empty; Share reports a page that cannot be read.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [load, pageIndex]);

  const purposeText =
    purpose === null
      ? null
      : purpose === 'custom'
        ? cleanPurposeText(customText) || null
        : t(`safeShare.purposes.${purpose}.stamp`);
  const stamp = purposeText
    ? t('safeShare.stamp', { purpose: purposeText, date: stampDate(today) })
    : null;

  const back = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace('/(tabs)/vault');
  }, [router]);

  const share = useCallback(async () => {
    if (load.status !== 'ready' || !stamp || busy || covers.status === 'searching') return;
    const pageCovers =
      hideNumbers && covers.status === 'found' ? covers.pages : load.document.pages.map(() => []);
    setBusy(true);
    try {
      const copy = await buildSafeShare(load.document, stamp, t('safeShare.band'), pageCovers);
      if (!mounted.current) return;
      setBusy(false);
      await shareSafeCopy(copy, load.document.title ?? t('safeShare.title'), t('safeShare.title'));
    } catch (error) {
      if (isCancellation(error)) return;
      showDialog(
        t('safeShare.errors.title'),
        t(error instanceof ExportUnavailableError ? 'safeShare.errors.unavailable' : 'safeShare.errors.body'),
        [{ text: t('common.ok') }],
        { tone: 'danger' },
      );
    } finally {
      if (mounted.current) setBusy(false);
    }
  }, [busy, covers, hideNumbers, load, stamp, t]);

  return (
    <SafeShareScreen
      status={load.status}
      documentType={load.status === 'ready' ? (load.document.documentType ?? null) : null}
      pageCount={load.status === 'ready' ? load.document.pages.length : 0}
      pageIndex={pageIndex}
      preview={preview}
      covers={covers}
      purpose={purpose}
      customText={customText}
      stamp={stamp}
      hideNumbers={hideNumbers}
      busy={busy}
      onBack={back}
      onChoosePurpose={setPurpose}
      onChangeCustomText={setCustomText}
      onToggleHideNumbers={setHideNumbers}
      onChangePage={setPageIndex}
      onShare={() => void share()}
    />
  );
}
