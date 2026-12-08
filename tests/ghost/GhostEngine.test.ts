import { describe, expect, it } from '@jest/globals';
import { ANI_PACER_SPEED_MPS, buildDistanceProfile, ghostMapPosition, ghostTargetDistanceAt, positionAlongPath, positionBehindUser, type GhostMapContext, type GhostTarget } from '../../services/tracker/GhostEngine';
import type { HistoricalRun } from '../../services/engines/AdaptiveGhostEngine';
import { pathDistance } from '../../services/runMath';

const point = (meters: number) => ({ latitude: 0, longitude: meters / 111195 });
const trail = [0, 40, 80, 120].map(point);
const context: GhostMapContext = { plannedPath: [], userLocation: trail[3], userTrail: trail, userDistance: pathDistance(trail), paused: false };

describe('route-free opponent tiers', () => {
  it('Ani Pacer works at zero history and continues without a route or time cap', () => {
    const target: GhostTarget = { type: 'ani_pacer', speedMps: ANI_PACER_SPEED_MPS };
    expect(ghostTargetDistanceAt(600, target)).toBeCloseTo(840);
    expect(ghostTargetDistanceAt(3600, target)).toBeCloseTo(5040);
  });
  it('personal best replays cumulative distance, interpolates seconds, and stops at its finish', () => {
    const target: GhostTarget = { type: 'personal_best', samples: [{ seconds: 0, meters: 0 }, { seconds: 10, meters: 30 }, { seconds: 20, meters: 40 }] };
    expect(ghostTargetDistanceAt(5, target)).toBe(15);
    expect(ghostTargetDistanceAt(15, target)).toBe(35);
    expect(ghostTargetDistanceAt(60, target)).toBe(40);
  });
  it('derives a nonuniform profile while returning no saved coordinates', () => {
    const run: HistoricalRun = { id: 1, date: 0, duration: 20, distance: 100, avg_speed: 18,
      path_data: JSON.stringify([{ ...point(0), timestamp: 0 }, { ...point(30), timestamp: 10000 }, { ...point(40), timestamp: 20000 }]) };
    const samples = buildDistanceProfile(run);
    expect(samples[1].meters).toBeCloseTo(75);
    expect(samples[2]).toEqual({ seconds: 20, meters: 100 });
    expect(samples[0]).not.toHaveProperty('latitude');
    expect(buildDistanceProfile({ ...run, path_data: 'broken' })).toEqual([{ seconds: 0, meters: 0 }, { seconds: 20, meters: 100 }]);
  });
});

describe('map placement without changing ghost distance', () => {
  it('places on the planned path and clamps only the drawing at the last flag', () => {
    const plan = [point(0), point(400)];
    expect(positionAlongPath(plan, 100)?.longitude).toBeCloseTo(point(100).longitude, 7);
    expect(ghostMapPosition(900, { ...context, plannedPath: plan })).toEqual(plan[1]);
  });
  it('keeps an ahead free-run ghost on the user instead of inventing a position', () => {
    expect(ghostMapPosition(200, context)).toEqual(context.userLocation);
  });
  it('puts a behind free-run ghost the gap distance back on the user trail', () => {
    expect(ghostMapPosition(context.userDistance - 20, context)?.longitude).toBeCloseTo(point(100).longitude, 7);
  });
  it('falls back to today\'s trail after the user leaves the plan', () => {
    const farPlan = [point(1000), point(2000)];
    expect(ghostMapPosition(200, { ...context, plannedPath: farPlan })).toEqual(context.userLocation);
    expect(ghostMapPosition(context.userDistance - 20, { ...context, plannedPath: farPlan })?.longitude).toBeCloseTo(point(100).longitude, 7);
  });
  it('walks through exactly the distance the HUD counts, excluding pauses and vehicles', () => {
    expect(positionBehindUser(trail, 20, index => index === 3)?.longitude).toBeCloseTo(point(60).longitude, 7);
    const ride = [...trail.slice(0, 3), { ...trail[3], isVehicle: true }];
    expect(positionBehindUser(ride, 20)?.longitude).toBeCloseTo(point(60).longitude, 7);
  });
  it('editing flags affects placement but not the opponent forecast or gap', () => {
    const target: GhostTarget = { type: 'ani_pacer', speedMps: ANI_PACER_SPEED_MPS };
    const distance = ghostTargetDistanceAt(60, target);
    const before = ghostMapPosition(distance, { ...context, plannedPath: [point(0), point(400)] });
    const after = ghostMapPosition(distance, { ...context, plannedPath: [] });
    expect(before).not.toEqual(after);
    expect(ghostTargetDistanceAt(60, target)).toBe(distance);
    expect(distance - context.userDistance).toBeLessThan(0);
  });
});
