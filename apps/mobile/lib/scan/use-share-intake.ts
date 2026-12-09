/**
 * Watches for "Share → Bharatfill" (`share-intake.ts`) and opens Upload with the shared files.
 * Mounted by the tab shell, so a share that launches the app waits until onboarding is over,
 * and one that arrives while the app is open is seen at once.
 *
 * Nothing happens while the app is locked: the share waits until the citizen unlocks. A scan or
 * upload already in progress is not thrown away silently: the citizen is asked whether to
 * discard it for the shared files, or keep it and drop the share (nothing of it was copied).
 */

import { useRouter } from 'expo-router';
import { Share2 } from 'lucide-react-native';
import { useCallback, useEffect, useRef } from 'react';

import { showDialog } from '../dialog/dialog-store';
import { useTranslation } from '../i18n/I18nProvider';
import { useAppLock } from '../security/app-lock-store';
import { discardSession, getSession } from './capture-session';
import {
  addShareListener,
  claimPendingShare,
  discardPendingShare,
  hasPendingShare,
} from './share-intake';

export function useShareIntake(): void {
  const router = useRouter();
  const { t } = useTranslation();
  const { phase } = useAppLock();
  const unlocked = phase === 'unlocked';
  /** A dialog about this share is open: a second event must not stack another. */
  const asking = useRef(false);

  const open = useCallback(() => {
    claimPendingShare();
    // Close the camera, review or any screen above the tabs, then upload the shared files.
    if (router.canDismiss()) router.dismissAll();
    router.push({ pathname: '/import', params: { shared: '1' } });
  }, [router]);

  const handle = useCallback(() => {
    if (!unlocked || asking.current || !hasPendingShare()) return;
    if (getSession().pages.length === 0) {
      open();
      return;
    }
    asking.current = true;
    showDialog(
      t('shareIntake.busyTitle'),
      t('shareIntake.busyBody'),
      [
        {
          text: t('shareIntake.keep'),
          style: 'cancel',
          onPress: () => {
            asking.current = false;
            discardPendingShare();
          },
        },
        {
          text: t('shareIntake.replace'),
          style: 'destructive',
          onPress: () => {
            asking.current = false;
            discardSession();
            open();
          },
        },
      ],
      { icon: Share2 },
    );
  }, [open, t, unlocked]);

  // At launch, and again once the app is unlocked.
  useEffect(() => {
    handle();
  }, [handle]);

  useEffect(() => {
    const subscription = addShareListener(handle);
    return () => subscription.remove();
  }, [handle]);
}
