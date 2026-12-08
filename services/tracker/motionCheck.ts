/**
 * Is this stretch running? (QA H4)
 *
 * The speed cap alone (VEHICLE_KMH, 35 km/h) lets bikes, tricycles and
 * jeepneys in traffic count as running. Two more checks look at the last
 * few seconds of the live trail:
 *
 *   1. Steps. Running and walking take about 0.45 (sprinting) to 1.4
 *      (walking) steps per metre. A bike or a vehicle gives close to none.
 *      Only used when the phone's step counter is on (not in Expo Go on
 *      Android, or when Physical activity is denied).
 *   2. Sustained speed. Averaging over 25 km/h for 20 s is not running for
 *      anyone outside elite sprinting. Works on every phone.
 *
 * Pure functions, no React: tested in tests/run/motionCheck.test.ts.
 * See docs/COMPUTATIONS.md section 1.
 */
import { pathDistance } from "@/services/runMath";

/** Fewer steps per metre than this is not running or walking. */
export const MIN_STEPS_PER_M = 0.25;
/** How far back the checks look. */
export const MOTION_WINDOW_MS = 30_000;
/** The step check needs at least this much distance... */
export const STEP_CHECK_MIN_M = 40;
/** ...and this much time, so step-counter lag at the start can't trip it. */
export const STEP_CHECK_MIN_MS = 15_000;
/** Faster than this on average is a vehicle, even under VEHICLE_KMH. */
export const MAX_SUSTAINED_KMH = 25;
/** The sustained-speed check needs this much time. */
export const SUSTAINED_MIN_MS = 20_000;

export type Fix = { latitude: number; longitude: number; timestamp: number };
/** Cumulative steps since the step counter started, at time t (epoch ms). */
export type StepSample = { t: number; steps: number };

/** Steps counted up to time t: the last sample at or before t. */
export const stepsAt = (samples: readonly StepSample[], t: number): number => {
  let steps = 0;
  for (const s of samples) {
    if (s.t > t) break;
    steps = s.steps;
  }
  return steps;
};

/** Keeps only the fixes inside the window (plus one before it, for a full span). */
export const trimWindow = (recent: readonly Fix[], now: number): Fix[] => {
  let first = 0;
  while (first < recent.length - 1 && recent[first + 1].timestamp <= now - MOTION_WINDOW_MS) first++;
  return recent.slice(first);
};

export interface StretchVerdict {
  /** The step counter is on and saw too few steps for the distance. */
  noSteps: boolean;
  /** Average speed over the window is beyond running. */
  tooFast: boolean;
}

/**
 * Judges the stretch that ends at the newest fix.
 * @param recent live fixes in time order, newest last (trimWindow them)
 * @param samples step counter readings in time order, or null when the
 *   step counter isn't available (then only the speed check runs)
 */
export const judgeStretch = (recent: readonly Fix[], samples: readonly StepSample[] | null): StretchVerdict => {
  const verdict: StretchVerdict = { noSteps: false, tooFast: false };
  if (recent.length < 2) return verdict;
  const last = recent[recent.length - 1];
  const spanMs = last.timestamp - recent[0].timestamp;
  const meters = pathDistance([...recent]);
  if (spanMs >= SUSTAINED_MIN_MS && (meters / (spanMs / 1000)) * 3.6 > MAX_SUSTAINED_KMH) {
    verdict.tooFast = true;
  }

  if (samples && samples.length) {
    // Judge only the part of the window the step counter has been watching.
    const from = Math.max(recent[0].timestamp, samples[0].t);
    const covered = recent.filter((p) => p.timestamp >= from);
    const coveredMs = last.timestamp - (covered[0]?.timestamp ?? last.timestamp);
    const coveredM = pathDistance(covered);
    if (coveredM >= STEP_CHECK_MIN_M && coveredMs >= STEP_CHECK_MIN_MS) {
      const steps = stepsAt(samples, last.timestamp) - stepsAt(samples, covered[0].timestamp);
      verdict.noSteps = steps < MIN_STEPS_PER_M * coveredM;
    }
  }
  return verdict;
};
