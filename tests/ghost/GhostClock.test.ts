import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { startGhostClock, type GhostFrame, type GhostMapContext, type GhostTarget } from '../../services/tracker/GhostEngine';

const target: GhostTarget = { type: 'ani_pacer', speedMps: 1.4 };
const point = (meters: number) => ({ latitude: 0, longitude: meters / 111195 });
beforeEach(() => { jest.useFakeTimers(); });
afterEach(() => { jest.useRealTimers(); });

describe('shared moving-time clock', () => {
  it('freezes for a 30 second pause, then continues from moving time', () => {
    let movingTime = 10;
    const frames: GhostFrame[] = [];
    const context: GhostMapContext = { plannedPath: [], userLocation: point(0), userTrail: [], userDistance: 0, paused: false };
    const stop = startGhostClock(target, () => movingTime, () => context, frame => frames.push(frame));
    expect(frames[0].distance).toBe(14);
    context.paused = true;
    jest.advanceTimersByTime(30000);
    expect(frames).toHaveLength(1);
    context.paused = false;
    movingTime = 11;
    jest.advanceTimersByTime(1000);
    expect(frames).toHaveLength(2);
    expect(frames[1].distance).toBeCloseTo(15.4);
    stop();
    movingTime = 20;
    jest.advanceTimersByTime(10000);
    expect(frames).toHaveLength(2);
  });
  it('edits only placement when the current plan changes during the same race', () => {
    let movingTime = 100;
    const frames: GhostFrame[] = [];
    const context: GhostMapContext = { plannedPath: [point(0), point(400)], userLocation: point(0), userTrail: [], userDistance: 0, paused: false };
    const stop = startGhostClock(target, () => movingTime, () => context, frame => frames.push(frame));
    context.plannedPath = [point(0), point(40)];
    movingTime++;
    jest.advanceTimersByTime(1000);
    expect(frames[1].distance).toBeCloseTo(141.4);
    expect(frames[1].position).toEqual(point(40));
    context.plannedPath = [];
    movingTime++;
    jest.advanceTimersByTime(1000);
    expect(frames[2].distance).toBeCloseTo(142.8);
    expect(frames[2].position).toEqual(context.userLocation);
    stop();
  });
  it('produces at most one target update per second', () => {
    let movingTime = 0;
    const frame = jest.fn();
    const stop = startGhostClock(target, () => movingTime, () => undefined, frame);
    movingTime = 1;
    jest.advanceTimersByTime(999);
    expect(frame).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(1);
    expect(frame).toHaveBeenCalledTimes(2);
    jest.advanceTimersByTime(10000);
    expect(frame).toHaveBeenCalledTimes(2);
    stop();
  });
});
