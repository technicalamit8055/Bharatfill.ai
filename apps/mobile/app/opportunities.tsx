/**
 * "Opportunities for You" route — `/opportunities`, from Home. Central and state exams and
 * schemes matched on the phone against the citizen's optional answers, soonest deadline first,
 * each with document readiness from the vault.
 */

import { EMPTY_CITIZEN_PROFILE, matchCitizenOpportunities } from '@assistigo/core';
import { useRouter } from 'expo-router';
import { useCallback, useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ChecklistPage, ChecklistSection } from '../components/checklist/ChecklistPage';
import { FormRows } from '../components/checklist/FormRows';
import { homePalette as palette } from '../components/home/palette';
import { OpportunityCard } from '../components/opportunities/OpportunityCard';
import { useVaultDocuments } from '../lib/checklist/use-vault-documents';
import { cloudConfig } from '../lib/cloud/config';
import { useTranslation } from '../lib/i18n/I18nProvider';
import { dateLabel, matchingDay, readinessOf } from '../lib/opportunities/opportunity-view';
import { isFeedStale } from '../lib/opportunities/scheme-feed';
import { useOpportunities } from '../lib/opportunities/use-opportunities';
import { localDateParts, toIsoDate } from '../lib/profile/date-of-birth';

const SECTIONS = ['closing_soon', 'open', 'opening', 'always_open', 'unpublished'] as const;

export default function OpportunitiesRoute() {
  const router = useRouter();
  const { t } = useTranslation();
  const { documents, now } = useVaultDocuments();
  const { record, failed, feed, schemes, refreshFailed, refreshing, refresh } = useOpportunities();

  const back = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace('/(tabs)');
  }, [router]);

  const profile = record?.profile ?? null;
  const matches = useMemo(
    () => matchCitizenOpportunities(profile ?? EMPTY_CITIZEN_PROFILE, schemes, matchingDay(now)),
    [now, profile, schemes],
  );
  const followed = new Set(record?.follows.map((follow) => follow.slug));
  // Closed, or no longer matching: still listed, so their alerts can be switched off.
  const matched = new Set(matches.map((match) => match.scheme.slug));
  const otherFollowed = schemes.filter(
    (scheme) => followed.has(scheme.slug) && !matched.has(scheme.slug),
  );

  const online = cloudConfig() !== null;
  const checkedOn = feed ? dateLabel(toIsoDate(localDateParts(new Date(feed.fetchedAt))), t) : null;
  const outOfDate = feed !== null && (refreshFailed || isFeedStale(feed, now));

  return (
    <ChecklistPage
      title={t('opportunities.title')}
      status={failed ? 'failed' : record ? 'ready' : 'loading'}
      onBack={back}
    >
      <View style={styles.panel}>
        <Text style={styles.panelTitle}>
          {t(profile ? 'opportunities.profileSet.title' : 'opportunities.profileMissing.title')}
        </Text>
        <Text style={styles.note}>
          {t(profile ? 'opportunities.profileSet.body' : 'opportunities.profileMissing.body')}
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/opportunity-profile')}
          style={({ pressed }) => [styles.button, pressed && styles.pressed]}
        >
          <Text style={styles.buttonLabel}>
            {t(profile ? 'opportunities.profileSet.action' : 'opportunities.profileMissing.action')}
          </Text>
        </Pressable>
      </View>

      <View style={styles.dates}>
        <Text style={[styles.note, (outOfDate || refreshFailed) && styles.warning]}>
          {!online
            ? t('opportunities.dates.offlineBuild')
            : !checkedOn
              ? t(refreshFailed ? 'opportunities.dates.unavailable' : 'opportunities.dates.loading')
              : t(outOfDate ? 'opportunities.dates.stale' : 'opportunities.dates.checked', {
                  date: checkedOn,
                })}
        </Text>
        {online ? (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ busy: refreshing, disabled: refreshing }}
            disabled={refreshing}
            hitSlop={10}
            onPress={refresh}
            style={({ pressed }) => pressed && styles.pressed}
          >
            <Text style={styles.link}>
              {t(refreshing ? 'opportunities.dates.checking' : 'opportunities.dates.refresh')}
            </Text>
          </Pressable>
        ) : null}
      </View>

      {matches.length === 0 ? <Text style={styles.note}>{t('opportunities.empty')}</Text> : null}
      {SECTIONS.map((kind) => {
        const inSection = matches.filter((match) => match.window.kind === kind);
        if (inSection.length === 0) return null;
        return (
          <ChecklistSection
            key={kind}
            title={t(`opportunities.sections.${kind}.title`)}
            note={t(`opportunities.sections.${kind}.note`)}
          >
            {inSection.map((match) => (
              <OpportunityCard
                key={match.scheme.slug}
                opportunity={match}
                readiness={documents ? readinessOf(match.scheme, documents, now) : null}
                following={followed.has(match.scheme.slug)}
                onOpen={() =>
                  router.push({ pathname: '/opportunity', params: { slug: match.scheme.slug } })
                }
              />
            ))}
          </ChecklistSection>
        );
      })}

      {otherFollowed.length > 0 ? (
        <ChecklistSection
          title={t('opportunities.sections.followed.title')}
          note={t('opportunities.sections.followed.note')}
        >
          <FormRows
            schemes={otherFollowed}
            onForm={(scheme) =>
              router.push({ pathname: '/opportunity', params: { slug: scheme.slug } })
            }
          />
        </ChecklistSection>
      ) : null}

      <Text style={styles.note}>{t('opportunities.disclaimer')}</Text>
    </ChecklistPage>
  );
}

const styles = StyleSheet.create({
  panel: {
    gap: 8,
    padding: 14,
    borderRadius: 18,
    backgroundColor: palette.avatarSurface,
  },
  panelTitle: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '800',
    color: palette.textPrimary,
  },
  note: {
    fontSize: 13.5,
    lineHeight: 19,
    color: palette.textSecondary,
  },
  warning: {
    color: palette.warningText,
  },
  button: {
    alignSelf: 'flex-start',
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 18,
    borderRadius: 22,
    backgroundColor: palette.brandBlue,
  },
  buttonLabel: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '700',
    color: palette.onBrand,
  },
  dates: {
    gap: 6,
    alignItems: 'flex-start',
  },
  link: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '700',
    color: palette.brandBlue,
  },
  pressed: {
    opacity: 0.6,
  },
});
