/**
 * Connect tab route (the `share` route, labelled Connect). The screen lives in
 * `components/connect/ConnectScreen.tsx`; this route decides which nearby centres it shows,
 * loads Cyber cafe access, and what each tap does.
 *
 * Cyber cafe access lists the centres that can use the citizen's details and documents now
 * (migration 0042) while the tab is in view, refreshed every 30 seconds, with Stop on each and
 * Manage for the full Centre access screen (`/centre-access`). Offline builds do not show it.
 *
 * "Nearby CSC for You" searches around the phone's location (`lib/connect/nearby-store.ts`):
 * only after the citizen taps "Use my current location", or by itself when they allowed it
 * before. Finding a nearby centre and the map open Nearby CSC Centers (`nearby.tsx`); a centre's
 * card opens its details (`centre.tsx`). Development builds without a cloud show the mockups'
 * sample centres (`components/connect/demo.tsx`).
 */

import { CircleHelp } from 'lucide-react-native';
import { useIsFocused, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { showDialog } from '../../../lib/dialog/dialog-store';
import type { CentreAccessCardProps } from '../../../components/connect/CentreAccessCard';
import { ConnectScreen } from '../../../components/connect/ConnectScreen';
import { cloudConfig } from '../../../lib/cloud/config';
import { useCentreAccess } from '../../../lib/cloud/use-centre-access';
import { useCentreAccessActions } from '../../../lib/cloud/use-centre-access-actions';
import { useNearbyCentres } from '../../../components/connect/useNearbyCentres';
import type { NearbyCentre } from '../../../lib/connect/connect-screen';
import { nearbyStore } from '../../../lib/connect/nearby-store';
import { useCentreActions } from '../../../lib/connect/use-centre-actions';
import type { NearbyView } from '../../../lib/connect/nearby-search';
import { useTranslation } from '../../../lib/i18n/I18nProvider';

/** The countdowns tick between polls. */
const CLOCK_MS = 30_000;

export default function ConnectRoute() {
  const router = useRouter();
  const { t } = useTranslation();
  const isFocused = useIsFocused();

  const nearby = useNearbyCentres({ active: isFocused });
  const actions = useCentreActions();

  // Loaded only while the tab is showing: it stays mounted behind the other tabs.
  const { state: accessState, refresh } = useCentreAccess({ active: isFocused });
  const { busy, stop } = useCentreAccessActions(refresh);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!isFocused) return;
    setNow(new Date());
    const timer = setInterval(() => setNow(new Date()), CLOCK_MS);
    return () => clearInterval(timer);
  }, [isFocused, accessState]);

  const openNearby = useCallback(
    (params: { view?: NearbyView } = {}) => {
      router.push({ pathname: '/share/nearby', params });
    },
    [router],
  );

  const handleHelp = useCallback(() => {
    showDialog(t('connect.about.title'), t('connect.about.body'), [{ text: t('common.ok') }], {
      icon: CircleHelp,
    });
  }, [t]);

  const handleViewMap = useCallback(() => openNearby({ view: 'map' }), [openNearby]);
  const handleOpenCentre = useCallback(
    (centre: NearbyCentre) => {
      router.push({ pathname: '/share/centre', params: { id: centre.id } });
    },
    [router],
  );

  const access = useMemo<CentreAccessCardProps | null>(
    () =>
      cloudConfig()
        ? {
            state: accessState,
            now,
            busy,
            onStop: stop,
            onManage: () => router.push('/centre-access'),
            onSignIn: () => router.push('/(auth)/mobile-number'),
            onRetry: refresh,
          }
        : null,
    [accessState, busy, now, refresh, router, stop],
  );

  return (
    <>
      {/* Connect is light-only artwork; claim the status bar only while this tab is showing. */}
      {isFocused ? <StatusBar style="dark" /> : null}
      <ConnectScreen
        nearby={nearby}
        access={access}
        onHelp={handleHelp}
        onFindNearby={() => openNearby()}
        onViewMap={handleViewMap}
        onOpenCentre={handleOpenCentre}
        onUseLocation={() => void nearbyStore.locate()}
        onOpenSettings={actions.openSettings}
      />
    </>
  );
}
