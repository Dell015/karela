import { KARELA } from '@/styles/designSystem';
import { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import { Marker } from 'react-native-maps';
import { useEasedCoordinate } from '@/hooks/useEasedCoordinate';
import type { Coordinate } from '@/services/tracker/GhostEngine';

/**
 * The ghost's dot. It gets a new spot about once a second and glides there
 * at a steady speed (useEasedCoordinate), the same way on Android and iPhone.
 */
export const GhostMarker = memo(function GhostMarker({ coordinate }: { coordinate: Coordinate }) {
  const shown = useEasedCoordinate(coordinate) ?? coordinate;
  return (
    <Marker coordinate={shown} anchor={{ x: 0.5, y: 0.5 }} flat zIndex={600} tracksViewChanges={false} accessibilityLabel="Your ghost">
      <View style={s.dot} />
    </Marker>
  );
});

const s = StyleSheet.create({
  dot: {
    width: 24, height: 24, borderRadius: 12,
    backgroundColor: KARELA.color.aqua,
    borderWidth: 3, borderColor: KARELA.color.textPrimary,
    elevation: 5, shadowColor: KARELA.color.bg,
    shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.5, shadowRadius: 3,
  },
});
