import { describe, expect, it } from '@jest/globals';
import { CoordEaser } from '../../services/tracker/coordEaser';
import { ghostMapPosition, positionAlongPath, projectOntoPath, type Coordinate, type GhostMapContext } from '../../services/tracker/GhostEngine';

const point = (meters: number): Coordinate => ({ latitude: 0, longitude: meters / 111195 });
const metersOf = (c: Coordinate) => c.longitude * 111195;

describe('markers glide between updates (CoordEaser)', () => {
  it('moves in a straight line at steady speed toward the new target', () => {
    const e = new CoordEaser();
    e.setTarget(point(0), 0);
    e.setTarget(point(10), 1000); // a fix one second later
    expect(metersOf(e.valueAt(1000)!)).toBeCloseTo(0, 5);
    expect(metersOf(e.valueAt(1500)!)).toBeCloseTo(5, 5);
    expect(metersOf(e.valueAt(2000)!)).toBeCloseTo(10, 5);
    expect(e.moving(1500)).toBe(true);
    expect(e.moving(2100)).toBe(false);
  });
  it('starts the next glide from where the dot is now, so it never jumps back', () => {
    const e = new CoordEaser();
    e.setTarget(point(0), 0);
    e.setTarget(point(10), 1000);
    e.setTarget(point(20), 1500); // early fix: dot was at 5 m
    expect(metersOf(e.valueAt(1500)!)).toBeCloseTo(5, 5);
    expect(metersOf(e.valueAt(5000)!)).toBeCloseTo(20, 5);
  });
  it('jumps on a far target (first fix or GPS spike) and with Reduce Motion', () => {
    const e = new CoordEaser();
    e.setTarget(point(0), 0);
    e.setTarget(point(500), 1000);
    expect(metersOf(e.valueAt(1000)!)).toBeCloseTo(500, 5);
    e.setTarget(point(510), 2000, true);
    expect(metersOf(e.valueAt(2000)!)).toBeCloseTo(510, 5);
  });
});

describe('the map shows the same gap as the HUD', () => {
  const plan = [point(0), point(1000)];
  const base: GhostMapContext = { plannedPath: plan, userLocation: point(200), userTrail: [], userDistance: 0, paused: false };

  it('puts the ghost ahead on the map when the HUD says ahead, even if GPS added extra metres', () => {
    // The user is 200 m along the path, but GPS wobble counted 230 m.
    const ctx = { ...base, userDistance: 230 };
    const ghost = ghostMapPosition(240, ctx)!; // HUD: ghost 10 m ahead
    expect(metersOf(ghost)).toBeCloseTo(210, 3);
  });
  it('puts the ghost behind on the map when the HUD says behind', () => {
    const ctx = { ...base, userDistance: 230 };
    const ghost = ghostMapPosition(225, ctx)!; // HUD: ghost 5 m behind
    expect(metersOf(ghost)).toBeCloseTo(195, 3);
  });
  it('stays on the right leg of an out-and-back route', () => {
    const outAndBack = [point(0), point(300), point(0)];
    const last = { current: 100 as number | null };
    const ctx: GhostMapContext = { ...base, plannedPath: outAndBack, userLocation: point(110), userDistance: 110, lastAlong: last };
    ghostMapPosition(120, ctx);
    expect(last.current).toBeCloseTo(110, 3); // still on the way out, not 490 m on the way back
    expect(projectOntoPath(point(110), outAndBack)!.offset).toBeCloseTo(0, 3);
  });
  it('slides along a segment instead of snapping to a corner', () => {
    const corner = [point(0), point(100), { latitude: 100 / 111195, longitude: 100 / 111195 }];
    const a = projectOntoPath(point(40), corner)!;
    const b = projectOntoPath(point(41), corner)!;
    expect(b.along - a.along).toBeCloseTo(1, 3);
    expect(positionAlongPath(corner, a.along)).toEqual(a.point);
  });
});
