import type { GhostTrace, GhostType } from "./runOutbox";

export interface GhostSummary {
  /** short plain headline */
  headline: string;
  /** "won" (ahead at the end), "lost" or "even" (within EVEN_M) */
  result: "won" | "lost" | "even";
  /** share of the run you were ahead, 0 to 100 */
  aheadPct: number;
  /** your biggest lead and the ghost's biggest lead, metres (both ≥ 0) */
  bestLead: number;
  worstGap: number;
  /** the ghost's name for this run */
  ghostName: string;
}

/** Closer than this at the finish counts as even (GPS can't tell them apart). */
export const EVEN_M = 5;

export const GHOST_NAMES: Record<GhostType, string> = {
  adaptive: "your adaptive ghost",
  personal_best: "your best run",
  ani_pacer: "Ani Pacer",
};

/** "120 m" under 1 km, "1.2 km" above. */
export const gapText = (m: number) => {
  const a = Math.abs(Math.round(m));
  return a < 1000 ? `${a} m` : `${(a / 1000).toFixed(1)} km`;
};

/**
 * Plain numbers about you vs your ghost. Time-weighted: each sample counts
 * for the seconds until the next one, so a pause or a late sample doesn't
 * skew "ahead for X% of the run".
 */
export const summarizeGhost = (trace: GhostTrace, type: GhostType | null): GhostSummary => {
  const s = trace.samples;
  let aheadS = 0, totalS = 0, bestLead = 0, worstGap = 0;
  for (let i = 0; i < s.length; i++) {
    const [t, lead] = s[i];
    bestLead = Math.max(bestLead, lead);
    worstGap = Math.max(worstGap, -lead);
    if (i + 1 < s.length) {
      const dt = Math.max(0, s[i + 1][0] - t);
      totalS += dt;
      if (lead > 0) aheadS += dt;
    }
  }
  const aheadPct = totalS > 0 ? Math.round((aheadS / totalS) * 100) : trace.finalLead > 0 ? 100 : 0;
  const ghostName = type ? GHOST_NAMES[type] : "your ghost";
  const result = Math.abs(trace.finalLead) < EVEN_M ? "even" : trace.finalLead > 0 ? "won" : "lost";
  const headline =
    result === "even"
      ? `You finished level with ${ghostName}`
      : result === "won"
        ? `You beat ${ghostName} by ${gapText(trace.finalLead)}`
        : `${ghostName.charAt(0).toUpperCase() + ghostName.slice(1)} finished ${gapText(trace.finalLead)} ahead`;
  return { headline, result, aheadPct, bestLead, worstGap, ghostName };
};
