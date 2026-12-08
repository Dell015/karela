/**
 * Gems: how they are earned on the phone.
 *
 * Gems are earned through:
 * - Sector Bonuses: 5 gems per 500 m sector won against the ghost (QA H4).
 *   A sector is won when you cross its line ahead of the ghost. No ghost,
 *   no sector Gems. The server pays at most one per 500 m it counts
 *   (finish_run, supabase/22_sector_gems.sql).
 * - Civic reports: 5 when sent, 20 when neighbours confirm it (maps.tsx)
 * - B2B QR Scans: 20 gems (future)
 * - Vanguard Reviews: 10 gems (future)
 *
 * Gems are NOT multiplied by the streak multiplier (flat rate). A guild with
 * the Century Walkers badge earns 5% more (services/buffs.ts).
 *
 * What Gems buy, and for how much, lives on the server in shop_items
 * (supabase/10_streak_protection_and_shop.sql), so prices can change without
 * an app update. Every purchase is checked there.
 *
 * Not built yet: the seasonal cap (Gems above 500 at season end become
 * Legacy Tokens, aboutkarela.md).
 */

export const GEM_EARNINGS = {
  SECTOR_BONUS: 5,       // Per 500m sector won against the ghost
  B2B_SCAN: 20,          // QR scan at partner location
  VANGUARD_REVIEW: 10,   // Reviewing a civic submission
} as const;

export const SECTOR_METERS = 500;

/**
 * Calculate how many 500m sectors exist in a run.
 */
export const getTotalSectors = (distanceMeters: number): number => {
  return Math.floor(distanceMeters / SECTOR_METERS);
};

/**
 * Sector lines crossed since the last check, and how many of them were won.
 * Won means ahead of the ghost at the crossing: ghostGapM (ghost distance
 * minus yours) is below zero. With the ghost off (null) nothing is won.
 */
export const crossSectors = (crossedBefore: number, meters: number, ghostGapM: number | null) => {
  const crossed = Math.max(crossedBefore, getTotalSectors(Number.isFinite(meters) ? meters : 0));
  const newly = crossed - crossedBefore;
  const won = newly > 0 && ghostGapM !== null && ghostGapM < 0 ? newly : 0;
  return { crossed, won };
};
