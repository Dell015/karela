import { describe, expect, it } from '@jest/globals';
import {
  judgeStretch,
  MOTION_WINDOW_MS,
  stepsAt,
  trimWindow,
  type Fix,
  type StepSample,
} from '../../services/tracker/motionCheck';
import { crossSectors } from '../../services/gemSystem';
import { pathDistance } from '../../services/runMath';

const T0 = 1_700_000_000_000;
/** Fixes every second moving north at `mps`, for `seconds`. */
const track = (mps: number, seconds: number): Fix[] =>
  Array.from({ length: seconds + 1 }, (_, i) => ({ latitude: (i * mps) / 111195, longitude: 0, timestamp: T0 + i * 1000 }));
/** Step counter readings every second at `spm` steps per minute. */
const steps = (spm: number, seconds: number): StepSample[] =>
  Array.from({ length: seconds + 1 }, (_, i) => ({ t: T0 + i * 1000, steps: Math.floor((i * spm) / 60) }));

describe('judgeStretch: steps', () => {
  it('passes an easy run (3 m/s, 165 steps a minute)', () => {
    expect(judgeStretch(track(3, 30), steps(165, 30)).noSteps).toBe(false);
  });
  it('passes a walk (1.4 m/s, 110 steps a minute)', () => {
    expect(judgeStretch(track(1.4, 30), steps(110, 30)).noSteps).toBe(false);
  });
  it('passes a sprint (6 m/s, 190 steps a minute)', () => {
    expect(judgeStretch(track(6, 20), steps(190, 20)).noSteps).toBe(false);
  });
  it('flags a bike: 5 m/s with no steps', () => {
    expect(judgeStretch(track(5, 30), [{ t: T0, steps: 0 }]).noSteps).toBe(true);
  });
  it('flags a tricycle ride with a few stray steps', () => {
    expect(judgeStretch(track(4, 30), steps(10, 30)).noSteps).toBe(true);
  });
  it('waits for 15 s and 40 m before judging', () => {
    expect(judgeStretch(track(5, 10), [{ t: T0, steps: 0 }]).noSteps).toBe(false);
    expect(judgeStretch(track(1, 20), [{ t: T0, steps: 0 }]).noSteps).toBe(false);
  });
  it('skips the step check when the step counter is off (Expo Go)', () => {
    expect(judgeStretch(track(5, 30), null).noSteps).toBe(false);
  });
  it('only judges the time the step counter has been watching', () => {
    // Counter started 25 s in: 5 s covered is too short to judge.
    expect(judgeStretch(track(5, 30), [{ t: T0 + 25_000, steps: 0 }]).noSteps).toBe(false);
  });
});

describe('judgeStretch: sustained speed', () => {
  it('flags 8 m/s (29 km/h) held for 20 s, under the 35 km/h cap', () => {
    expect(judgeStretch(track(8, 20), null).tooFast).toBe(true);
  });
  it('allows a short burst under 20 s', () => {
    expect(judgeStretch(track(8, 10), null).tooFast).toBe(false);
  });
  it('allows a fast runner at 5.5 m/s (20 km/h)', () => {
    expect(judgeStretch(track(5.5, 30), null).tooFast).toBe(false);
  });
  it('needs at least two fixes', () => {
    expect(judgeStretch(track(5, 0), null)).toEqual({ noSteps: false, tooFast: false });
  });
});

describe('helpers', () => {
  it('stepsAt reads the last sample at or before t', () => {
    const s = [{ t: 10, steps: 0 }, { t: 20, steps: 5 }, { t: 30, steps: 9 }];
    expect(stepsAt(s, 5)).toBe(0);
    expect(stepsAt(s, 25)).toBe(5);
    expect(stepsAt(s, 99)).toBe(9);
  });
  it('trimWindow keeps 30 s plus one fix before it', () => {
    const t = trimWindow(track(3, 60), T0 + 60_000);
    expect(t[0].timestamp).toBe(T0 + 60_000 - MOTION_WINDOW_MS);
    expect(t).toHaveLength(31);
  });
  it('pathDistance skips stretches with no steps', () => {
    const a = { latitude: 0, longitude: 0 };
    const b = { latitude: 50 / 111195, longitude: 0 };
    const c = { latitude: 100 / 111195, longitude: 0, noSteps: true };
    expect(Math.round(pathDistance([a, b, c]))).toBe(50);
  });
});

describe('crossSectors', () => {
  it('wins a sector crossed ahead of the ghost', () => {
    expect(crossSectors(0, 510, -20)).toEqual({ crossed: 1, won: 1 });
  });
  it('loses a sector crossed behind the ghost', () => {
    expect(crossSectors(0, 510, 15)).toEqual({ crossed: 1, won: 0 });
  });
  it('wins nothing with the ghost off', () => {
    expect(crossSectors(0, 1200, null)).toEqual({ crossed: 2, won: 0 });
  });
  it('counts a line once', () => {
    expect(crossSectors(1, 900, -50)).toEqual({ crossed: 1, won: 0 });
  });
  it('never goes backwards when distance drops', () => {
    expect(crossSectors(3, 1000, -50)).toEqual({ crossed: 3, won: 0 });
  });
});
