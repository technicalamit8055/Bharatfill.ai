'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { cn } from '@assistigo/ui';
import { useTranslations } from '@/lib/i18n/client';
import type { AppSyncState } from '@/lib/supabase/database.types';
import { FromAppIcon } from '../icons';

const TONE: Record<AppSyncState, string> = {
  synced: 'text-emerald-700',
  pending: 'text-slate-500',
  failed: 'text-amber-700',
  removed: 'text-slate-500',
};

/**
 * Whether a file this centre added reached the customer's BharatDoc app (migration 0054): in the
 * app, on its way, not there yet (with Retry), or taken out of the app by the customer. Shown
 * only for a customer who uses the app. The server also retries on its own, so Retry is for an
 * operator who does not want to wait.
 */
export function AppSyncBadge({ documentId, state }: { documentId: string; state: AppSyncState }) {
  const t = useTranslations();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [stillFailing, setStillFailing] = useState(false);

  async function retry() {
    setBusy(true);
    setStillFailing(false);
    try {
      const response = await fetch(`/api/documents/${documentId}/app-sync`, { method: 'POST' });
      const json = (await response.json().catch(() => null)) as {
        data?: { appCopy: string | null };
      } | null;
      if (!response.ok || json?.data?.appCopy !== 'added') setStillFailing(true);
      router.refresh();
    } catch {
      setStillFailing(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className={cn('mt-0.5 flex flex-wrap items-center gap-1 text-xs', TONE[state])}>
      <FromAppIcon className="h-3.5 w-3.5" />
      <span>{t(`documents.appSync.${state}`)}</span>
      {state === 'failed' ? (
        <button
          type="button"
          onClick={() => void retry()}
          disabled={busy}
          className="font-medium text-brand-700 underline-offset-2 hover:underline disabled:opacity-60"
        >
          {busy ? t('documents.appSync.retrying') : t('documents.appSync.retry')}
        </button>
      ) : null}
      {stillFailing ? (
        <span role="status" className="text-amber-700">
          {t('documents.appSync.stillFailing')}
        </span>
      ) : null}
    </span>
  );
}
