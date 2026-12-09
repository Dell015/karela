/**
 * How long login waits after repeated wrong passwords (QA M11). Kept apart
 * from storage so it can be tested. Supabase Auth also limits sign-ins on
 * the server; this stops a phone from hammering it and tells the person why.
 */
export const FREE_TRIES = 5;
export const FIRST_WAIT_MS = 30_000;
export const MAX_WAIT_MS = 5 * 60_000;

/** Wait after `failures` wrong tries in a row: none for the first 5, then 30 s doubling to 5 min. */
export const lockoutMs = (failures: number) =>
  failures < FREE_TRIES ? 0 : Math.min(MAX_WAIT_MS, FIRST_WAIT_MS * 2 ** (failures - FREE_TRIES));

/** "30 seconds", "2 minutes". */
export const waitLabel = (ms: number) => {
  const s = Math.max(1, Math.ceil(ms / 1000));
  if (s < 60) return `${s} second${s === 1 ? "" : "s"}`;
  const m = Math.ceil(s / 60);
  return `${m} minute${m === 1 ? "" : "s"}`;
};
