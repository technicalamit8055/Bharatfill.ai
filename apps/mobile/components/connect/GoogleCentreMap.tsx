/**
 * The live map on Nearby CSC Centers: Google Maps on Android (Apple Maps on iOS) with a pin for
 * each centre on screen, the picked one green, the citizen's blue dot, and "Use my current
 * location" along the bottom.
 *
 * Only used when the build has a Maps SDK key (`extra.googleMaps`, see `app.config.ts`) or runs on
 * iOS; otherwise `CentreMapView` falls back to the illustrated `CentreMap`. The map loads its own
 * tiles from the map provider, which therefore learns roughly where the citizen is looking —
 * accepted by the product owner with the move to a live map (2026-12-09).
 */

import Constants from 'expo-constants';
import { LocateFixed } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import MapView, { Marker, PROVIDER_GOOGLE } from 'react-native-maps';

import { distanceMessage } from '../../lib/connect/connect-screen';
import { useTranslation } from '../../lib/i18n/I18nProvider';
import { CentreMap, type CentreMapProps } from './CentreMap';
import { connectPalette } from './palette';

const palette = connectPalette.map;

/** About 3 km across around the origin, before the pins are fitted. */
const START_DELTA = 0.03;
const FIT_PADDING = { top: 48, right: 48, bottom: 96, left: 48 };

/** Whether this build can show a live map. Android needs the Maps SDK key; iOS uses Apple's. */
export function liveMapAvailable(): boolean {
  if (Platform.OS === 'ios') return true;
  const extra = Constants.expoConfig?.extra as { googleMaps?: unknown } | undefined;
  return Platform.OS === 'android' && extra?.googleMaps === true;
}

export type CentreMapViewProps = CentreMapProps & {
  /** The citizen's position, for fitting the view; null for sample centres. */
  readonly here: CentreMapProps['origin'] | null;
};

/** The live map when the build has one, else the illustrated map. */
export function CentreMapView(props: CentreMapViewProps) {
  if (props.here === null || !liveMapAvailable()) return <CentreMap {...props} />;
  return <GoogleCentreMap {...props} here={props.here} />;
}

function GoogleCentreMap({
  width,
  height,
  origin,
  here,
  centres,
  selectedId,
  onSelectCentre,
  onUseLocation,
}: CentreMapViewProps & { readonly here: CentreMapProps['origin'] }) {
  const { t } = useTranslation();
  const map = useRef<MapView>(null);

  const points = useMemo(
    () => [here, ...centres.map((centre) => centre.coordinates)],
    [here, centres],
  );

  // Fit every pin and the citizen once the map is ready, and whenever the centres change.
  const fit = useCallback(() => {
    if (points.length > 1) {
      map.current?.fitToCoordinates(points, { edgePadding: FIT_PADDING, animated: true });
    }
  }, [points]);
  useEffect(fit, [fit]);

  // Bring the picked centre into the middle when a card or pin picks it.
  useEffect(() => {
    const picked = centres.find((centre) => centre.id === selectedId);
    if (picked) map.current?.animateCamera({ center: picked.coordinates }, { duration: 350 });
  }, [centres, selectedId]);

  return (
    <View style={[styles.frame, { width, height }]}>
      <MapView
        ref={map}
        style={StyleSheet.absoluteFill}
        {...(Platform.OS === 'android' ? { provider: PROVIDER_GOOGLE } : {})}
        initialRegion={{
          latitude: origin.latitude,
          longitude: origin.longitude,
          latitudeDelta: START_DELTA,
          longitudeDelta: START_DELTA,
        }}
        onMapReady={fit}
        showsUserLocation
        showsMyLocationButton={false}
        toolbarEnabled={false}
        rotateEnabled={false}
        pitchEnabled={false}
        accessibilityLabel={t('connect.finder.mapLabel')}
      >
        {centres.map((centre) => {
          const selected = centre.id === selectedId;
          const distance = distanceMessage(centre.distanceMeters, 'short');
          return (
            <Marker
              key={`${centre.id}-${selected ? 'on' : 'off'}`}
              identifier={centre.id}
              coordinate={centre.coordinates}
              title={centre.name}
              description={t(distance.key, distance.values)}
              pinColor={selected ? palette.pinSelected : palette.pin}
              zIndex={selected ? 2 : 1}
              onPress={() => onSelectCentre(centre)}
            />
          );
        })}
      </MapView>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('connect.finder.useLocation')}
        onPress={onUseLocation}
        style={({ pressed }) => [styles.locationPill, pressed && styles.pressed]}
      >
        <LocateFixed color={connectPalette.brandBlue} size={20} strokeWidth={2.2} />
        <Text numberOfLines={1} style={styles.locationPillLabel}>
          {t('connect.finder.useLocation')}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    borderRadius: 20,
    overflow: 'hidden',
    backgroundColor: palette.land,
  },
  pressed: {
    opacity: 0.7,
  },
  locationPill: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 12,
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    borderRadius: 22,
    backgroundColor: palette.control,
    shadowColor: palette.controlShadow,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 3,
  },
  locationPillLabel: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
    color: connectPalette.brandBlue,
  },
});
