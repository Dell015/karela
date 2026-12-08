/**
 * Study log (RQ1, docs/STUDY_GUIDE.md, supabase/24_study_log.sql).
 *
 * What reaches the server, all without coordinates:
 *   - each run started (queued on the phone, sent when online), so route
 *     completion rate = runs kept / runs started
 *   - each kept run's one-minute paces with the AEDFM's prediction (MAPE),
 *     and which Ghost it was run against; these also back up the Ghost history
 *   - nothing else: GPS routes stay on the phone
 *
 * Also: which Ghost an enrolled participant gets (set by the research team,
 * cached for offline use), and restoring the Ghost history on a new phone.
 */
import { db } from "@/services/database/sqlite/database";
import type { DecayModel } from "@/services/engines/AdaptiveGhostEngine";
import { updateLocalSettings } from "@/services/localSettings";
import { callRpc, RpcError } from "@/services/rpc";
import { runFromSegments, studySegments, type ServerHistoryRun } from "@/services/studyMath";
import type { TrackPoint } from "@/services/runMath";

let ready = false;
const ensureTable = () => {
  if (ready) return;
  db.execSync(`
    CREATE TABLE IF NOT EXISTS study_queue (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      started_at INTEGER NOT NULL
    );
  `);
  ready = true;
};

const notSetUp = (e: unknown) => e instanceof RpcError && e.notSetUp;

// ---------- Runs started ----------

/** Called when a run starts. Never throws: the run matters more than the log. */
export const enqueueRunStart = (userId: string, runId: string, startedAt: number) => {
  try {
    ensureTable();
    db.runSync("INSERT OR IGNORE INTO study_queue (id, user_id, started_at) VALUES (?, ?, ?)", [
      runId,
      userId,
      startedAt,
    ]);
  } catch (e) {
    console.warn("Study log: run start not queued:", e);
  }
};

/** Sends queued run starts for this user. Stops quietly when offline. */
export const flushStudyQueue = async (userId: string) => {
  ensureTable();
  const rows = db.getAllSync<{ id: string; started_at: number }>(
    "SELECT id, started_at FROM study_queue WHERE user_id = ? ORDER BY started_at",
    [userId],
  );
  for (const r of rows) {
    try {
      await callRpc("log_run_start", { p_id: r.id, p_started_at: new Date(r.started_at).toISOString() });
      db.runSync("DELETE FROM study_queue WHERE id = ?", [r.id]);
    } catch (e) {
      // Not set up on this server (24 not run) or offline: keep them for later.
      if (!notSetUp(e)) console.warn("Study log: run starts not sent yet:", e);
      return;
    }
  }
};

// ---------- A run was kept ----------

/**
 * Sends a kept run's one-minute paces and Ghost type. Runs after finish_run
 * (the server checks the run is saved). Skipped when 24 isn't run yet.
 */
export const sendKeptRun = async (run: {
  id: string;
  path: TrackPoint[];
  ghostType: string | null;
  model: DecayModel | null;
}) => {
  try {
    await callRpc("log_run_kept", {
      p_id: run.id,
      p_ghost_type: run.ghostType,
      p_segments: studySegments(run.path, run.model),
    });
  } catch (e) {
    if (notSetUp(e)) return;
    throw e;
  }
};

// ---------- Which Ghost (research team's setting) ----------

/**
 * Asks the server which Ghost this account gets and caches it on the phone.
 * The arm is never sent: only "static Ghost only" or "the usual rules".
 * Offline, the last answer stays in use.
 */
export const refreshStudyMode = async () => {
  try {
    const r = await callRpc<{ enrolled: boolean; ghost_mode: "static" | "normal" }>("get_my_study");
    await updateLocalSettings({ studyGroup: r.ghost_mode === "static" ? "static" : "none", inStudy: !!r.enrolled });
  } catch (e) {
    if (!notSetUp(e)) console.warn("Study mode not refreshed:", e);
  }
};

// ---------- Ghost history on a new phone ----------

/**
 * When this phone has no Ghost history from the last 28 days, rebuilds it
 * from the paces backed up on the server. Best effort, once per sign-in.
 */
export const restoreGhostHistory = async () => {
  try {
    const since = Date.now() - 28 * 24 * 60 * 60 * 1000;
    const local = db.getFirstSync<{ n: number }>("SELECT COUNT(*) AS n FROM ghost_runs WHERE date >= ?", [since]);
    if ((local?.n ?? 0) > 0) return;
    const runs = await callRpc<ServerHistoryRun[]>("get_my_ghost_history", { p_days: 28 });
    let n = 0;
    for (const s of runs ?? []) {
      const run = runFromSegments(s, n);
      if (!run) continue;
      db.runSync(
        "INSERT INTO ghost_runs (date, distance, duration, avg_speed, path_data) VALUES (?, ?, ?, ?, ?)",
        [run.date, Math.floor(run.distance), run.duration, Number(run.avg_speed.toFixed(2)), run.path_data],
      );
      n++;
    }
    if (n) console.log(`Ghost history restored: ${n} runs from the server.`);
  } catch (e) {
    if (!notSetUp(e)) console.warn("Ghost history not restored:", e);
  }
};
