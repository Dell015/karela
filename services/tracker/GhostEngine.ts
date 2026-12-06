type Pt = { latitude: number; longitude: number; timestamp?: number; isVehicle?: boolean };

/** Gaps longer than this between two saved points are not running: a GPS
 * spike, a stretch cut out by a Privacy Zone, or the phone losing signal. */
export const GHOST_JUMP_M = 60;

export const metersBetween = (a: Pt, b: Pt) => {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
};

/** A step of the ghost's route that was really run on foot. */
const isRunStep = (a: Pt, b: Pt) => !b.isVehicle && metersBetween(a, b) <= GHOST_JUMP_M;

export const GhostEngine = {
  /**
   * @param data The array of saved ghost points (must have timestamps)
   * @param userElapsedMs How many ms have passed since the CURRENT user started
   */
  getGhostPosition: (data: any[], userElapsedMs: number) => {
    if (!data || data.length === 0) return null;

    // 1. Define the Ghost's start time from its own data
    const ghostStartTime = Number(data[0].timestamp);
    
    // 2. The target time we are looking for in the ghost's timeline
    const targetInGhostTimeline = ghostStartTime + userElapsedMs;

    // 3. Find where the ghost should be at this relative time
    const nextPointIndex = data.findIndex((p) => Number(p.timestamp) > targetInGhostTimeline);

    // If time is past the ghost's total run duration, stay at finish
    if (nextPointIndex === -1) return data[data.length - 1];
    
    // If we haven't reached the first point's relative time yet
    if (nextPointIndex === 0) return data[0];

    const prevPoint = data[nextPointIndex - 1];
    const nextPoint = data[nextPointIndex];

    // 4. LERP (Linear Interpolation) for smooth movement between recorded points
    const segmentDuration = Number(nextPoint.timestamp) - Number(prevPoint.timestamp);
    const timeIntoSegment = targetInGhostTimeline - Number(prevPoint.timestamp);

    const ratio = segmentDuration > 0 ? timeIntoSegment / segmentDuration : 0;

    // Never glide across a gap or a ride: wait at the last real point.
    if (!isRunStep(prevPoint, nextPoint)) return { latitude: prevPoint.latitude, longitude: prevPoint.longitude };

    return {
      latitude: prevPoint.latitude + (nextPoint.latitude - prevPoint.latitude) * ratio,
      longitude: prevPoint.longitude + (nextPoint.longitude - prevPoint.longitude) * ratio,
    };
  },
  /**
   * The route as lines to draw: vehicle stretches are left out and the line
   * breaks at gaps, so it never draws a straight line through places the
   * runner never went.
   */
  splitRoute: (data: Pt[]): { latitude: number; longitude: number }[][] => {
    const out: { latitude: number; longitude: number }[][] = [];
    let cur: { latitude: number; longitude: number }[] = [];
    for (let i = 0; i < data.length; i++) {
      const p = data[i];
      if (i > 0 && !isRunStep(data[i - 1], p)) {
        if (cur.length > 1) out.push(cur);
        cur = [];
      }
      if (!p.isVehicle) cur.push({ latitude: Number(p.latitude), longitude: Number(p.longitude) });
    }
    if (cur.length > 1) out.push(cur);
    return out;
  },

  /** How far (m) from this point the ghost's route starts. */
  startDistance: (data: Pt[], from: Pt): number => (data.length ? metersBetween(data[0], from) : 0),

  /**
   * How many metres the ghost has run after this much race time, counting
   * the same way as the runner's distance (no rides, no gaps).
   */
  getGhostDistance: (data: Pt[], userElapsedMs: number): number => {
    if (!data || data.length < 2) return 0;
    const target = Number(data[0].timestamp) + userElapsedMs;
    let meters = 0;
    for (let i = 1; i < data.length; i++) {
      const a = data[i - 1];
      const b = data[i];
      const ta = Number(a.timestamp);
      const tb = Number(b.timestamp);
      if (ta >= target) break;
      if (!isRunStep(a, b)) continue;
      const step = metersBetween(a, b);
      if (tb <= target) meters += step;
      else {
        meters += tb > ta ? step * ((target - ta) / (tb - ta)) : 0;
        break;
      }
    }
    return meters;
  },
};
