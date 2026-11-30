/** One match in the feed: the scheme, its window, how well it fits and document readiness. */

import type { CitizenOpportunity } from '@assistigo/core';
import { ChevronRight } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { ChecklistProgress } from '../../lib/checklist/checklist';
import { useTranslation } from '../../lib/i18n/I18nProvider';
import { windowCopy } from '../../lib/opportunities/opportunity-view';
import { ChecklistProgressBar } from '../checklist/ChecklistProgressBar';
import { homePalette as palette } from '../home/palette';
import { WindowBadge } from './WindowBadge';

export type OpportunityCardProps = {
  readonly opportunity: CitizenOpportunity;
  /** Null when the scheme lists no documents, or the vault is not read. */
  readonly readiness: ChecklistProgress | null;
  readonly following: boolean;
  readonly onOpen: () => void;
};

export function OpportunityCard({
  opportunity,
  readiness,
  following,
  onOpen,
}: OpportunityCardProps) {
  const { t, locale } = useTranslation();
  const { scheme, fit, window } = opportunity;
  const title = scheme.title[locale];
  const fitLabel = t(`opportunities.fit.${fit}`);
  const copy = windowCopy(window, t);
  const ready = readiness ? t('opportunities.readiness', readiness) : null;
  const alerts = following ? t('opportunities.alertsOn') : null;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[title, t(copy.key, copy.values), fitLabel, ready, alerts]
        .filter(Boolean)
        .join(', ')}
      onPress={onOpen}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
    >
      <View style={styles.header}>
        <Text style={styles.title}>{title}</Text>
        <ChevronRight color={palette.textMuted} size={18} strokeWidth={2.2} />
      </View>
      <Text style={styles.benefit}>{scheme.benefitHighlight[locale]}</Text>
      <WindowBadge window={window} />
      <Text style={[styles.fit, fit === 'likely' && styles.fitLikely]}>
        {[fitLabel, alerts].filter(Boolean).join(' · ')}
      </Text>
      {readiness ? (
        <View style={styles.readiness}>
          <Text style={styles.readinessLabel}>{ready}</Text>
          <ChecklistProgressBar {...readiness} />
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: 8,
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
  },
  pressed: {
    opacity: 0.6,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    flex: 1,
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '800',
    color: palette.textPrimary,
  },
  benefit: {
    fontSize: 13.5,
    lineHeight: 19,
    color: palette.textSecondary,
  },
  fit: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
    color: palette.textMuted,
  },
  fitLikely: {
    color: palette.readyText,
  },
  readiness: {
    gap: 6,
  },
  readinessLabel: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '700',
    color: palette.textSecondary,
  },
});
