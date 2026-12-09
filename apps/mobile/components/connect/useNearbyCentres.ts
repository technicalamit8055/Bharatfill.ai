/**
 * The nearby centres a Connect screen shows: the live search (`lib/connect/nearby-store.ts`), or
 * — in a development build with no cloud to search through — the mockups' sample centres, so
 * the layout can still be reviewed full.
 *
 * `resume` runs a search without any prompt when the citizen allowed location earlier; a first
 * search waits for their tap on "Use my current location".
 */

import { useEffect, useMemo } from 'react';

import type { NearbyCentres } from '../../lib/connect/connect-screen';
import { nearbyStore, useNearbyStore } from '../../lib/connect/nearby-store';
import { demoNearbyCentres } from './demo';

export function useNearbyCentres(options: { readonly active: boolean }): NearbyCentres {
  const live = useNearbyStore();

  useEffect(() => {
    if (options.active) void nearbyStore.resume();
  }, [options.active]);

  return useMemo(
    () => (__DEV__ && live.status === 'unavailable' ? demoNearbyCentres() : live),
    [live],
  );
}
