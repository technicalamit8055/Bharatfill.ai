/**
 * What the nearby-centre finder says before it has centres, and the one button that moves the
 * search on. Pure; the panel is `components/connect/NearbyStatusPanel.tsx`.
 */

import type { NearbyCentres } from './connect-screen';

export type NearbyStatusAction = 'locate' | 'settings';

/** The message key and button for a finder state.  */
export function nearbyStatusCopy(nearby: NearbyCentres): {
  readonly messageKey: string;
  readonly action: { readonly labelKey: string; readonly kind: NearbyStatusAction } | null;
  readonly busy: boolean;
} {
  switch (nearby.status) {
    case 'unavailable':
      return { messageKey: 'connect.nearby.unavailable', action: null, busy: false };
    case 'idle':
      return {
        messageKey: 'connect.finder.idle',
        action: { labelKey: 'connect.finder.useLocation', kind: 'locate' },
        busy: false,
      };
    case 'locating':
      return { messageKey: 'connect.finder.locating', action: null, busy: true };
    case 'loading':
      return { messageKey: 'connect.finder.loading', action: null, busy: true };
    case 'denied':
      return nearby.canAskAgain
        ? {
            messageKey: 'connect.finder.denied',
            action: { labelKey: 'connect.finder.allowLocation', kind: 'locate' },
            busy: false,
          }
        : {
            messageKey: 'connect.finder.deniedForGood',
            action: { labelKey: 'connect.finder.openSettings', kind: 'settings' },
            busy: false,
          };
    case 'location_off':
      return {
        messageKey: 'connect.finder.locationOff',
        action: { labelKey: 'connect.finder.tryAgain', kind: 'locate' },
        busy: false,
      };
    case 'failed':
      return {
        messageKey: `connect.finder.failed.${nearby.reason}`,
        action:
          nearby.reason === 'outside_india'
            ? null
            : { labelKey: 'connect.finder.tryAgain', kind: 'locate' },
        busy: false,
      };
    case 'ready':
      return { messageKey: 'connect.nearby.none', action: null, busy: false };
  }
}
