/**
 * One line above the Vault's folders saying how the vault's trip to the cloud and the cyber
 * cafes is going (`vaultSyncSummary`): why nothing can sync yet, a sync running, uploads that
 * failed, files a cyber cafe sent that wait, uploads waiting, or all backed up — with the one
 * thing that helps (Sign in, Open vault, Try again).
 *
 * Presentational only: the route works out the summary and owns the action.
 */

import {
  CircleAlert,
  CircleCheck,
  Clock,
  CloudOff,
  FileWarning,
  KeyRound,
  type LucideIcon,
} from 'lucide-react-native';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import type { VaultSyncSummary } from '../../lib/cloud/sync-plan';
import { useTranslation } from '../../lib/i18n/I18nProvider';
import { vaultPalette as palette } from './palette';

const ICONS: Readonly<Record<Exclude<VaultSyncSummary['kind'], 'syncing'>, LucideIcon>> = {
  signed_out: CloudOff,
  locked: KeyRound,
  other_account: CloudOff,
  backup_off: CloudOff,
  failed: CircleAlert,
  held: FileWarning,
  pending: Clock,
  synced: CircleCheck,
};

export type VaultSyncBannerProps = {
  readonly summary: VaultSyncSummary;
  /** Try again is running. */
  readonly busy: boolean;
  readonly onAction: (action: NonNullable<VaultSyncSummary['action']>) => void;
};

export function VaultSyncBanner({ summary, busy, onAction }: VaultSyncBannerProps) {
  const { t } = useTranslation();
  const colors = palette.banner[summary.tone];
  const { action } = summary;
  const running = summary.kind === 'syncing' || busy;

  let icon;
  if (summary.kind === 'syncing') {
    icon = <ActivityIndicator size="small" color={colors.icon} />;
  } else {
    const Icon = ICONS[summary.kind];
    icon = <Icon color={colors.icon} size={20} strokeWidth={2.3} />;
  }

  return (
    <View
      accessibilityLiveRegion="polite"
      style={[styles.banner, { backgroundColor: colors.surface, borderColor: colors.border }]}
    >
      <View style={styles.icon}>{icon}</View>
      <Text style={[styles.text, { color: colors.text }]}>
        {t(`vault.sync.summary.${summary.kind}`, { count: summary.count })}
      </Text>
      {action ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: running, busy: running }}
          disabled={running}
          hitSlop={10}
          onPress={() => onAction(action)}
          style={({ pressed }) => [styles.action, (pressed || running) && styles.dimmed]}
        >
          <Text style={styles.actionLabel}>
            {t(busy ? 'vault.sync.action.busy' : `vault.sync.action.${action}`)}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
  icon: {
    width: 22,
    alignItems: 'center',
  },
  text: {
    flex: 1,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '500',
  },
  action: {
    paddingVertical: 4,
  },
  actionLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: palette.brandBlue,
  },
  dimmed: {
    opacity: 0.55,
  },
});
