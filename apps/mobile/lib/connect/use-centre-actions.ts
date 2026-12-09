/**
 * What a centre's buttons do, shared by Nearby CSC Centers and a centre's details.
 *
 * - Directions opens Google Maps with the centre as the destination.
 * - Call asks first, then opens the phone's dialler with the listed number; the app never
 *   dials by itself.
 * - A service shows what the centre can help with and what to bring.
 * - Notify me schedules one local notification for the centre's next opening (no server).
 * - Connect explains the friction-free flow (spec §3 Feature 3): tell the operator your mobile
 *   number and approve the request that appears on this phone. Nothing is shared from here; it
 *   links to Cyber cafe access and the vault, where Safe Share sends one document on purpose.
 */

import { useRouter } from 'expo-router';
import { BellRing, Phone, UsersRound } from 'lucide-react-native';
import { useCallback, useMemo } from 'react';
import { Linking } from 'react-native';

import { type DialogButton, showDialog } from '../dialog/dialog-store';
import { useTranslation } from '../i18n/I18nProvider';
import {
  ensureReminderPermission,
  RemindersUnavailableError,
  scheduleCentreNotification,
} from '../vault/expiry-reminders';
import { alertTimeLabel, centreAlertId, dialUrl, directionsUrl } from './centre-actions';
import type { CscOffering, NearbyCentre } from './connect-screen';
import { nextOpening } from './opening-hours';

export type CentreActions = {
  readonly directions: (centre: NearbyCentre) => void;
  readonly call: (centre: NearbyCentre) => void;
  readonly service: (offering: CscOffering) => void;
  readonly notify: (centre: NearbyCentre) => void;
  readonly connect: (centre: NearbyCentre) => void;
  readonly openSettings: () => void;
};

export function useCentreActions(): CentreActions {
  const router = useRouter();
  const { t } = useTranslation();

  const ok = useMemo((): [DialogButton] => [{ text: t('common.ok') }], [t]);

  const failed = useCallback(
    (bodyKey: string) => {
      showDialog(t('common.errorTitle'), t(bodyKey), ok, { tone: 'danger' });
    },
    [ok, t],
  );

  const directions = useCallback(
    (centre: NearbyCentre) => {
      Linking.openURL(directionsUrl(centre)).catch(() => failed('connect.links.mapsFailed'));
    },
    [failed],
  );

  const call = useCallback(
    (centre: NearbyCentre) => {
      const url = dialUrl(centre.phone);
      if (!url || !centre.phone) {
        showDialog(t('connect.links.noPhoneTitle'), t('connect.links.noPhoneBody'), ok, {
          tone: 'brand',
        });
        return;
      }
      showDialog(
        t('connect.links.callTitle', { name: centre.name }),
        t('connect.links.callBody', { phone: centre.phone }),
        [
          { text: t('common.cancel'), style: 'cancel' },
          {
            text: t('connect.links.callConfirm'),
            onPress: () => {
              Linking.openURL(url).catch(() => failed('connect.links.callFailed'));
            },
          },
        ],
        { icon: Phone },
      );
    },
    [failed, ok, t],
  );

  const service = useCallback(
    (offering: CscOffering) => {
      showDialog(
        t(`connect.centre.offerings.${offering}.title`),
        `${t(`connect.serviceInfo.${offering}`)}\n\n${t('connect.serviceInfo.askFirst')}`,
        ok,
        { tone: 'brand' },
      );
    },
    [ok, t],
  );

  const notify = useCallback(
    (centre: NearbyCentre) => {
      void (async () => {
        const now = new Date();
        if (centre.openNow) {
          showDialog(
            t('connect.alert.openNowTitle'),
            t('connect.alert.openNowBody', { name: centre.name }),
            ok,
            {
              tone: 'brand',
            },
          );
          return;
        }
        const at = centre.periods ? nextOpening(centre.periods, now) : null;
        if (!at) {
          showDialog(t('connect.alert.noHoursTitle'), t('connect.alert.noHoursBody'), ok, {
            tone: 'brand',
          });
          return;
        }
        try {
          if (!(await ensureReminderPermission())) {
            showDialog(t('connect.alert.deniedTitle'), t('connect.alert.deniedBody'), ok);
            return;
          }
          await scheduleCentreNotification(centreAlertId(centre), at, {
            title: t('connect.alert.notificationTitle'),
            body: t('connect.alert.notificationBody', { name: centre.name }),
            channelName: t('connect.alert.channel'),
          });
          showDialog(
            t('connect.alert.setTitle'),
            t('connect.alert.setBody', { name: centre.name, when: alertTimeLabel(at, now, t) }),
            ok,
            { tone: 'brand', icon: BellRing },
          );
        } catch (error) {
          failed(
            error instanceof RemindersUnavailableError
              ? 'connect.alert.unavailable'
              : 'connect.alert.failed',
          );
        }
      })();
    },
    [failed, ok, t],
  );

  const connect = useCallback(
    (centre: NearbyCentre) => {
      showDialog(
        t('connect.share.title', { name: centre.name }),
        t('connect.share.body'),
        [
          { text: t('connect.share.access'), onPress: () => router.push('/centre-access') },
          { text: t('connect.share.vault'), onPress: () => router.navigate('/vault') },
          { text: t('common.close'), style: 'cancel' },
        ],
        { icon: UsersRound },
      );
    },
    [router, t],
  );

  const openSettings = useCallback(() => {
    Linking.openSettings().catch(() => failed('connect.links.settingsFailed'));
  }, [failed]);

  return { directions, call, service, notify, connect, openSettings };
}
