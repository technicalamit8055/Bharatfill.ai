/** Where a scheme's application window stands, written out as well as coloured. */

import type { CitizenOpportunity } from '@assistigo/core';
import { StyleSheet, Text } from 'react-native';

import { useTranslation } from '../../lib/i18n/I18nProvider';
import { windowCopy, type WindowTone } from '../../lib/opportunities/opportunity-view';
import { homePalette as palette } from '../home/palette';

const TONES: Readonly<Record<WindowTone, { color: string; surface: string }>> = {
  urgent: { color: palette.warningText, surface: palette.warningSurface },
  open: { color: palette.readyText, surface: palette.readySurface },
  upcoming: { color: palette.brandBluePressed, surface: palette.avatarSurface },
  plain: { color: palette.textSecondary, surface: palette.thumbnailSurface },
};

export function WindowBadge({ window }: { readonly window: CitizenOpportunity['window'] }) {
  const { t } = useTranslation();
  const { key, values, tone } = windowCopy(window, t);
  const { color, surface } = TONES[tone];
  return <Text style={[styles.badge, { color, backgroundColor: surface }]}>{t(key, values)}</Text>;
}

const styles = StyleSheet.create({
  badge: {
    alignSelf: 'flex-start',
    overflow: 'hidden',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
    fontSize: 12.5,
    lineHeight: 18,
    fontWeight: '700',
  },
});
