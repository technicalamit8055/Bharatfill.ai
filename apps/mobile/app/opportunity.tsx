/**
 * One scheme — `/opportunity?slug=<scheme>`: its published window, the conditions still to
 * check, document readiness, the citizen's alert switches, and the ways to apply: the official
 * website, or help at a Cyber Cafe / CSC. The app itself never applies, submits or pays.
 */

import { EMPTY_CITIZEN_PROFILE, matchCitizenScheme, applicationWindow } from '@assistigo/core';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ExternalLink, Store } from 'lucide-react-native';
import { useCallback, useMemo } from 'react';
import { Linking, Pressable, StyleSheet, Switch, Text, View } from 'react-native';

import { ChecklistPage, ChecklistSection } from '../components/checklist/ChecklistPage';
import { ChecklistProgressBar } from '../components/checklist/ChecklistProgressBar';
import { ChecklistRows } from '../components/checklist/ChecklistRows';
import { homePalette as palette } from '../components/home/palette';
import { WindowBadge } from '../components/opportunities/WindowBadge';
import { checklistProgress, formChecklist } from '../lib/checklist/checklist';
import { useChecklistActions } from '../lib/checklist/use-checklist-actions';
import { useVaultDocuments } from '../lib/checklist/use-vault-documents';
import { showDialog } from '../lib/dialog/dialog-store';
import { useTranslation } from '../lib/i18n/I18nProvider';
import {
  canFollow,
  type Follow,
  followOf,
  MAX_FOLLOWS,
  withFollow,
  withRoomFor,
} from '../lib/opportunities/opportunity-record';
import { updateOpportunityRecord } from '../lib/opportunities/opportunity-storage';
import { syncSchemeReminders } from '../lib/opportunities/opportunity-sync';
import { checkText, dateLabel, matchingDay } from '../lib/opportunities/opportunity-view';
import { useOpportunities } from '../lib/opportunities/use-opportunities';
import { ensureReminderPermission } from '../lib/vault/expiry-reminders';

