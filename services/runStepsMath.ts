/**
 * Steps for a set of runs (QA M6): the phone's own count where the run has
 * one, and the old distance estimate for runs without (runs from before this,
 * or with motion access off). Kept apart from storage so it can be tested.
 */

/** Average steps per km for walking and easy running (docs/COMPUTATIONS.md). */
export const STEPS_PER_KM_ESTIMATE = 1310;

export type RunForSteps = { id: string; distance_meters: number };

export const stepsForRuns = (
  runs: RunForSteps[],
  counted: ReadonlyMap<string, number>,
): { steps: number; estimated: boolean } => {
  let steps = 0;
  let estimated = false;
  for (const r of runs) {
    const real = counted.get(r.id);
    if (real !== undefined) {
      steps += real;
    } else {
      steps += (Number(r.distance_meters) / 1000) * STEPS_PER_KM_ESTIMATE;
      if (r.distance_meters > 0) estimated = true;
    }
  }
  return { steps: Math.round(steps), estimated };
};
