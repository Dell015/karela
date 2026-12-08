import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import { ghostMapPosition, ghostTargetDistanceAt, type Coordinate, type GhostMapContext } from '../../services/tracker/GhostEngine';

let slots: unknown[] = [];
let stateIndex = 0;
let effects: (() => void)[] = [];
let reduceMotion = false;
const markerRef: { current: { animateMarkerToCoordinate: (coordinate: Coordinate, duration: number) => void } | null } = { current: null };
const jsx = (type: unknown, props: unknown) => ({ type, props });

// Exercise prop updates with native commands absent as well as present.
jest.doMock('react', () => ({
  memo: (component: unknown) => component,
  useRef: () => markerRef,
  useState: (initial: unknown) => {
    const index = stateIndex++;
    if (!(index in slots)) slots[index] = initial;
    return [slots[index], () => undefined];
  },
  useEffect: (effect: () => void) => { effects.push(effect); },
}));
jest.doMock('react/jsx-runtime', () => ({ jsx, jsxs: jsx }));
jest.doMock('react-native', () => ({ View: 'View', StyleSheet: { create: (styles: unknown) => styles } }));
jest.doMock('react-native-maps', () => ({ Marker: 'Marker' }));
jest.doMock('react-native-reanimated', () => ({ useReducedMotion: () => reduceMotion }));
const { GhostMarker } = jest.requireActual<typeof import('../../components/run/GhostMarker')>('../../components/run/GhostMarker');
const renderMarker = (coordinate: Coordinate) => {
  stateIndex = 0;
  effects = [];
  const element = GhostMarker({ coordinate }) as ReactElement<{ coordinate: Coordinate }>;
  effects.forEach(effect => effect());
  return element.props;
};
const point = (meters: number): Coordinate => ({ latitude: 0, longitude: meters / 111195 });

beforeEach(() => {
  slots = [];
  markerRef.current = null;
  reduceMotion = false;
});

describe('ghost marker target coordinates', () => {
  it('advances along flags even if the native animation command is unavailable', () => {
    const context: GhostMapContext = { plannedPath: [point(0), point(200)], userLocation: point(0), userDistance: 0, userTrail: [], paused: false };
    const target = { type: 'ani_pacer' as const, speedMps: 1.4 };
    const first = ghostMapPosition(ghostTargetDistanceAt(10, target), context)!;
    const next = ghostMapPosition(ghostTargetDistanceAt(20, target), context)!;
    expect(renderMarker(first).coordinate).toEqual(first);
    expect(next.longitude).toBeGreaterThan(first.longitude);
    expect(renderMarker(next).coordinate).toEqual(next);
  });
  it('updates the coordinate prop as well as issuing the optional animation', () => {
    const animate = jest.fn();
    markerRef.current = { animateMarkerToCoordinate: animate };
    renderMarker(point(0));
    expect(renderMarker(point(30)).coordinate).toEqual(point(30));
    expect(animate).toHaveBeenLastCalledWith(point(30), 900);
  });
  it('updates the target when Reduce Motion disables the animation duration', () => {
    const animate = jest.fn();
    markerRef.current = { animateMarkerToCoordinate: animate };
    reduceMotion = true;
    renderMarker(point(0));
    expect(renderMarker(point(30)).coordinate).toEqual(point(30));
    expect(animate).toHaveBeenLastCalledWith(point(30), 0);
  });
});
