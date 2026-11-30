import { db } from "@/services/database/sqlite/database";
import { callRpc, RpcError } from "@/services/rpc";
import { uuid } from "@/services/uuid";

/**
 * Indoor sessions (gym, treadmill, home workouts).
 *
 * Kept on the phone only, in the same SQLite database as the run outbox.
 * With INDOOR_REWARDS off (the default) nothing here reaches the account.
 * With it on, a finished session is sent to finish_indoor_session()
 * (supabase/16_indoor_sessions.sql), which works out the XP on the server.
 * The id is a UUID, so a retry is saved and paid once. If the phone is
 * offline, or 16 hasn't been run, the session stays on the phone and is
 * tried again the next time the screen opens.
 *
 * Turn it on only after 16 has been run on the app's Supabase project.
 *
 * Time is worked out from timestamps, not a ticking counter, so a session
 * keeps counting correctly if the app is closed or the screen is locked.
 */

export const INDOOR_REWARDS = false;

export type IndoorType = "treadmill" | "strength" | "cardio" | "class";
export type IndoorState = "active" | "paused" | "done";

export const INDOOR_TYPES: { key: IndoorType; label: string; icon: "walk" | "barbell" | "bicycle" | "people" }[] = [
  { key: "treadmill", label: "Treadmill", icon: "walk" },
  { key: "strength", label: "Strength", icon: "barbell" },
  { key: "cardio", label: "Cardio machines", icon: "bicycle" },
  { key: "class", label: "Class", icon: "people" },
];

export const typeLabel = (t: string) => INDOOR_TYPES.find((x) => x.key === t)?.label ?? "Workout";

export interface IndoorSession {
  id: string;
  userId: string;
  type: IndoorType;
  state: IndoorState;
  startedAt: number;
  /** Milliseconds counted before the current stretch (kept while paused). */
  bankedMs: number;
  /** When the current stretch began; null while paused or done. */
  resumedAt: number | null;
  endedAt: number | null;
  /** How hard it felt, 1 (easy) to 5 (all out). */
  effort: number | null;
  /** Treadmill distance, typed in by the user. Not measured by the phone. */
  distanceM: number | null;
  /** true once the server has the session (always false while INDOOR_REWARDS is off). */
  synced: boolean;
  /** XP the server paid, once synced. */
  xp: number | null;
}

type Row = {
  id: string;
  user_id: string;
  type: IndoorType;
  state: IndoorState;
  started_at: number;
  banked_ms: number;
  resumed_at: number | null;
  ended_at: number | null;
  effort: number | null;
  distance_m: number | null;
  synced: number;
  xp: number | null;
};

let ready = false;
const ensureTable = () => {
  if (ready) return;
  db.execSync(`
    CREATE TABLE IF NOT EXISTS indoor_sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      type TEXT NOT NULL,
      state TEXT NOT NULL,
      started_at INTEGER NOT NULL,
      banked_ms INTEGER NOT NULL DEFAULT 0,
      resumed_at INTEGER,
      ended_at INTEGER,
      effort INTEGER,
      distance_m INTEGER,
      updated_at INTEGER NOT NULL,
      synced INTEGER NOT NULL DEFAULT 0,
      xp INTEGER
    );
  `);
  // A table made before these two columns existed gets them here.
  for (const col of ["synced INTEGER NOT NULL DEFAULT 0", "xp INTEGER"]) {
    try {
      db.execSync(`ALTER TABLE indoor_sessions ADD COLUMN ${col}`);
    } catch {
      // already there
    }
  }
  ready = true;
};

const fromRow = (r: Row): IndoorSession => ({
  id: r.id,
  userId: r.user_id,
  type: r.type,
  state: r.state,
  startedAt: r.started_at,
  bankedMs: r.banked_ms,
  resumedAt: r.resumed_at,
  endedAt: r.ended_at,
  effort: r.effort,
  distanceM: r.distance_m,
  synced: r.synced === 1,
  xp: r.xp,
});

/** Whole seconds counted so far, not counting time spent paused. */
export const elapsedSeconds = (s: IndoorSession, now = Date.now()): number => {
  const running = s.resumedAt != null ? Math.max(0, now - s.resumedAt) : 0;
  return Math.floor((s.bankedMs + running) / 1000);
};

/** Starts a session. Any older unfinished one is dropped, as with runs. */
export const startIndoorSession = (userId: string, type: IndoorType): IndoorSession => {
  ensureTable();
  const id = uuid();
  const now = Date.now();
  db.runSync("DELETE FROM indoor_sessions WHERE user_id = ? AND state != 'done'", [userId]);
  db.runSync(
    "INSERT INTO indoor_sessions (id, user_id, type, state, started_at, banked_ms, resumed_at, updated_at) VALUES (?, ?, ?, 'active', ?, 0, ?, ?)",
    [id, userId, type, now, now, now],
  );
  return getIndoorSession(id)!;
};

export const getIndoorSession = (id: string): IndoorSession | null => {
  ensureTable();
  const r = db.getFirstSync<Row>("SELECT * FROM indoor_sessions WHERE id = ?", [id]);
  return r ? fromRow(r) : null;
};

