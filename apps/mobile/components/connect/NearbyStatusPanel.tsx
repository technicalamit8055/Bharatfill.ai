/**
 * What the nearby-centre finder shows before it has centres: a line saying where the search is
 * (asking for location, finding centres, refused, failed) and the one button that moves it on.
 * Used inside the Connect tab's "Nearby CSC for You" card and on Nearby CSC Centers.
 */

import { LocateFixed, MapPinOff, Settings, Store } from 'lucide-react-native';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import type { NearbyCentres } from '../../lib/connect/connect-screen';
import { nearbyStatusCopy } from '../../lib/connect/nearby-status';
import { useTranslation } from '../../lib/i18n/I18nProvider';
import { connectPalette as palette } from './palette';

export type NearbyStatusPanelProps = {
  readonly nearby: NearbyCentres;
  readonly onUseLocation: () => void;
  readonly onOpenSettings: () => void;
};

export function NearbyStatusPanel({
  nearby,
  onUseLocation,
  onOpenSettings,
}: NearbyStatusPanelProps) {
  const { t } = useTranslation();
  const copy = nearbyStatusCopy(nearby);
  const Icon = nearby.status === 'denied' || nearby.status === 'location_off' ? MapPinOff : Store;
  const ActionIcon = copy.action?.kind === 'settings' ? Settings : LocateFixed;

  return (
    <View style={styles.panel} accessibilityLiveRegion="polite">
      {copy.busy ? (
        <ActivityIndicator color={palette.brandBlue} />
      ) : (
        <Icon color={palette.textMuted} size={28} strokeWidth={2} />
      )}
      <Text style={styles.message}>{t(copy.messageKey)}</Text>
      {copy.action ? (
        <Pressable
          accessibilityRole="button"
          onPress={copy.action.kind === 'settings' ? onOpenSettings : onUseLocation}
          style={({ pressed }) => [styles.button, pressed && styles.pressed]}
        >
          <ActionIcon color={palette.onBrand} size={20} strokeWidth={2.2} />
          <Text style={styles.buttonLabel}>{t(copy.action.labelKey)}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 20,
    paddingVertical: 24,
  },
  message: {
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
    color: palette.textSecondary,
  },
  button: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 20,
    borderRadius: 24,
    backgroundColor: palette.brandBlue,
  },
  pressed: {
    opacity: 0.8,
  },
  buttonLabel: {
    fontSize: 16,
    fontWeight: '700',
    color: palette.onBrand,
  },
});
