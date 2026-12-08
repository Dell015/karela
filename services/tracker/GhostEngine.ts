import { ghostDistanceAt, type DecayModel, type HistoricalRun } from '../engines/AdaptiveGhostEngine';
import { pathDistance, type TrackPoint } from '../runMath';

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

export const metersBetween = (a: Coordinate, b: Coordinate) => {
  const rad = Math.PI / 180;
  const h = Math.sin((b.latitude - a.latitude) * rad / 2) ** 2
    + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin((b.longitude - a.longitude) * rad / 2) ** 2;
  return 12742000 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
};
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

/** Nearest segment in a local metre projection. */
export const distanceToPath = (point: Coordinate, points: readonly Coordinate[]): number => {
  let nearest = Infinity;
  const xScale = 111195 * Math.cos(point.latitude * Math.PI / 180);
  for (let i = 1; i < points.length; i++) {
    const ax = (points[i - 1].longitude - point.longitude) * xScale;
    const ay = (points[i - 1].latitude - point.latitude) * 111195;
    const bx = (points[i].longitude - point.longitude) * xScale;
    const by = (points[i].latitude - point.latitude) * 111195;
    const dx = bx - ax, dy = by - ay;
    const length2 = dx * dx + dy * dy;
    const t = length2 > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / length2)) : 0;
    nearest = Math.min(nearest, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return nearest;
};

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
}

export const ghostMapPosition = (ghostDistance: number, context: GhostMapContext): Coordinate | null => {
  const { userLocation, plannedPath, userTrail, userDistance, skipSegment } = context;
  if (!userLocation) return null;
  if (plannedPath.length > 1 && distanceToPath(userLocation, plannedPath) <= GHOST_PATH_TOLERANCE_M) {
    return positionAlongPath(plannedPath, ghostDistance);
  }
  const gap = ghostDistance - userDistance;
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
