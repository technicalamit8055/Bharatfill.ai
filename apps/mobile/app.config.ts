/**
 * Build-time additions to `app.json`: the nearby-centre map and the phone's location.
 *
 * The Google Maps SDK key is read from the build's environment (EAS environment variable or
 * `apps/mobile/.env`), never committed:
 *
 *   GOOGLE_MAPS_ANDROID_API_KEY   Maps SDK for Android key, restricted to this app's package
 *                                 and signing certificate in Google Cloud Console
 *
 * Without it the build still works: Nearby CSC Centers draws its own illustrated map instead of
 * Google's (`extra.googleMaps` tells the app which), because the Google map crashes on Android
 * without a key. The Places search that finds centres runs on the dashboard server with its own
 * key (`GOOGLE_PLACES_API_KEY`), so no Places key is ever compiled into the app.
 *
 * Location is asked for only while the app is open and only when the citizen taps "Use my
 * current location"; background location is blocked outright.
 */

import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * Firebase phone sign-in (docs/VAULT_BRIDGE_DESIGN.md D9; setup in README.md, "Phone sign-in
 * (Firebase)"). `google-services.json` from the Firebase console goes at
 * `apps/mobile/google-services.json`, or GOOGLE_SERVICES_JSON points at it (an EAS "file"
 * environment variable does this for cloud builds). Without it the Firebase plugins are left
 * out — they refuse to run with no file — and sign-in falls back to Supabase's own SMS.
 */
function googleServicesFile(projectRoot: string): string | null {
  const file = process.env.GOOGLE_SERVICES_JSON?.trim() || './google-services.json';
  return existsSync(resolve(projectRoot, file)) ? file : null;
}

const LOCATION_PERMISSION =
  'BharatDoc uses your location only when you tap "Use my current location", to show CSC centres near you.';

export default ({ config, projectRoot }: ConfigContext): ExpoConfig => {
  const androidMapsKey = process.env.GOOGLE_MAPS_ANDROID_API_KEY?.trim() ?? '';
  const base = config as ExpoConfig;
  const firebaseFile = googleServicesFile(projectRoot);

  return {
    ...base,
    android: {
      ...base.android,
      ...(firebaseFile ? { googleServicesFile: firebaseFile } : {}),
      blockedPermissions: [
        ...(base.android?.blockedPermissions ?? []),
        'android.permission.ACCESS_BACKGROUND_LOCATION',
      ],
    },
    plugins: [
      ...(base.plugins ?? []),
      [
        'expo-location',
        {
          locationWhenInUsePermission: LOCATION_PERMISSION,
          locationAlwaysAndWhenInUsePermission: false,
          locationAlwaysPermission: false,
          isAndroidBackgroundLocationEnabled: false,
          isIosBackgroundLocationEnabled: false,
          isAndroidForegroundServiceEnabled: false,
        },
      ],
      ['react-native-maps', androidMapsKey ? { androidGoogleMapsApiKey: androidMapsKey } : {}],
      // `@react-native-firebase/auth`'s plugin is iOS-only (reCAPTCHA URL types), so not listed.
      ...(firebaseFile ? ['@react-native-firebase/app'] : []),
    ],
    extra: {
      ...base.extra,
      googleMaps: androidMapsKey !== '',
    },
  };
};