/** A session that was started and not finished, e.g. after the app was closed. */
export const getOpenIndoorSession = (userId: string): IndoorSession | null => {
  ensureTable();
  const r = db.getFirstSync<Row>(
    "SELECT * FROM indoor_sessions WHERE user_id = ? AND state != 'done' ORDER BY started_at DESC LIMIT 1",
    [userId],
  );
  return r ? fromRow(r) : null;
};

export const pauseIndoorSession = (id: string) => {
  const s = getIndoorSession(id);
  if (!s || s.state !== "active") return;
  const now = Date.now();
  db.runSync("UPDATE indoor_sessions SET state = 'paused', banked_ms = ?, resumed_at = NULL, updated_at = ? WHERE id = ?", [
    s.bankedMs + (s.resumedAt != null ? Math.max(0, now - s.resumedAt) : 0),
    now,
    id,
  ]);
};

export const resumeIndoorSession = (id: string) => {
  const s = getIndoorSession(id);
  if (!s || s.state !== "paused") return;
  const now = Date.now();
  db.runSync("UPDATE indoor_sessions SET state = 'active', resumed_at = ?, updated_at = ? WHERE id = ?", [now, now, id]);
};

/** Ends the session. Time is fixed now; effort and distance come from the summary. */
export const stopIndoorSession = (id: string) => {
  const s = getIndoorSession(id);
  if (!s || s.state === "done") return;
  const now = Date.now();
  const banked = s.bankedMs + (s.resumedAt != null ? Math.max(0, now - s.resumedAt) : 0);
  db.runSync(
    "UPDATE indoor_sessions SET state = 'done', banked_ms = ?, resumed_at = NULL, ended_at = ?, updated_at = ? WHERE id = ?",
    [banked, now, now, id],
  );
};

/** Effort is clamped to 1 to 5; distance to 0 to 100 km. Both are optional. */
export const saveIndoorDetails = (id: string, effort: number | null, distanceKm: number | null) => {
  const e = effort == null ? null : Math.min(5, Math.max(1, Math.round(effort)));
  const d = distanceKm == null || !Number.isFinite(distanceKm) ? null : Math.round(Math.min(100, Math.max(0, distanceKm)) * 1000);
  db.runSync("UPDATE indoor_sessions SET effort = ?, distance_m = ?, updated_at = ? WHERE id = ?", [e, d, Date.now(), id]);
};

export const discardIndoorSession = (id: string) => {
  ensureTable();
  db.runSync("DELETE FROM indoor_sessions WHERE id = ?", [id]);
};

export const listIndoorSessions = (userId: string, limit = 20): IndoorSession[] => {
  ensureTable();
  return db
    .getAllSync<Row>("SELECT * FROM indoor_sessions WHERE user_id = ? AND state = 'done' ORDER BY started_at DESC LIMIT ?", [
      userId,
      limit,
    ])
    .map(fromRow);
};

export const formatClock = (totalSeconds: number): string => {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
};

/** Shortest workout worth saving. Shorter ones were usually a mistaken tap. */
export const MIN_INDOOR_SECONDS = 60;

/** For history and summaries: "45 s", "12 min", "1 h 5 min". The live timer uses formatClock. */
export const durationText = (totalSeconds: number): string => {
  const t = Math.max(0, Math.round(totalSeconds));
  if (t < 60) return `${t} s`;
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  if (h === 0) return `${m} min`;
  return m > 0 ? `${h} h ${m} min` : `${h} h`;
};

let syncing = false;

/**
 * Sends finished sessions the server hasn't seen, oldest first, and returns
 * the XP it paid in this call. Stops quietly on the first failure (offline,
 * or 16 not run yet) and leaves the rest for next time.
 */
export const syncIndoorSessions = async (userId: string): Promise<number> => {
  if (!INDOOR_REWARDS || !userId || syncing) return 0;
  ensureTable();
  syncing = true;
  let gained = 0;
  try {
    const rows = db.getAllSync<Row>(
      "SELECT * FROM indoor_sessions WHERE user_id = ? AND state = 'done' AND synced = 0 ORDER BY started_at ASC LIMIT 20",
      [userId],
    );
    for (const r of rows) {
      try {
        const res = await callRpc<{ saved: boolean; xp?: number }>("finish_indoor_session", {
          p_id: r.id,
          p_type: r.type,
          p_seconds: Math.floor(r.banked_ms / 1000),
          p_effort: r.effort,
          p_distance_m: r.distance_m,
          p_started_at: new Date(r.started_at).toISOString(),
        });
        const xp = res?.saved ? Math.max(0, Math.floor(res.xp ?? 0)) : null;
        db.runSync("UPDATE indoor_sessions SET synced = 1, xp = COALESCE(?, xp), updated_at = ? WHERE id = ?", [
          xp,
          Date.now(),
          r.id,
        ]);
        gained += xp ?? 0;
      } catch (e) {
        // Not switched on yet, or offline: try again later. A rejected
        // session (RpcError with a message) would fail forever, so mark it done.
        if (e instanceof RpcError && !e.notSetUp && !/offline|went wrong/i.test(e.message)) {
          db.runSync("UPDATE indoor_sessions SET synced = 1, updated_at = ? WHERE id = ?", [Date.now(), r.id]);
          continue;
        }
        break;
      }
    }
  } finally {
    syncing = false;
  }
  return gained;
};
