/**
 * Nearby centres for the whole app: the Connect tab, Nearby CSC Centers and a centre's details
 * all read this one store, so a search made on one shows on the others.
 *
 * Location is read only after the citizen taps "Use my current location", or by itself when
 * they allowed it earlier (no prompt then). It is read once per search, while the app is open,
 * at balanced accuracy, and kept in memory only. What leaves the phone is the rounded point in
 * `centre-directory.ts`.
 *
 * `expo-location` is loaded on first use, like `expo-notifications` in the vault: a dev client
 * built before it was added would otherwise crash on every Connect screen. There the finder says
 * centre search is not available.
 */

import type * as ExpoLocation from 'expo-location';
import { useSyncExternalStore } from 'react';

import { cloudConfig } from '../cloud/config';
import { centresFromListings, type DirectoryFetch, fetchNearbyListings } from './centre-directory';
import type { Coordinates, NearbyCentres } from './connect-screen';

type LocationModule = typeof ExpoLocation;

let locationModule: Promise<LocationModule> | null = null;

function loadLocation(): Promise<LocationModule> {
  locationModule ??= import('expo-location').catch((error: unknown) => {
    locationModule = null;
    throw error;
  });
  return locationModule;
}

export type NearbyStore = {
  readonly snapshot: () => NearbyCentres;
  readonly subscribe: (listener: () => void) => () => void;
  /** Asks for location if needed, then searches. Safe to call again; one search at a time. */
  readonly locate: () => Promise<void>;
  /** Searches without a prompt when location was allowed before; otherwise stays idle. */
  readonly resume: () => Promise<void>;
};

export type NearbyStoreDeps = {
  readonly apiUrl: string | null;
  readonly location: () => Promise<LocationModule>;
  readonly fetchImpl: DirectoryFetch;
  readonly now: () => Date;
};

export function createNearbyStore(deps: NearbyStoreDeps): NearbyStore {
  let state: NearbyCentres = deps.apiUrl ? { status: 'idle' } : { status: 'unavailable' };
  let running: Promise<void> | null = null;
  const listeners = new Set<() => void>();

  const set = (next: NearbyCentres) => {
    state = next;
    for (const listener of listeners) listener();
  };

  async function search(Location: LocationModule, apiUrl: string): Promise<void> {
    if (!(await Location.hasServicesEnabledAsync())) {
      set({ status: 'location_off' });
      return;
    }
    set({ status: 'locating' });
    let here: Coordinates;
    try {
      const position = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      here = { latitude: position.coords.latitude, longitude: position.coords.longitude };
    } catch {
      set({ status: 'location_off' });
      return;
    }

    set({ status: 'loading' });
    const result = await fetchNearbyListings(apiUrl, here, deps.fetchImpl);
    if (!result.ok) {
      set({ status: 'failed', reason: result.reason });
      return;
    }
    set({
      status: 'ready',
      area: { label: '', origin: here },
      centres: centresFromListings(result.listings, here, deps.now()),
      here,
    });
  }

  async function run(prompt: boolean): Promise<void> {
    const apiUrl = deps.apiUrl;
    if (!apiUrl) return;
    let Location: LocationModule;
    try {
      Location = await deps.location();
    } catch {
      set({ status: 'failed', reason: 'unavailable' });
      return;
    }
    let permission = await Location.getForegroundPermissionsAsync();
    if (!permission.granted) {
      if (!prompt) return;
      if (!permission.canAskAgain) {
        set({ status: 'denied', canAskAgain: false });
        return;
      }
      permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) {
        set({ status: 'denied', canAskAgain: permission.canAskAgain });
        return;
      }
    }
    await search(Location, apiUrl);
  }

  const once = (prompt: boolean) => {
    running ??= run(prompt)
      .catch(() => set({ status: 'failed', reason: 'unavailable' }))
      .finally(() => {
        running = null;
      });
    return running;
  };

  return {
    snapshot: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    locate: () => once(true),
    resume: () => (state.status === 'idle' ? once(false) : Promise.resolve()),
  };
}

/** The app's one store, against the build's dashboard. */
export const nearbyStore = createNearbyStore({
  apiUrl: cloudConfig()?.apiUrl ?? null,
  location: loadLocation,
  fetchImpl: (input, init) => fetch(input, init),
  now: () => new Date(),
});

/** Nearby centres, re-rendering whenever the search moves on. */
export function useNearbyStore(): NearbyCentres {
  return useSyncExternalStore(nearbyStore.subscribe, nearbyStore.snapshot);
}
