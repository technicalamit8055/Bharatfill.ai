/**
 * "Cyber cafe access" on the Connect tab: which cyber cafes can use the citizen's details and
 * documents right now, each with its time left and Stop, and Manage for the full Centre access
 * screen (trust, history, saved profiles). Signed out it asks the citizen to sign in; with no
 * live access it says that a request will appear on screen when a centre asks.
 *
 * Presentational: the route loads the sessions and owns what Stop, Manage and Sign in do. Shows
 * the centre's name, the purpose and the time left only.
 */

import { ChevronRight, ShieldCheck } from 'lucide-react-native';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { liveAccessPreview, timeLeft, timeLeftCopy } from '../../lib/access/centre-access';
import type { CentreAccess } from '../../lib/cloud/citizen-api';
import type { CentreAccessState } from '../../lib/cloud/use-centre-access';
import type { CentreAccessBusy } from '../../lib/cloud/use-centre-access-actions';
import { useTranslation } from '../../lib/i18n/I18nProvider';
import { ArtIcon } from '../art-icon/ArtIcon';
import { artIconTint } from '../art-icon/tint';
import { connectPalette as palette } from './palette';

export type CentreAccessCardProps = {
  readonly state: CentreAccessState;
  readonly now: Date;
  readonly busy: CentreAccessBusy | null;
  readonly onStop: (session: CentreAccess) => void;
  readonly onManage: () => void;
  readonly onSignIn: () => void;
  readonly onRetry: () => void;
};

export function CentreAccessCard({
  state,
  now,
  busy,
  onStop,
  onManage,
  onSignIn,
  onRetry,
}: CentreAccessCardProps) {
  const { t } = useTranslation();
  const signedIn = state.status !== 'signed_out';

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <View style={[styles.badge, { backgroundColor: artIconTint('connections') }]}>
          <ArtIcon name="connections" size={30} />
        </View>
        <View style={styles.titles}>
          <Text accessibilityRole="header" numberOfLines={1} style={styles.title}>
            {t('connect.access.title')}
          </Text>
          <Text style={styles.lead}>{t('connect.access.lead')}</Text>
        </View>
      </View>

      <Body
        state={state}
        now={now}
        busy={busy}
        onStop={onStop}
        onSignIn={onSignIn}
        onRetry={onRetry}
      />

      {signedIn ? (
        <Pressable
          accessibilityRole="button"
          accessibilityHint={t('connect.access.manageHint')}
          onPress={onManage}
          style={({ pressed }) => [styles.manage, pressed && styles.pressed]}
        >
          <Text style={styles.manageLabel}>{t('connect.access.manage')}</Text>
          <ChevronRight color={palette.brandBlue} size={18} strokeWidth={2.4} />
        </Pressable>
      ) : null}
    </View>
  );
}

function Body({
  state,
  now,
  busy,
  onStop,
  onSignIn,
  onRetry,
}: Omit<CentreAccessCardProps, 'onManage'>) {
  const { t } = useTranslation();

  switch (state.status) {
    case 'loading':
      return (
        <View style={styles.status}>
          <ActivityIndicator color={palette.brandBlue} accessibilityLabel={t('common.loading')} />
        </View>
      );
    case 'signed_out':
      return (
        <View style={styles.message}>
          <Text style={styles.body}>{t('connect.access.signedOut')}</Text>
          <LinkButton label={t('connect.access.signIn')} onPress={onSignIn} />
        </View>
      );
    case 'error':
      return (
        <View style={styles.message}>
          <Text style={styles.body}>{t(state.messageKey)}</Text>
          <LinkButton label={t('common.retry')} onPress={onRetry} />
        </View>
      );
    case 'ready': {
      const { shown, more } = liveAccessPreview(state.sessions, now);
      if (shown.length === 0) {
        return (
          <View style={styles.message}>
            <Text style={styles.body}>{t('connect.access.none')}</Text>
          </View>
        );
      }
      return (
        <View style={styles.rows}>
          {shown.map((session) => (
            <AccessRow
              key={session.grantId}
              session={session}
              now={now}
              stopping={
                busy?.action === 'stop' && 'grantId' in busy && busy.grantId === session.grantId
              }
              disabled={busy !== null}
              onStop={onStop}
            />
          ))}
          {more > 0 ? (
            <Text style={styles.more}>{t('connect.access.more', { count: more })}</Text>
          ) : null}
        </View>
      );
    }
  }
}

