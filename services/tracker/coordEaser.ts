export type LatLng = { latitude: number; longitude: number };

/**
 * Glides a map position between updates instead of jumping.
 *
 * GPS and the ghost clock give a new position about once a second. A marker
 * that jumps there each time looks "snappy". This moves the shown position
 * in a straight line from where it is now to the new target, at constant
 * speed, over about the time between updates, so a runner's dot moves
 * continuously like on Strava.
 *
 * The same maths drives the camera (CoordEaser below), so the map centre and
 * the "you" dot stay locked together.
 */
export class CoordEaser {
  private from: LatLng | null = null;
  private to: LatLng | null = null;
  private startAt = 0;
  private duration = 1000;
  private lastTargetAt: number | null = null;

  constructor(
    private readonly minMs = 250,
    private readonly maxMs = 1500,
  ) {}

  /** A new target. Jumps if it's far (a GPS spike or the first fix). */
  setTarget(next: LatLng, now: number, jump = false) {
    const shown = this.valueAt(now);
    const gap = this.lastTargetAt != null ? now - this.lastTargetAt : this.maxMs;
    this.lastTargetAt = now;
    if (!shown || jump || roughMeters(shown, next) > 80) {
      this.from = next;
      this.to = next;
      this.startAt = now;
      this.duration = 0;
      return;
    }
    this.from = shown;
    this.to = next;
    this.startAt = now;
    // Take about as long as updates are arriving, so the dot is still
    // moving when the next one comes in: continuous motion, no stop-start.
    this.duration = Math.min(this.maxMs, Math.max(this.minMs, gap));
  }

  valueAt(now: number): LatLng | null {
    if (!this.to || !this.from) return null;
    if (this.duration <= 0) return this.to;
    const k = Math.min(1, Math.max(0, (now - this.startAt) / this.duration));
    return {
      latitude: this.from.latitude + (this.to.latitude - this.from.latitude) * k,
      longitude: this.from.longitude + (this.to.longitude - this.from.longitude) * k,
    };
  }

  /** True while still gliding toward the target. */
  moving(now: number) {
    return !!this.to && this.duration > 0 && now - this.startAt < this.duration;
  }
}

/** Fast flat-earth metres; fine for the short hops between fixes. */
export const roughMeters = (a: LatLng, b: LatLng) => {
  const x = (b.longitude - a.longitude) * 111320 * Math.cos(((a.latitude + b.latitude) / 2) * (Math.PI / 180));
  const y = (b.latitude - a.latitude) * 110540;
  return Math.hypot(x, y);
};
