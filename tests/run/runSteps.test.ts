import { describe, expect, it } from "@jest/globals";
import { STEPS_PER_KM_ESTIMATE, stepsForRuns } from "../../services/runStepsMath";

describe("steps for Progress", () => {
  it("uses the phone's count when every run has one", () => {
    const r = stepsForRuns(
      [{ id: "a", distance_meters: 2000 }, { id: "b", distance_meters: 1000 }],
      new Map([["a", 2500], ["b", 1400]]),
    );
    expect(r).toEqual({ steps: 3900, estimated: false });
  });

  it("estimates runs without a count, and says so", () => {
    const r = stepsForRuns([{ id: "a", distance_meters: 2000 }, { id: "old", distance_meters: 1000 }], new Map([["a", 2500]]));
    expect(r.steps).toBe(2500 + STEPS_PER_KM_ESTIMATE);
    expect(r.estimated).toBe(true);
  });

  it("no runs means no steps, not an estimate", () => {
    expect(stepsForRuns([], new Map())).toEqual({ steps: 0, estimated: false });
  });
});
