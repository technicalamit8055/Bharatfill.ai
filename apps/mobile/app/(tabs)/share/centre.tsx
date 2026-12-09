/**
 * A centre's details route, pushed from Nearby CSC Centers or the Connect tab with the centre's
 * `id`. The screen lives in `components/connect/CentreDetailsScreen.tsx`; this route finds the
 * centre and owns what each tap does.
 *
 * The centre is looked up in the last nearby search (`lib/connect/nearby-store.ts`); an id from
 * an older search lands on "not found". Development builds without a cloud use the mockups'
 * sample centres.
 *
 * Share hands the centre's public listing (name, address, hours, phone) to the phone's share
 * sheet — nothing about the citizen. Saving is in memory only (`lib/connect/saved-centres`).
 * Directions, Call, a service's details and Connect & Share are
 * `lib/connect/use-centre-actions.ts`; Call always asks before opening the dialler.
 */

import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ChevronLeft, SearchX } from 'lucide-react-native';
import { useCallback, useMemo } from 'react';
import { Pressable, Share, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { showDialog } from '../../../lib/dialog/dialog-store';
import { CentreDetailsScreen } from '../../../components/connect/CentreDetailsScreen';
import { connectPalette as palette } from '../../../components/connect/palette';
import { useNearbyCentres } from '../../../components/connect/useNearbyCentres';
import { parseCentreParams, shareMessage } from '../../../lib/connect/centre-details';
import { useCentreActions } from '../../../lib/connect/use-centre-actions';
import { savedCentres, useSavedCentres } from '../../../lib/connect/saved-centres';
import { useTranslation } from '../../../lib/i18n/I18nProvider';

export default function CentreDetailsRoute() {
  const router = useRouter();
  const { t } = useTranslation();
  const isFocused = useIsFocused();
  const centreId = parseCentreParams(useLocalSearchParams());
  const saved = useSavedCentres();

  const nearby = useNearbyCentres({ active: false });
  const actions = useCentreActions();

  const centre = useMemo(() => {
    if (nearby.status !== 'ready' || centreId === null) return null;
    return nearby.centres.find((each) => each.id === centreId) ?? null;
  }, [centreId, nearby]);

  const handleBack = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace('/share');
  }, [router]);

  const handleShare = useCallback(async () => {
    if (!centre) return;
    try {
      await Share.share({ title: centre.name, message: shareMessage(centre, t) });
    } catch {
      showDialog(
        t('common.errorTitle'),
        t('connect.centre.shareFailed'),
        [{ text: t('common.ok') }],
        { tone: 'danger' },
      );
    }
  }, [centre, t]);

  return (
    <>
      {/* Connect is light-only artwork; claim the status bar only while this screen is showing. */}
      {isFocused ? <StatusBar style="dark" /> : null}
      {centre ? (
        <CentreDetailsScreen
          centre={centre}
          saved={saved.has(centre.id)}
          onBack={handleBack}
          onShare={() => void handleShare()}
          onToggleSaved={() => savedCentres.toggle(centre.id)}
          onDirections={() => actions.directions(centre)}
          onCall={() => actions.call(centre)}
          onOpenService={actions.service}
          onConnect={() => actions.connect(centre)}
        />
      ) : (
        <SafeAreaView style={styles.root} edges={['top']}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('connect.centre.back')}
            hitSlop={10}
            onPress={handleBack}
            style={({ pressed }) => [styles.back, pressed && styles.pressed]}
          >
            <ChevronLeft color={palette.brandBlue} size={28} strokeWidth={2.4} />
          </Pressable>
          <View style={styles.notFound}>
            <SearchX color={palette.textMuted} size={32} strokeWidth={2} />
            <Text style={styles.notFoundText}>{t('connect.centre.notFound')}</Text>
          </View>
        </SafeAreaView>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: palette.background,
  },
  pressed: {
    opacity: 0.6,
  },
  back: {
    width: 44,
    height: 44,
    marginLeft: 8,
    marginTop: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notFound: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    paddingHorizontal: 32,
  },
  notFoundText: {
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
    color: palette.textSecondary,
  },
});
