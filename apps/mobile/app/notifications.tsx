/**
 * Notification & Activity Inbox route — `/notifications`, from Home's bell and Profile.
 *
 * Opening it marks what it shows as seen, which clears the bell's dot; entries that were new
 * keep their "New" mark until the screen is left.
 */

import { useIsFocused, useRouter } from 'expo-router';
import { Bell, CalendarClock, ChevronRight, FileText, ShieldCheck } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ChecklistPage } from '../components/checklist/ChecklistPage';
import { homePalette as palette } from '../components/home/palette';
import { cloudConfig } from '../lib/cloud/config';
import { documentAgeMessage } from '../lib/home/dashboard';
import { useTranslation } from '../lib/i18n/I18nProvider';
import { type InboxItem, type InboxSection, sectionOf } from '../lib/inbox/inbox';
import { inboxCopy, inboxTarget } from '../lib/inbox/inbox-view';
import { useInbox } from '../lib/inbox/use-inbox';
import { withSeen } from '../lib/opportunities/opportunity-record';
import { updateOpportunityRecord } from '../lib/opportunities/opportunity-storage';

const SECTION_ICONS: Readonly<Record<InboxSection, typeof Bell>> = {
  access: ShieldCheck,
  documents: FileText,
  schemes: CalendarClock,
};

export default function NotificationsRoute() {
  const router = useRouter();
  const { t, locale } = useTranslation();
  const isFocused = useIsFocused();
  const { items, unread, ready, vaultFailed, access } = useInbox({ active: isFocused });
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    if (!isFocused || !ready || unread.size === 0) return;
    setFresh((current) => new Set([...current, ...unread]));
    // Not saved: the entries simply show as new again next time.
    updateOpportunityRecord((record) => withSeen(record, [...unread])).catch(() => undefined);
  }, [isFocused, ready, unread]);

  const back = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace('/(tabs)');
  }, [router]);

  const now = new Date();
  const row = (item: InboxItem, index: number) => {
    const copy = inboxCopy(item, t, locale);
    const section = sectionOf(item.kind);
    const Icon = SECTION_ICONS[section];
    const isNew = fresh.has(item.id) || unread.has(item.id);
    const age = documentAgeMessage(item.at, now);
    const meta = `${t(`inbox.sections.${section}`)} · ${t(age.key, age.values)}`;
    return (
      <Pressable
        key={item.id}
        accessibilityRole="button"
        accessibilityLabel={[isNew ? t('inbox.new') : null, copy.title, copy.body, meta]
          .filter(Boolean)
          .join('. ')}
        onPress={() => router.push(inboxTarget(item))}
        style={({ pressed }) => [
          styles.row,
          index > 0 && styles.divided,
          pressed && styles.pressed,
        ]}
      >
        <View style={styles.badge}>
          <Icon color={palette.brandBluePressed} size={20} strokeWidth={2.2} />
        </View>
        <View style={styles.text}>
          {isNew ? <Text style={styles.new}>{t('inbox.new')}</Text> : null}
          <Text style={styles.title}>{copy.title}</Text>
          <Text style={styles.body}>{copy.body}</Text>
          <Text style={styles.meta}>{meta}</Text>
        </View>
        <ChevronRight color={palette.textMuted} size={18} strokeWidth={2.2} />
      </Pressable>
    );
  };

  return (
    <ChecklistPage title={t('inbox.title')} status={ready ? 'ready' : 'loading'} onBack={back}>
      {vaultFailed ? <Text style={styles.notice}>{t('inbox.vaultFailed')}</Text> : null}
      {access === 'error' ? <Text style={styles.notice}>{t('inbox.accessFailed')}</Text> : null}
      {access === 'signed_out' && cloudConfig() ? (
        <Text style={styles.notice}>{t('inbox.signInForAccess')}</Text>
      ) : null}

      {items.length === 0 ? (
        <View style={styles.empty}>
          <Bell color={palette.textMuted} size={30} strokeWidth={2} />
          <Text style={styles.title}>{t('inbox.emptyTitle')}</Text>
          <Text style={styles.emptyBody}>{t('inbox.emptyBody')}</Text>
        </View>
      ) : (
        <View style={styles.card}>{items.map(row)}</View>
      )}

      <Text style={styles.footnote}>{t('inbox.footnote')}</Text>
    </ChecklistPage>
  );
}

const styles = StyleSheet.create({
  card: {
    overflow: 'hidden',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  divided: {
    borderTopWidth: 1,
    borderTopColor: palette.border,
  },
  pressed: {
    opacity: 0.6,
  },
  badge: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.avatarSurface,
  },
  text: {
    flex: 1,
    alignItems: 'flex-start',
    gap: 2,
  },
  new: {
    overflow: 'hidden',
    paddingHorizontal: 8,
    paddingVertical: 1,
    borderRadius: 8,
    fontSize: 11.5,
    lineHeight: 16,
    fontWeight: '800',
    color: palette.onBrand,
    backgroundColor: palette.brandBlue,
  },
  title: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '700',
    color: palette.textPrimary,
  },
  body: {
    fontSize: 13.5,
    lineHeight: 19,
    color: palette.textSecondary,
  },
  meta: {
    marginTop: 2,
    fontSize: 12,
    lineHeight: 17,
    color: palette.textMuted,
  },
  notice: {
    padding: 14,
    borderRadius: 14,
    fontSize: 13.5,
    lineHeight: 19,
    color: palette.warningText,
    backgroundColor: palette.warningSurface,
  },
  empty: {
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 20,
    paddingVertical: 28,
    borderRadius: 18,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: palette.emptyBorder,
  },
  emptyBody: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    color: palette.textSecondary,
  },
  footnote: {
    fontSize: 12.5,
    lineHeight: 18,
    color: palette.textMuted,
  },
});