function AccessRow({
  session,
  now,
  stopping,
  disabled,
  onStop,
}: {
  readonly session: CentreAccess;
  readonly now: Date;
  readonly stopping: boolean;
  readonly disabled: boolean;
  readonly onStop: (session: CentreAccess) => void;
}) {
  const { t } = useTranslation();
  const name = session.centreName || t('centreAccess.unknownCentre');
  const left = timeLeftCopy(timeLeft(session.expiresAt, now));

  return (
    <View style={styles.row}>
      <ShieldCheck color={palette.access.icon} size={22} strokeWidth={2.2} />
      <View style={styles.rowText}>
        <View style={styles.rowTitleLine}>
          <Text numberOfLines={1} style={styles.rowTitle}>
            {name}
          </Text>
          {session.trusted ? (
            <Text style={styles.trusted}>{t('centreAccess.trustedBadge')}</Text>
          ) : null}
        </View>
        <Text numberOfLines={1} style={styles.rowMeta}>
          {`${t(`profileRequest.purposes.${session.purpose}`)} · ${t(left.key, left.values)}`}
        </Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('centreAccess.stopLabel', { centre: name })}
        accessibilityState={{ disabled, busy: stopping }}
        disabled={disabled}
        hitSlop={8}
        onPress={() => onStop(session)}
        style={({ pressed }) => [styles.stop, (pressed || disabled) && styles.pressed]}
      >
        {stopping ? (
          <ActivityIndicator size="small" color={palette.access.stop} />
        ) : (
          <Text style={styles.stopLabel}>{t('centreAccess.stop')}</Text>
        )}
      </Pressable>
    </View>
  );
}

function LinkButton({ label, onPress }: { readonly label: string; readonly onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      hitSlop={8}
      onPress={onPress}
      style={({ pressed }) => pressed && styles.pressed}
    >
      <Text style={styles.link}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: 14,
    padding: 16,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    shadowColor: palette.cardShadow,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 1,
  },
  pressed: {
    opacity: 0.55,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  badge: {
    width: 48,
    height: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titles: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '800',
    color: palette.heading,
  },
  lead: {
    fontSize: 13.5,
    lineHeight: 19,
    color: palette.textSecondary,
  },
  status: {
    paddingVertical: 8,
    alignItems: 'center',
  },
  message: {
    gap: 8,
  },
  body: {
    fontSize: 14.5,
    lineHeight: 21,
    color: palette.textPrimary,
  },
  link: {
    fontSize: 14.5,
    fontWeight: '700',
    color: palette.brandBlue,
  },
  rows: {
    gap: 10,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 14,
    backgroundColor: palette.access.rowSurface,
  },
  rowText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  rowTitleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  rowTitle: {
    flexShrink: 1,
    fontSize: 15,
    fontWeight: '700',
    color: palette.heading,
  },
  trusted: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    overflow: 'hidden',
    fontSize: 11.5,
    fontWeight: '700',
    backgroundColor: palette.access.trustedSurface,
    color: palette.access.trustedText,
  },
  rowMeta: {
    fontSize: 13,
    color: palette.textSecondary,
  },
  stop: {
    minWidth: 56,
    alignItems: 'center',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: palette.access.stopBorder,
  },
  stopLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: palette.access.stop,
  },
  more: {
    fontSize: 13.5,
    color: palette.textSecondary,
  },
  manage: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 2,
  },
  manageLabel: {
    fontSize: 14.5,
    fontWeight: '700',
    color: palette.brandBlue,
  },
});
