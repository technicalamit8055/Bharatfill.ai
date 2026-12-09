/**
 * Nearby CSC Centers route, pushed from the Connect tab. The screen lives in
 * `components/connect/NearbyCentresScreen.tsx`; this route reads which view and centre to open
 * with, decides which centres exist, and owns what each tap does. Tapping a centre's card opens
 * its details (`centre.tsx`).
 *
 * Centres come from the live search (`lib/connect/nearby-store.ts`): location is asked for only
 * when the citizen taps "Use my current location", and only a point rounded to about 1 km leaves
 * the phone. Development builds without a cloud show the mockups' sample centres.
 *
 * Directions, Connect and "Notify me" are `lib/connect/use-centre-actions.ts`. Bookmarks are
 * kept in memory only (`lib/connect/saved-centres`).
 */

import { CircleHelp } from 'lucide-react-native';
import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback } from 'react';

import { showDialog } from '../../../lib/dialog/dialog-store';
import { NearbyCentresScreen } from '../../../components/connect/NearbyCentresScreen';
import { useNearbyCentres } from '../../../components/connect/useNearbyCentres';
import type { NearbyCentre } from '../../../lib/connect/connect-screen';
import { nearbyStore } from '../../../lib/connect/nearby-store';
import { useCentreActions } from '../../../lib/connect/use-centre-actions';
import { parseNearbyParams } from '../../../lib/connect/nearby-search';
import { savedCentres, useSavedCentres } from '../../../lib/connect/saved-centres';
import { useTranslation } from '../../../lib/i18n/I18nProvider';

export default function NearbyCentresRoute() {
  const router = useRouter();
  const { t } = useTranslation();
  const isFocused = useIsFocused();
  const params = parseNearbyParams(useLocalSearchParams());

  const nearby = useNearbyCentres({ active: isFocused });
  const bookmarks = useSavedCentres();
  const actions = useCentreActions();

  const handleBack = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace('/share');
  }, [router]);

  const handleHelp = useCallback(() => {
    showDialog(t('connect.about.title'), t('connect.about.body'), [{ text: t('common.ok') }], {
      icon: CircleHelp,
    });
  }, [t]);

  const toggleBookmark = useCallback((centre: NearbyCentre) => {
    savedCentres.toggle(centre.id);
  }, []);

  const openCentre = useCallback(
    (centre: NearbyCentre) => {
      router.push({ pathname: '/share/centre', params: { id: centre.id } });
    },
    [router],
  );

  return (
    <>
      {/* Connect is light-only artwork; claim the status bar only while this screen is showing. */}
      {isFocused ? <StatusBar style="dark" /> : null}
      <NearbyCentresScreen
        // A fresh screen once centres arrive, so its filters start from them.
        key={nearby.status === 'ready' ? 'ready' : 'waiting'}
        nearby={nearby}
        initialView={params.view}
        initialCentreId={params.centreId}
        bookmarks={bookmarks}
        onBack={handleBack}
        onHelp={handleHelp}
        onUseLocation={() => void nearbyStore.locate()}
        onOpenSettings={actions.openSettings}
        onToggleBookmark={toggleBookmark}
        onOpenCentre={openCentre}
        onDirections={actions.directions}
        onConnect={actions.connect}
        onNotify={actions.notify}
      />
    </>
  );
}
