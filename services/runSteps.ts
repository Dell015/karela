import { db } from "@/services/database/sqlite/database";

/**
 * Each run's step count from the phone's step counter (QA M6). Kept on this
 * phone only, next to the run's id; Progress uses it instead of estimating.
 */
let ready = false;
const ensureTable = () => {
  if (ready) return;
  db.execSync("CREATE TABLE IF NOT EXISTS run_steps (run_id TEXT PRIMARY KEY NOT NULL, steps INTEGER NOT NULL)");
  ready = true;
};

export const saveRunSteps = (runId: string, steps: number) => {
  try {
    ensureTable();
    db.runSync("INSERT OR REPLACE INTO run_steps (run_id, steps) VALUES (?, ?)", [runId, Math.max(0, Math.round(steps))]);
  } catch (e) {
    console.warn("Run steps not saved:", e);
  }
};

/** Counted steps for these runs; runs without a count are left out. */
export const getRunSteps = (runIds: string[]): Map<string, number> => {
  const out = new Map<string, number>();
  if (!runIds.length) return out;
  try {
    ensureTable();
    const marks = runIds.map(() => "?").join(",");
    const rows = db.getAllSync(`SELECT run_id, steps FROM run_steps WHERE run_id IN (${marks})`, runIds) as {
      run_id: string;
      steps: number;
    }[];
    for (const r of rows) out.set(r.run_id, r.steps);
  } catch (e) {
    console.warn("Run steps not read:", e);
  }
  return out;
};

/** For Settings > Reset or Delete account. */
export const forgetRunSteps = () => {
  db.execSync("DROP TABLE IF EXISTS run_steps");
  ready = false;
};