export default function OpportunityRoute() {
  const router = useRouter();
  const { t, locale } = useTranslation();
  const params = useLocalSearchParams<{ slug?: string }>();
  const { documents, failed, now } = useVaultDocuments();
  const data = useOpportunities();
  const scheme = data.schemes.find((candidate) => candidate.slug === params.slug) ?? null;
  const onItem = useChecklistActions(
    scheme ? { screen: 'opportunity', slug: scheme.slug } : { screen: 'checklist' },
  );

  const listed = useMemo(() => new Set(data.schemes.map((s) => s.slug)), [data.schemes]);

  const back = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace('/opportunities');
  }, [router]);

  const warn = useCallback(
    (titleKey: string, body: string) =>
      showDialog(t(titleKey), body, [{ text: t('common.ok') }], { tone: 'warning' }),
    [t],
  );

  const open = useCallback(
    (url: string) => {
      Linking.openURL(url).catch(() => warn('common.errorTitle', t('checklist.forms.linkFailed')));
    },
    [t, warn],
  );

  /** Saves the switch first: the inbox alert works even when phone notifications do not. */
  const setAlert = useCallback(
    async (follow: Follow, turnedOn: boolean) => {
      try {
        await updateOpportunityRecord((record) =>
          withFollow(withRoomFor(record, follow.slug, listed), follow),
        );
      } catch {
        warn('common.errorTitle', t('opportunities.alerts.saveFailed'));
        return;
      }
      let allowed = true;
      if (turnedOn) {
        try {
          allowed = await ensureReminderPermission();
        } catch {
          allowed = false;
        }
      }
      await syncSchemeReminders(t, locale).catch(() => undefined);
      if (!allowed) {
        showDialog(
          t('opportunities.alerts.deniedTitle'),
          t('opportunities.alerts.deniedBody'),
          [
            { text: t('saveDocument.reminder.notNow'), style: 'cancel' },
            {
              text: t('saveDocument.reminder.openSettings'),
              onPress: () => void Linking.openSettings(),
            },
          ],
          { tone: 'warning' },
        );
      }
    },
    [listed, locale, t, warn],
  );

  if (!scheme || !data.record) {
    return (
      <ChecklistPage
        title={t('opportunities.title')}
        status={data.failed ? 'failed' : data.record ? 'ready' : 'loading'}
        onBack={back}
      >
        <Text style={styles.note}>{t('opportunities.notFound')}</Text>
      </ChecklistPage>
    );
  }

  const record = data.record;
  const day = matchingDay(now);
  const window = applicationWindow(scheme, day);
  const match = matchCitizenScheme(record.profile ?? EMPTY_CITIZEN_PROFILE, scheme, day);
  const items = formChecklist(scheme, documents ?? [], now);
  const progress = checklistProgress(items);
  const follow = followOf(record, scheme.slug);
  const { applicationStartDate, applicationEndDate, examDate } = scheme.schedule;
  const dates = (
    [
      ['opens', applicationStartDate],
      ['lastDate', applicationEndDate],
      ['exam', examDate],
    ] as const
  ).flatMap(([name, date]) => (date ? [{ name, date }] : []));

  const toggle = (field: 'opening' | 'deadline', value: boolean) => {
    if (value && !canFollow(withRoomFor(record, scheme.slug, listed), scheme.slug)) {
      warn(
        'opportunities.alerts.fullTitle',
        t('opportunities.alerts.fullBody', { max: MAX_FOLLOWS }),
      );
      return;
    }
    void setAlert({ ...follow, [field]: value }, value);
  };

  // No opening alert for a window that is already open. One switched on earlier stays visible.
  const switches = (
    [
      [
        'opening',
        window.kind === 'opening' || window.kind === 'unpublished' || window.kind === 'closed',
      ],
      ['deadline', true],
    ] as const
  ).filter(([field, applies]) => applies || follow[field]);

  return (
    <ChecklistPage
      title={scheme.title[locale]}
      status={failed ? 'failed' : documents ? 'ready' : 'loading'}
      onBack={back}
    >
      <View style={styles.block}>
        {window.kind === 'closed' ? (
          <Text style={styles.closed}>{t('opportunities.window.closed')}</Text>
        ) : (
          <WindowBadge window={window} />
        )}
        <Text style={styles.body}>{scheme.shortDescription[locale]}</Text>
        <Text style={styles.body}>{scheme.benefitsSummary[locale]}</Text>
        {dates.map(({ name, date }) => (
          <Text key={name} style={styles.date}>
            {t(`opportunities.dateRows.${name}`, { date: dateLabel(date, t) })}
          </Text>
        ))}
      </View>

      {match ? (
        <ChecklistSection title={t(`opportunities.fit.${match.fit}`)}>
          {match.checks.length === 0 ? (
            <Text style={styles.note}>{t('opportunities.likelyNote')}</Text>
          ) : (
            match.checks.map((check, index) => (
              <Text key={`${check.code}-${index}`} style={styles.body}>
                {`• ${checkText(check, t, locale)}`}
              </Text>
            ))
          )}
        </ChecklistSection>
      ) : window.kind !== 'closed' ? (
        <Text style={styles.note}>{t('opportunities.notMatched')}</Text>
      ) : null}

      {items.length > 0 ? (
        <ChecklistSection
          title={t('checklist.forms.needed')}
          note={t('checklist.progress', progress)}
        >
          <ChecklistProgressBar {...progress} />
          <ChecklistRows items={items} onItem={onItem} />
        </ChecklistSection>
      ) : null}

      {window.kind !== 'always_open' ? (
        <ChecklistSection
          title={t('opportunities.alerts.title')}
          note={t(
            applicationStartDate || applicationEndDate
              ? 'opportunities.alerts.note'
              : 'opportunities.alerts.noDates',
          )}
        >
          {switches.map(([field]) => (
            <View key={field} style={styles.switchRow}>
              <Text style={styles.switchLabel}>{t(`opportunities.alerts.${field}`)}</Text>
              <Switch
                accessibilityLabel={t(`opportunities.alerts.${field}`)}
                value={follow[field]}
                onValueChange={(value) => toggle(field, value)}
                trackColor={{ true: palette.brandBlue, false: palette.progressTrack }}
              />
            </View>
          ))}
        </ChecklistSection>
      ) : null}

      <View style={styles.apply}>
        <Text style={styles.note}>{t('opportunities.disclaimer')}</Text>
        <Pressable
          accessibilityRole="link"
          onPress={() => open(scheme.portalUrl)}
          style={({ pressed }) => [styles.primary, pressed && styles.pressed]}
        >
          <Text style={styles.primaryLabel}>{t('checklist.forms.official')}</Text>
          <ExternalLink color={palette.onBrand} size={16} strokeWidth={2.4} />
        </Pressable>
        {scheme.officialNotificationUrl && scheme.officialNotificationUrl !== scheme.portalUrl ? (
          <Pressable
            accessibilityRole="link"
            onPress={() => open(scheme.officialNotificationUrl!)}
            style={({ pressed }) => [styles.secondary, pressed && styles.pressed]}
          >
            <Text style={styles.secondaryLabel}>{t('opportunities.officialNotice')}</Text>
            <ExternalLink color={palette.brandBluePressed} size={16} strokeWidth={2.4} />
          </Pressable>
        ) : null}
        <Pressable
          accessibilityRole="button"
          onPress={() => router.navigate('/share')}
          style={({ pressed }) => [styles.secondary, pressed && styles.pressed]}
        >
          <Text style={styles.secondaryLabel}>{t('opportunities.centreHelp')}</Text>
          <Store color={palette.brandBluePressed} size={16} strokeWidth={2.4} />
        </Pressable>
      </View>
    </ChecklistPage>
  );
}

const buttonBase = {
  flexDirection: 'row',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 8,
  minHeight: 48,
  paddingHorizontal: 16,
  paddingVertical: 10,
  borderRadius: 24,
} as const;

const styles = StyleSheet.create({
  block: {
    gap: 8,
  },
  body: {
    fontSize: 14.5,
    lineHeight: 21,
    color: palette.textPrimary,
  },
  note: {
    fontSize: 13.5,
    lineHeight: 19,
    color: palette.textSecondary,
  },
  date: {
    fontSize: 14.5,
    lineHeight: 21,
    fontWeight: '700',
    color: palette.textPrimary,
  },
  closed: {
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '800',
    color: palette.warningText,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 56,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
  },
  switchLabel: {
    flex: 1,
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '600',
    color: palette.textPrimary,
  },
  apply: {
    gap: 10,
  },
  primary: {
    ...buttonBase,
    backgroundColor: palette.brandBlue,
  },
  primaryLabel: {
    flexShrink: 1,
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '700',
    color: palette.onBrand,
  },
  secondary: {
    ...buttonBase,
    borderWidth: 1,
    borderColor: palette.bannerButtonBorder,
    backgroundColor: palette.surface,
  },
  secondaryLabel: {
    flexShrink: 1,
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '700',
    color: palette.brandBluePressed,
  },
  pressed: {
    opacity: 0.6,
  },
});
