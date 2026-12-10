import { ghostDistanceAt, type DecayModel, type HistoricalRun } from '../engines/AdaptiveGhostEngine';
import { pathDistance, type TrackPoint } from '../runMath';
import { calculateDistance } from './geoUtils';

export type Coordinate = { latitude: number; longitude: number };
export type DistanceSample = { seconds: number; meters: number };
export type GhostTarget =
  | { type: 'adaptive'; model: DecayModel }
  | { type: 'personal_best'; samples: DistanceSample[] }
  | { type: 'ani_pacer'; speedMps: number };

// Reuses the old 1.4 m/s Ani metadata. The owner still needs to confirm this game pace.
export const ANI_PACER_SPEED_MPS = 1.4;
// Buffer for GPS drift around a flag path; verify this tolerance on a phone.
export const GHOST_PATH_TOLERANCE_M = 35;

/** Haversine metres (services/tracker/geoUtils.ts). */
export const metersBetween = (a: Coordinate, b: Coordinate) => calculateDistance(a, b);
const validPoint = (p: Coordinate) => p && Number.isFinite(p.latitude) && Number.isFinite(p.longitude)
  && Math.abs(p.latitude) <= 90 && Math.abs(p.longitude) <= 180;
const interpolate = (a: Coordinate, b: Coordinate, ratio: number): Coordinate => ({
  latitude: a.latitude + (b.latitude - a.latitude) * ratio,
  longitude: a.longitude + (b.longitude - a.longitude) * ratio,
});

/** Convert saved performance to time/distance only. No old coordinates leave this function. */
export const buildDistanceProfile = (run: HistoricalRun): DistanceSample[] => {
  const duration = Number(run.duration), distance = Number(run.distance);
  if (!(duration > 0) || !(distance > 0) || !Number.isFinite(duration + distance)) return [{ seconds: 0, meters: 0 }];
  let points: TrackPoint[] = [];
  try {
    const parsed: unknown = JSON.parse(run.path_data);
    if (Array.isArray(parsed)) points = parsed.filter(p => validPoint(p) && Number.isFinite(p.timestamp));
  } catch {}
  const wallSeconds = points.length > 1 ? (Number(points[points.length - 1].timestamp) - Number(points[0].timestamp)) / 1000 : 0;
  const total = pathDistance(points);
  // Legacy rows may have only totals, or lose their spatial detail to privacy zones.
  if (!(wallSeconds > 0) || !(total > 0)) return [{ seconds: 0, meters: 0 }, { seconds: duration, meters: distance }];
  const samples: DistanceSample[] = [{ seconds: 0, meters: 0 }];
  let cumulative = 0;
  for (let i = 1; i < points.length; i++) {
    const seconds = ((Number(points[i].timestamp) - Number(points[0].timestamp)) / 1000 / wallSeconds) * duration;
    if (seconds <= samples[samples.length - 1].seconds) continue;
    cumulative += pathDistance([points[i - 1], points[i]]);
    samples.push({ seconds, meters: Math.min(distance, cumulative / total * distance) });
  }
  samples[samples.length - 1] = { seconds: duration, meters: distance };
  return samples;
};

/** Evaluate saved cumulative performance at any moving second without replaying its geography. */
export const ghostTargetDistanceAt = (tSeconds: number, target: GhostTarget): number => {
  const t = Number.isFinite(tSeconds) ? Math.max(0, tSeconds) : 0;
  if (target.type === 'adaptive') return ghostDistanceAt(t, target.model);
  if (target.type === 'ani_pacer') return t * Math.max(0, target.speedMps);
  const samples = target.samples;
  if (!samples.length || t <= 0) return 0;
  if (t >= samples[samples.length - 1].seconds) return samples[samples.length - 1].meters;
  let lo = 0, hi = samples.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >>> 1;
    if (samples[mid].seconds <= t) lo = mid;
    else hi = mid;
  }
  const a = samples[lo], b = samples[hi];
  return a.meters + (b.meters - a.meters) * (t - a.seconds) / (b.seconds - a.seconds);
};

/**
 * Moving seconds the ghost needs to cover `meters`, or null if it never does
 * (a personal-best ghost stops at its own finish). Binary search, because the
 * ghost's distance only grows with time.
 */
export const ghostSecondsToCover = (meters: number, target: GhostTarget, maxSeconds = 6 * 3600): number | null => {
  if (!(meters > 0)) return 0;
  if (ghostTargetDistanceAt(maxSeconds, target) < meters) return null;
  let lo = 0, hi = maxSeconds;
  for (let i = 0; i < 40 && hi - lo > 0.5; i++) {
    const mid = (lo + hi) / 2;
    if (ghostTargetDistanceAt(mid, target) >= meters) hi = mid;
    else lo = mid;
  }
  return Math.round(hi);
};

/** Visual placement on the CURRENT flag path, clamped at its final flag. */
export const positionAlongPath = (points: readonly Coordinate[], distanceM: number): Coordinate | null => {
  if (!points.length) return null;
  let remaining = Math.max(0, distanceM);
  for (let i = 1; i < points.length; i++) {
    const length = metersBetween(points[i - 1], points[i]);
    if (length > 0 && remaining <= length) return interpolate(points[i - 1], points[i], remaining / length);
    remaining -= length;
  }
  return points[points.length - 1];
};

export interface PathProjection {
  /** metres from the start of the path to the projected point */
  along: number;
  /** metres from the point to the path */
  offset: number;
  /** index of the segment's end vertex (the segment is [index - 1, index]) */
  index: number;
  /** the nearest point on the path */
  point: Coordinate;
}

