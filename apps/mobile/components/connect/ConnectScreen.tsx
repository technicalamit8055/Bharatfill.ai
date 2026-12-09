/**
 * Connect tab — in-person help from a cyber cafe or Common Service Center: the "Connect" heading
 * with a help button, the Find a nearby CSC hero, Cyber cafe access (which centres can use the
 * citizen's documents now, with Stop and Manage), the nearby centres carousel and what a centre
 * can help with. Only things that work are offered: no placeholder actions.
 *
 * Presentational only: the route decides which centres there are and what each tap does.
 * Light-only branded artwork like Home, so it does not read from `useTheme()`.
 */

import { CircleHelp } from 'lucide-react-native';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { NearbyCentre, NearbyCentres } from '../../lib/connect/connect-screen';
import { useTranslation } from '../../lib/i18n/I18nProvider';
import { CONTENT_MAX_WIDTH, PAGE_PADDING } from '../home/layout';
import { CentreAccessCard, type CentreAccessCardProps } from './CentreAccessCard';
import { ConnectHero } from './ConnectHero';
import { CscHelpGrid } from './CscHelpGrid';
import { NearbyCentresCard } from './NearbyCentresCard';
import { connectPalette as palette } from './palette';

const HELP_BUTTON_SIZE = 48;

export type ConnectScreenProps = {
  readonly nearby: NearbyCentres;
  /** Cyber cafe access; null hides it (an offline build has no access to show). */
  readonly access: CentreAccessCardProps | null;
  readonly onHelp: () => void;
  readonly onFindNearby: () => void;
  readonly onViewMap: () => void;
  readonly onOpenCentre: (centre: NearbyCentre) => void;
  readonly onUseLocation: () => void;
  readonly onOpenSettings: () => void;
};

export function ConnectScreen({
  nearby,
  access,
  onHelp,
  onFindNearby,
  onViewMap,
  onOpenCentre,
  onUseLocation,
  onOpenSettings,
}: ConnectScreenProps) {
  const { t } = useTranslation();
  const { width: windowWidth } = useWindowDimensions();
  const contentWidth = Math.min(windowWidth, CONTENT_MAX_WIDTH) - PAGE_PADDING * 2;

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <View style={styles.content}>
          <View style={styles.header}>
            <View style={styles.titles}>
              <Text accessibilityRole="header" numberOfLines={1} style={styles.heading}>
                {t('connect.heading')}
              </Text>
              <Text style={styles.subtitle}>{t('connect.subtitle')}</Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('connect.help')}
              onPress={onHelp}
              style={({ pressed }) => [styles.helpButton, pressed && styles.pressed]}
            >
              <CircleHelp color={palette.headerIcon} size={24} strokeWidth={2.2} />
            </Pressable>
          </View>

          <ConnectHero onFindNearby={onFindNearby} />

          {access ? <CentreAccessCard {...access} /> : null}

          <NearbyCentresCard
            width={contentWidth}
            nearby={nearby}
            onViewMap={onViewMap}
            onOpenCentre={onOpenCentre}
            onUseLocation={onUseLocation}
            onOpenSettings={onOpenSettings}
          />

          <View style={styles.section}>
            <Text accessibilityRole="header" numberOfLines={1} style={styles.sectionTitle}>
              {t('connect.services.title')}
            </Text>
            <CscHelpGrid width={contentWidth} />
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: palette.background,
  },
  scrollContent: {
    flexGrow: 1,
  },
  content: {
    width: '100%',
    maxWidth: CONTENT_MAX_WIDTH,
    alignSelf: 'center',
    gap: 16,
    paddingHorizontal: PAGE_PADDING,
    paddingTop: 10,
    paddingBottom: 24,
  },
  pressed: {
    opacity: 0.6,
  },

  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  titles: {
    flex: 1,
    marginRight: 12,
  },
  heading: {
    fontSize: 30,
    lineHeight: 36,
    fontWeight: '800',
    color: palette.heading,
  },
  subtitle: {
    marginTop: 4,
    fontSize: 15,
    lineHeight: 21,
    color: palette.textSecondary,
  },
  helpButton: {
    width: HELP_BUTTON_SIZE,
    height: HELP_BUTTON_SIZE,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.headerButton,
  },

  section: {
    gap: 12,
    marginTop: 4,
  },
  sectionTitle: {
    fontSize: 19,
    lineHeight: 25,
    fontWeight: '800',
    color: palette.heading,
  },
});
