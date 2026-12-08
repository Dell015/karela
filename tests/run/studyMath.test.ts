import { describe, expect, it } from '@jest/globals';
import { buildDecayModel, segmentRun, type DecayModel, type RunWaypoint } from '../../services/engines/AdaptiveGhostEngine';
import { buildDistanceProfile } from '../../services/tracker/GhostEngine';
import { keepCheck, pathDistance, type TrackPoint } from '../../services/runMath';
import { runFromSegments, studySegments } from '../../services/studyMath';

const T0 = 1_700_000_000_000;
/** A fix every 5 s heading north at `mps`, for `seconds`, slowing after `slowAfter`. */
const run = (mps: number, seconds: number, slowAfter = Infinity): TrackPoint[] => {
  const pts: TrackPoint[] = [];
  let m = 0;
  for (let t = 0; t <= seconds; t += 5) {
    pts.push({ latitude: m / 111195, longitude: 121.7, timestamp: T0 + t * 1000 });
    m += (t >= slowAfter ? mps * 0.7 : mps) * 5;
  }
  return pts;
};
const model: DecayModel = { P_baseline: 3, lambda: 0.02, t_fatigue: 300, confidence: 1, lastUpdated: 0, runCount: 5 };

describe('keepCheck (the saved-run definition)', () => {
  it('keeps a 10-minute jog', () => {
    const p = run(2.8, 600);
    expect(keepCheck(pathDistance(p), 600, p)).toEqual({ ok: true });
  });
  it('refuses under 50 m', () => {
    const p = run(0.3, 150);
    expect(keepCheck(pathDistance(p), 150, p).ok).toBe(false);
  });
  it('refuses under 2 minutes', () => {
    const p = run(3, 90);
    expect(keepCheck(pathDistance(p), 90, p)).toEqual({ ok: false, reason: 'It lasted less than 2 minutes.' });
  });
  it('refuses too few GPS readings', () => {
    const p = run(3, 600).filter((_, i) => i % 20 === 0);
    expect(keepCheck(300, 600, p).ok).toBe(false);
  });
  it('refuses a run that was mostly a ride', () => {
    const p = run(3, 600).map((pt, i) => (i > 30 ? { ...pt, isVehicle: true } : pt));
    expect(keepCheck(pathDistance(p), 600, p)).toEqual({ ok: false, reason: "Most of it didn't count as walking or running." });
  });
});

describe('studySegments (MAPE data)', () => {
  it('cuts one-minute segments exactly as the AEDFM does', () => {
    const p = run(3, 600);
    const s = studySegments(p, null);
    // A run ending exactly on a minute leaves a zero-length last segment; it has no pace to compare.
    const expected = segmentRun(p as RunWaypoint[]).filter((x) => x.endTime > x.startTime);
    expect(s).toHaveLength(expected.length);
    expect(s[3].actual_mps).toBeCloseTo(expected[3].pace, 3);
    expect(s.every((x) => x.predicted_mps === null)).toBe(true);
  });
  it('adds the model prediction for each minute', () => {
    const s = studySegments(run(3, 600), model);
    expect(s[0].predicted_mps).toBeCloseTo(3, 3); // before fatigue: baseline
    expect(s[8].predicted_mps!).toBeLessThan(3); // after fatigue: slower
  });
  it('sends no coordinates', () => {
    expect(JSON.stringify(studySegments(run(3, 300), model))).not.toMatch(/lat|lon/);
  });
  it('skips points without a time', () => {
    const p = run(3, 300).map((pt, i) => (i === 4 ? { ...pt, timestamp: undefined } : pt));
    expect(studySegments(p, null).length).toBeGreaterThan(0);
  });
});

describe('runFromSegments (Ghost history on a new phone)', () => {
  const original = run(3, 900, 420);
  const segs = studySegments(original, null);
  const end = new Date(T0 + 900_000).toISOString();
  const server = { run_id: 'x', date: end, distance: Math.round(pathDistance(original)), duration: 900, segments: segs };

  it('rebuilds a run whose minutes match the original', () => {
    const rebuilt = runFromSegments(server, 1)!;
    const again = segmentRun(JSON.parse(rebuilt.path_data));
    for (let i = 0; i < segs.length - 1; i++) {
      expect(again[i].distance).toBeCloseTo(segs[i].meters, 0);
      expect(again[i].pace).toBeCloseTo(segs[i].actual_mps, 1);
    }
  });
  it('gives the same AEDFM model as the original history', () => {
    const now = Date.now();
    const asRun = (path: TrackPoint[] | RunWaypoint[], id: number) => ({
      id, date: now - id * 86_400_000, distance: server.distance, duration: 900, avg_speed: 0, path_data: JSON.stringify(path),
    });
    const fromPhone = buildDecayModel([1, 2, 3].map((i) => asRun(original, i)));
    const fromServer = buildDecayModel([1, 2, 3].map((i) => ({ ...runFromSegments(server, i)!, date: now - i * 86_400_000 })));
    expect(fromServer.P_baseline).toBeCloseTo(fromPhone.P_baseline, 3);
    expect(fromServer.lambda).toBeCloseTo(fromPhone.lambda, 3);
    expect(Math.abs(fromServer.t_fatigue - fromPhone.t_fatigue)).toBeLessThanOrEqual(1);
  });
  it('works for the personal-best Ghost too', () => {
    const profile = buildDistanceProfile(runFromSegments(server, 1)!);
    expect(profile[profile.length - 1]).toEqual({ seconds: 900, meters: server.distance });
  });
  it('rebuilds points at 0°, 0°, never a real place', () => {
    const pts = JSON.parse(runFromSegments(server, 1)!.path_data);
    expect(pts.every((p: RunWaypoint) => p.longitude === 0)).toBe(true);
  });
  it('returns null with nothing usable', () => {
    expect(runFromSegments({ ...server, segments: [] }, 1)).toBeNull();
    expect(runFromSegments({ ...server, duration: 0 }, 1)).toBeNull();
  });
});
