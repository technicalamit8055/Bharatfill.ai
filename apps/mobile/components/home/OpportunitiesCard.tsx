/**
 * Home's way into "Opportunities for You". Once the citizen has given details, it says how many
 * matching schemes close within a week — from published dates only.
 */

import { CalendarClock, ChevronRight } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { OpportunitySummary } from '../../lib/home/dashboard';
import { useTranslation } from '../../lib/i18n/I18nProvider';
import { homePalette as palette } from './palette';

export type OpportunitiesCardProps = {
  readonly summary: OpportunitySummary | null;
  readonly onOpen: () => void;
};

export function OpportunitiesCard({ summary, onOpen }: OpportunitiesCardProps) {
  const { t } = useTranslation();
  const closing = summary?.closingSoon ?? 0;
  const body = !summary
    ? t('opportunities.home.setUp')
    : closing === 0
      ? t('opportunities.home.browse')
      : closing === 1
        ? t('opportunities.home.closingOne')
        : t('opportunities.home.closingOther', { count: closing });

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${t('opportunities.title')}. ${body}`}
      onPress={onOpen}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
    >
      <View style={styles.badge}>
        <CalendarClock color={palette.brandBluePressed} size={24} strokeWidth={2.2} />
      </View>
      <View style={styles.text}>
        <Text style={styles.title}>{t('opportunities.title')}</Text>
        <Text style={[styles.body, closing > 0 && styles.urgent]}>{body}</Text>
      </View>
      <ChevronRight color={palette.textMuted} size={20} strokeWidth={2.2} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 16,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
  },
  badge: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.avatarSurface,
  },
  text: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontSize: 17,
    lineHeight: 24,
    fontWeight: '800',
    color: palette.textPrimary,
  },
  body: {
    fontSize: 13.5,
    lineHeight: 19,
    color: palette.textSecondary,
  },
  urgent: {
    fontWeight: '700',
    color: palette.warningText,
  },
  pressed: {
    opacity: 0.6,
  },
});