/**
 * Nearest point on a path, in a local metre projection.
 *
 * Looks at SEGMENTS, not vertices, so the result slides smoothly along the
 * line. Matching the nearest vertex made the route line jump across corners.
 *
 * `near` (metres along the path) limits the search to a window around where
 * the user was last time. Without it an out-and-back route matches the
 * return leg while you are still on the way out.
 */
export const projectOntoPath = (
  point: Coordinate,
  points: readonly Coordinate[],
  near?: number | null,
  windowBack = 50,
  windowAhead = 300,
): PathProjection | null => {
  if (points.length < 2) return null;
  const xScale = 111195 * Math.cos(point.latitude * Math.PI / 180);
  let best: PathProjection | null = null;
  let walked = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    const segLength = metersBetween(a, b);
    const segStart = walked;
    walked += segLength;
    if (near != null && (walked < near - windowBack || segStart > near + windowAhead)) continue;
    const ax = (a.longitude - point.longitude) * xScale;
    const ay = (a.latitude - point.latitude) * 111195;
    const bx = (b.longitude - point.longitude) * xScale;
    const by = (b.latitude - point.latitude) * 111195;
    const dx = bx - ax, dy = by - ay;
    const length2 = dx * dx + dy * dy;
    const t = length2 > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / length2)) : 0;
    const offset = Math.hypot(ax + t * dx, ay + t * dy);
    const along = segStart + t * segLength;
    // Two legs about as close (out-and-back): keep the one nearest to where
    // the user was last time.
    const better = !best
      || offset < best.offset - 2
      || (offset <= best.offset + 2 && (near != null ? Math.abs(along - near) < Math.abs(best.along - near) : offset < best.offset));
    if (better) best = { along, offset, index: i, point: interpolate(a, b, t) };
  }
  // Nothing in the window (the user jumped far along): search the whole path.
  if (!best && near != null) return projectOntoPath(point, points, null);
  return best;
};

/** Distance from a point to the nearest segment of a path, in metres. */
export const distanceToPath = (point: Coordinate, points: readonly Coordinate[]): number =>
  projectOntoPath(point, points)?.offset ?? Infinity;

/** Walk backward only through HUD-counted segments, never across rides or pauses. */
export const positionBehindUser = (trail: readonly TrackPoint[], behindM: number, skip?: (index: number) => boolean): Coordinate | null => {
  let remaining = Math.max(0, behindM);
  let earliest: Coordinate | null = null;
  for (let i = trail.length - 1; i > 0; i--) {
    if (skip?.(i)) continue;
    const length = pathDistance([trail[i - 1], trail[i]]);
    if (!(length > 0)) continue;
    earliest = trail[i - 1];
    if (remaining <= length) return interpolate(trail[i], trail[i - 1], remaining / length);
    remaining -= length;
  }
  return earliest ?? trail[0] ?? null;
};

export interface GhostMapContext {
  plannedPath: readonly Coordinate[];
  userLocation: Coordinate | null;
  userTrail: readonly TrackPoint[];
  userDistance: number;
  skipSegment?: (index: number) => boolean;
  paused: boolean;
  /**
   * Where the user was along the planned path last tick (metres). Read and
   * written by ghostMapPosition so out-and-back routes stay on the right leg.
   */
  lastAlong?: { current: number | null };
}

/**
 * Where to draw the ghost. The HUD gap is ghostDistance − userDistance, and
 * the map must show that same gap.
 *
 * On a flag path the ghost goes at (where the user is along the path) + gap.
 * Measuring the ghost from the path's start instead (the old way) used a
 * different scale from the HUD: GPS wobble and metres run before joining the
 * path made the map show the ghost ahead while the HUD said "behind".
 */
export const ghostMapPosition = (ghostDistance: number, context: GhostMapContext): Coordinate | null => {
  const { userLocation, plannedPath, userTrail, userDistance, skipSegment, lastAlong } = context;
  if (!userLocation) return null;
  const gap = ghostDistance - userDistance;
  if (plannedPath.length > 1) {
    const here = projectOntoPath(userLocation, plannedPath, lastAlong?.current ?? null);
    if (here && here.offset <= GHOST_PATH_TOLERANCE_M) {
      if (lastAlong) lastAlong.current = here.along;
      return positionAlongPath(plannedPath, here.along + gap);
    }
  }
  // An ahead ghost in a free/off-route run has no known future road position.
  return gap < 0 ? positionBehindUser(userTrail, -gap, skipSegment) ?? userLocation : userLocation;
};

export interface GhostFrame { distance: number; position: Coordinate | null }

/** The route is read at each tick; changing it never recreates the opponent or clock. */
export const startGhostClock = (
  target: GhostTarget,
  getElapsedSeconds: () => number,
  getContext: () => GhostMapContext | undefined,
  onFrame: (frame: GhostFrame) => void,
): (() => void) => {
  let lastSecond = -1;
  const tick = () => {
    const context = getContext();
    if (context?.paused) return;
    const second = Math.max(0, Math.floor(getElapsedSeconds()));
    if (second === lastSecond) return;
    lastSecond = second;
    const distance = ghostTargetDistanceAt(second, target);
    onFrame({ distance, position: context ? ghostMapPosition(distance, context) : null });
  };
  tick();
  const timer = setInterval(tick, 1000);
  return () => clearInterval(timer);
};
