import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { MapCoordinate } from '../../services/tracker/routingService';

const states: unknown[] = [];
const refs: { current: unknown }[] = [];
let stateIndex = 0, refIndex = 0;
let effects: (() => void)[] = [];
const route = jest.fn<(points: MapCoordinate[]) => Promise<{ coordinates: MapCoordinate[]; distanceMeters: number; rewards: { coins: number; xp: number } }>>();
const snap = jest.fn<(latitude: number, longitude: number) => Promise<{ latitude: number; longitude: number }>>();

jest.doMock('react', () => ({
  useState: (initial: unknown) => {
    const index = stateIndex++;
    if (!(index in states)) states[index] = initial;
    return [states[index], (next: unknown) => { states[index] = typeof next === 'function' ? next(states[index]) : next; }];
  },
  useRef: (initial: unknown) => {
    const index = refIndex++;
    if (!(index in refs)) refs[index] = { current: initial };
    return refs[index];
  },
  useEffect: (effect: () => void) => { effects.push(effect); },
}));
jest.doMock('../../services/tracker/routingService', () => ({
  getMultiPointRoute: (points: MapCoordinate[]) => route(points),
  snapToRoad: (latitude: number, longitude: number) => snap(latitude, longitude),
}));
const { useRouteBuilder: renderRouteBuilder } = jest.requireActual<typeof import('../../hooks/useRouteBuilder')>('../../hooks/useRouteBuilder');
const point = (meters: number): MapCoordinate => ({ id: String(meters), latitude: 0, longitude: meters / 111195 });
const settle = () => new Promise<void>(resolve => setImmediate(() => resolve()));
const render = () => {
  stateIndex = refIndex = 0;
  effects = [];
  const hook = renderRouteBuilder({ current: null });
  effects.forEach(effect => effect());
  return hook;
};
beforeEach(() => {
  states.length = refs.length = 0;
  route.mockReset().mockImplementation(async points => ({ coordinates: points, distanceMeters: 400, rewards: { coins: 4, xp: 20 } }));
  snap.mockReset().mockImplementation(async (latitude, longitude) => ({ latitude, longitude }));
});

describe('editable flag plan remains separate from the remaining route', () => {
  it('keeps the complete plan after the remaining gold line has been consumed', async () => {
    let hook = render();
    hook.addCheckpoint(point(200), point(0));
    await settle();
    hook = render();
    hook.startRouteAt(point(0));
    await settle();
    hook = render();
    hook.updateRemainingPath(point(200));
    hook = render();
    expect(hook.questPath).toHaveLength(0);
    expect(hook.plannedPath[0]).toEqual(point(0));
    expect(hook.plannedPath[1].longitude).toBe(point(200).longitude);
  });
  it('anchors a moved plan at the race start and supports deleting every flag', async () => {
    let hook = render();
    hook.addCheckpoint(point(200), point(0));
    await settle();
    hook = render();
    hook.startRouteAt(point(10));
    await settle();
    hook = render();
    await hook.moveCheckpoint(0, point(300), point(100));
    await settle();
    hook = render();
    expect(hook.plannedPath[0]).toEqual(point(10));
    expect(hook.plannedPath[1].longitude).toBe(point(300).longitude);
    hook.deleteCheckpoint(0, point(100));
    hook = render();
    expect(hook.plannedPath).toHaveLength(0);
    expect(hook.checkpoints).toHaveLength(0);
  });
  it('does not apply a delayed move to the wrong flag after another flag is deleted', async () => {
    let hook = render();
    hook.addCheckpoint(point(200), point(0));
    hook.addCheckpoint(point(400), point(0));
    await settle();
    hook = render();
    let resolveSnap!: (value: { latitude: number; longitude: number }) => void;
    snap.mockImplementationOnce(() => new Promise(resolve => { resolveSnap = resolve; }));
    const move = hook.moveCheckpoint(1, point(500), point(100));
    hook.deleteCheckpoint(0, point(100));
    resolveSnap(point(500));
    await move;
    await settle();
    hook = render();
    expect(hook.checkpoints).toHaveLength(1);
    expect(hook.checkpoints[0].longitude).toBe(point(500).longitude);
  });
  it('discards an old routing response after a newer flag plan has completed', async () => {
    let resolveOld!: (value: { coordinates: MapCoordinate[]; distanceMeters: number; rewards: { coins: number; xp: number } }) => void;
    route.mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve; }));
    let hook = render();
    hook.addCheckpoint(point(200), point(0));
    hook.addCheckpoint(point(400), point(0));
    await settle();
    hook = render();
    expect(hook.plannedPath[hook.plannedPath.length - 1].longitude).toBe(point(400).longitude);
    resolveOld({ coordinates: [point(0), point(200)], distanceMeters: 200, rewards: { coins: 2, xp: 10 } });
    await settle();
    hook = render();
    expect(hook.plannedPath[hook.plannedPath.length - 1].longitude).toBe(point(400).longitude);
  });

});
