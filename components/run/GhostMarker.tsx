import { KARELA } from '@/styles/designSystem';
import { memo, useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { Marker, type MapMarker } from 'react-native-maps';
import { useReducedMotion } from 'react-native-reanimated';
import type { Coordinate } from '@/services/tracker/GhostEngine';

/** The live target is authoritative; native animation is optional on the host map. */
export const GhostMarker = memo(function GhostMarker({ coordinate }: { coordinate: Coordinate }) {
  const marker = useRef<MapMarker>(null);
  const reduceMotion = useReducedMotion();
  useEffect(() => {
    marker.current?.animateMarkerToCoordinate(coordinate, reduceMotion ? 0 : 900);
  }, [coordinate, reduceMotion]);
  return (
    <Marker ref={marker} coordinate={coordinate} anchor={{ x: 0.5, y: 0.5 }} flat zIndex={600} tracksViewChanges={false} accessibilityLabel="Your ghost">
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
