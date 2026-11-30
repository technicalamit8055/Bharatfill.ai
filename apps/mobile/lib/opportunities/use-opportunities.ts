/**
 * Hooks for Opportunities: the screens' data, and the app-wide upkeep of the feed and the
 * reminders.
 */

import type { SchemeDefinition } from '@assistigo/core';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';

import { useTranslation } from '../i18n/I18nProvider';
import type { OpportunityRecord } from './opportunity-record';
import { onOpportunitiesUpdated, readOpportunityRecord } from './opportunity-storage';
import {
  onSchemeFeedUpdated,
  readSchemeFeed,
  refreshSchemeFeed,
  syncSchemeReminders,
} from './opportunity-sync';
import { catalogueOf, type SchemeFeed } from './scheme-feed';

/**
 * Mounted once, in the tab shell: when the app opens, returns to the foreground or changes
 * language, refresh the feed if it is old and put the reminders right. They are also put right
 * whenever new dates arrive, whichever screen asked for them.
 */
export function useOpportunityUpkeep(): void {
  const { t, locale } = useTranslation();

  useEffect(() => {
    // Quiet: tried again next time. Nothing here is logged.
    const remind = () => void syncSchemeReminders(t, locale).catch(() => undefined);
    const run = () => {
      refreshSchemeFeed()
        .then(remind)
        .catch(() => undefined);
    };
    const offFeed = onSchemeFeedUpdated(remind);
    run();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') run();
    });
    return () => {
      offFeed();
      subscription.remove();
    };
  }, [locale, t]);
}

export type OpportunitiesData = {
  /** Null while loading. */
  readonly record: OpportunityRecord | null;
  readonly failed: boolean;
  readonly feed: SchemeFeed | null;
  readonly schemes: readonly SchemeDefinition[];
  /** The last refresh asked for could not reach the server. */
  readonly refreshFailed: boolean;
  readonly refreshing: boolean;
  readonly refresh: () => void;
};

export function useOpportunities(): OpportunitiesData {
  const { t, locale } = useTranslation();
  const [record, setRecord] = useState<OpportunityRecord | null>(null);
  const [failed, setFailed] = useState(false);
  const [feed, setFeed] = useState<SchemeFeed | null>(readSchemeFeed);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshFailed, setRefreshFailed] = useState(false);

  const load = useCallback(() => {
    setFeed(readSchemeFeed());
    readOpportunityRecord().then(
      (next) => {
        setRecord(next);
        setFailed(false);
      },
      () => setFailed(true),
    );
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
      const offRecord = onOpportunitiesUpdated(load);
      const offFeed = onSchemeFeedUpdated(load);
      refreshSchemeFeed().then(
        (ok) => setRefreshFailed(!ok),
        () => setRefreshFailed(true),
      );
      return () => {
        offRecord();
        offFeed();
      };
    }, [load]),
  );

  const refresh = useCallback(() => {
    setRefreshing(true);
    refreshSchemeFeed({ force: true })
      .then(async (ok) => {
        setRefreshFailed(!ok);
        await syncSchemeReminders(t, locale);
      })
      .catch(() => setRefreshFailed(true))
      .finally(() => setRefreshing(false));
  }, [locale, t]);

  const schemes = useMemo(() => catalogueOf(feed), [feed]);
  return { record, failed, feed, schemes, refreshFailed, refreshing, refresh };
}
