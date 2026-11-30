'use client';

import { Alert } from '@assistigo/ui';
import { useTranslations } from '@/lib/i18n/client';
import type { AppCopy } from '@/lib/document-sync/app-copy';

export type { AppCopy };

const MESSAGE: Record<AppCopy, string> = {
  added: 'documents.appCopy.added',
  failed: 'documents.appCopy.failed',
  not_added: 'documents.appCopy.notAdded',
};

/** Whether a file uploaded for a BharatDoc app customer also reached their app (0047, 0054). */
export function AppCopyAlert({ appCopy }: { appCopy: AppCopy }) {
  const t = useTranslations();
  return (
    <Alert tone={appCopy === 'added' ? 'success' : 'warning'}>{t(MESSAGE[appCopy])}</Alert>
  );
}
