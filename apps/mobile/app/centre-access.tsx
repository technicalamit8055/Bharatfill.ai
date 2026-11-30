/**
 * Centre access route — `/centre-access`, from the Connect tab's Cyber cafe access (0042).
 *
 * Loads the citizen's sessions, and confirms before Stop (the centre loses access at once) and
 * before Trust / Renew (the centre keeps access for 30 days without asking again); and before
 * Lock / Unlock of a centre that created their profile (migration 0046).
 */

import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';

import { CentreAccessScreen } from '../components/access/CentreAccessScreen';
import { useCentreAccess } from '../lib/cloud/use-centre-access';
import { useCentreAccessActions } from '../lib/cloud/use-centre-access-actions';

export default function CentreAccessRoute() {
  const router = useRouter();
  const { state, refresh } = useCentreAccess();
  const [now, setNow] = useState(() => new Date());
  const [refreshing, setRefreshing] = useState(false);

  // The countdowns tick between polls.
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (state.status !== 'loading') setRefreshing(false);
    setNow(new Date());
  }, [state]);

  const back = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace('/(tabs)/share');
  }, [router]);

  const { busy, stop, trust, changeLock } = useCentreAccessActions(refresh);

  return (
    <CentreAccessScreen
      state={state}
      now={now}
      busy={busy}
      refreshing={refreshing}
      onBack={back}
      onRefresh={() => {
        setRefreshing(true);
        refresh();
      }}
      onStop={stop}
      onTrust={trust}
      onLock={(centre) => changeLock(centre, 'lock')}
      onUnlock={(centre) => changeLock(centre, 'unlock')}
      onSignIn={() => router.push('/(auth)/mobile-number')}
    />
  );
}
