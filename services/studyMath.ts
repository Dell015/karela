/**
 * The study log's maths, kept apart from storage so it can be tested
 * (tests/run/studyMath.test.ts). See services/studyLog.ts.
 */
import {
  predictPace,
  segmentRun,
  type DecayModel,
  type HistoricalRun,
  type RunWaypoint,
} from "@/services/engines/AdaptiveGhostEngine";
import type { TrackPoint } from "@/services/runMath";

/** One minute of a saved run, as sent to run_segments (no coordinates). */
export interface StudySegment {
  idx: number;
  start_s: number;
  end_s: number;
  meters: number;
  /** what the runner did, m/s */
  actual_mps: number;
  /** what the AEDFM predicted for this minute, m/s; null with no model yet */
  predicted_mps: number | null;
}

const r = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;

/**
 * One-minute segments of a run, cut exactly as the AEDFM cuts them
 * (segmentRun), with the model's prediction for each. MAPE compares the two.
 */
export const studySegments = (path: readonly TrackPoint[], model: DecayModel | null): StudySegment[] => {
  const points = path.filter(
    (p) => Number.isFinite(p.timestamp) && Number.isFinite(p.latitude) && Number.isFinite(p.longitude),
  ) as RunWaypoint[];
  const canPredict = !!model && model.P_baseline > 0;
  return segmentRun(points)
    .filter((s) => s.endTime > s.startTime)
    .map((s) => ({
      idx: s.segmentIndex,
      start_s: r(s.startTime, 2),
      end_s: r(s.endTime, 2),
      meters: r(s.distance, 2),
      actual_mps: r(s.pace, 3),
      predicted_mps: canPredict ? r(predictPace(model!, (s.startTime + s.endTime) / 2), 3) : null,
    }));
};

/** A saved run as get_my_ghost_history returns it. */
export interface ServerHistoryRun {
  run_id: string;
  date: string;
  distance: number;
  duration: number;
  segments: { idx: number; start_s: number; end_s: number; meters: number }[] | null;
}

/** About one degree of latitude, in metres. */
const M_PER_DEG = 111195;

/**
 * Rebuilds a Ghost history entry from server segments, for a new phone.
 *
 * The AEDFM reads a run as timed points. The real route never left the old
 * phone, so the points are laid along a made-up straight line from 0°, 0°:
 * only the times and distances are real, which is all the model and the
 * personal-best Ghost use. Each point sits 1 ms before its segment's end, so
 * segmentRun puts the distance back in the right minute.
 */
export const runFromSegments = (run: ServerHistoryRun, id: number): HistoricalRun | null => {
  const segs = (run.segments ?? []).filter((s) => Number(s.end_s) > Number(s.start_s)).sort((a, b) => a.idx - b.idx);
  const end = Date.parse(run.date);
  const duration = Number(run.duration);
  const distance = Number(run.distance);
  if (!segs.length || !Number.isFinite(end) || !(duration > 0) || !(distance > 0)) return null;

  const t0 = end - duration * 1000;
  const points: RunWaypoint[] = [{ latitude: 0, longitude: 0, timestamp: t0 + Number(segs[0].start_s) * 1000 }];
  let cum = 0;
  for (const s of segs) {
    cum += Math.max(0, Number(s.meters));
    points.push({ latitude: cum / M_PER_DEG, longitude: 0, timestamp: t0 + Number(s.end_s) * 1000 - 1 });
  }
  return {
    id,
    date: end,
    distance,
    duration,
    avg_speed: (distance / duration) * 3.6,
    path_data: JSON.stringify(points),
  };
};
