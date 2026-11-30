/**
 * What Stop, Trust / Renew and Lock / Unlock do on a centre's access (migrations 0042, 0046),
 * for the Centre access screen and the Connect tab: each asks first, calls the server, reloads
 * and says how it went. Only the centre's name is shown; nothing is logged.
 */

import { BadgeCheck, Lock, ShieldOff, Unlock } from 'lucide-react-native';
import { useCallback, useState } from 'react';

import { MAX_TRUSTED_CENTRES } from '../access/centre-access';
import { showDialog } from '../dialog/dialog-store';
import { useTranslation } from '../i18n/I18nProvider';
import type { CentreAccess, CentreProfile } from './citizen-api';
import { citizenApi } from './session';

/** The session or saved centre an action is running on. */
export type CentreAccessBusy =
  | { readonly grantId: string; readonly action: 'stop' | 'trust' }
  | { readonly customerId: string; readonly action: 'lock' | 'unlock' };

export function useCentreAccessActions(refresh: () => void): {
  readonly busy: CentreAccessBusy | null;
  readonly stop: (session: CentreAccess) => void;
  readonly trust: (session: CentreAccess) => void;
  readonly changeLock: (centre: CentreProfile, action: 'lock' | 'unlock') => void;
} {
  const { t } = useTranslation();
  const [busy, setBusy] = useState<CentreAccessBusy | null>(null);

  const failed = useCallback(
    (messageKey: string) => {
      showDialog(
        t('common.errorTitle'),
        t(messageKey, { max: MAX_TRUSTED_CENTRES }),
        [{ text: t('common.ok') }],
        { tone: 'warning' },
      );
    },
    [t],
  );

  const stop = useCallback(
    (session: CentreAccess) => {
      const centre = session.centreName || t('centreAccess.unknownCentre');
      showDialog(
        t('centreAccess.stopConfirmTitle'),
        t('centreAccess.stopConfirmBody', { centre }),
        [
          { text: t('common.cancel'), style: 'cancel' },
          {
            text: t('centreAccess.stop'),
            style: 'destructive',
            onPress: () => {
              void (async () => {
                const api = citizenApi();
                if (!api) return;
                setBusy({ grantId: session.grantId, action: 'stop' });
                const result = await api.stopCentreAccess(session.grantId);
                setBusy(null);
                refresh();
                if (!result.ok) {
                  failed(result.error.messageKey);
                  return;
                }
                showDialog(
                  t('centreAccess.stoppedTitle'),
                  t('centreAccess.stoppedBody', { centre }),
                  [{ text: t('common.ok') }],
                  { tone: 'success', icon: ShieldOff },
                );
              })();
            },
          },
        ],
        { tone: 'danger' },
      );
    },
    [failed, refresh, t],
  );

  const trust = useCallback(
    (session: CentreAccess) => {
      const centre = session.centreName || t('centreAccess.unknownCentre');
      const renewing = session.trusted;
      showDialog(
        t(renewing ? 'centreAccess.renewConfirmTitle' : 'centreAccess.trustConfirmTitle'),
        t('centreAccess.trustConfirmBody', { centre }),
        [
          { text: t('common.cancel'), style: 'cancel' },
          {
            text: t(renewing ? 'centreAccess.renew' : 'centreAccess.trust'),
            onPress: () => {
              void (async () => {
                const api = citizenApi();
                if (!api) return;
                setBusy({ grantId: session.grantId, action: 'trust' });
                const result = await api.trustCentreAccess(session.grantId);
                setBusy(null);
                refresh();
                if (!result.ok) {
                  failed(result.error.messageKey);
                  return;
                }
                showDialog(
                  t('centreAccess.trustedTitle'),
                  t('centreAccess.trustedBody', { centre }),
                  [{ text: t('common.ok') }],
                  { tone: 'success', icon: BadgeCheck },
                );
              })();
            },
          },
        ],
        { tone: 'brand' },
      );
    },
    [failed, refresh, t],
  );

  const changeLock = useCallback(
    (centre: CentreProfile, action: 'lock' | 'unlock') => {
      const name = centre.centreName || t('centreAccess.unknownCentre');
      const locking = action === 'lock';
      showDialog(
        t(locking ? 'centreAccess.lockConfirmTitle' : 'centreAccess.unlockConfirmTitle'),
        t(locking ? 'centreAccess.lockConfirmBody' : 'centreAccess.unlockConfirmBody', {
          centre: name,
        }),
        [
          { text: t('common.cancel'), style: 'cancel' },
          {
            text: t(locking ? 'centreAccess.lock' : 'centreAccess.unlock'),
            style: locking ? 'destructive' : 'default',
            onPress: () => {
              void (async () => {
                const api = citizenApi();
                if (!api) return;
                setBusy({ customerId: centre.customerId, action });
                const result = locking
                  ? await api.lockCentreProfile(centre.customerId)
                  : await api.unlockCentreProfile(centre.customerId);
                setBusy(null);
                refresh();
                if (!result.ok) {
                  failed(result.error.messageKey);
                  return;
                }
                showDialog(
                  t(locking ? 'centreAccess.lockedTitle' : 'centreAccess.unlockedTitle'),
                  t(locking ? 'centreAccess.lockedBody' : 'centreAccess.unlockedBody', {
                    centre: name,
                  }),
                  [{ text: t('common.ok') }],
                  { tone: 'success', icon: locking ? Lock : Unlock },
                );
              })();
            },
          },
        ],
        { tone: locking ? 'danger' : 'brand' },
      );
    },
    [failed, refresh, t],
  );

  return { busy, stop, trust, changeLock };
}
