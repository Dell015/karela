/**
 * Civic reports made without a connection (the paper: "storing runs and
 * reports locally and syncing once a connection is restored").
 *
 * Every report goes through here. It gets an id and is saved on the phone
 * first, with a copy of its photo, then sent. If there's no connection it
 * waits and is sent later, keeping the time the photo was taken
 * (supabase/25_offline_civic_reports.sql): the 72-hour consensus window and
 * "once a day" use when the report was made. The id makes a retry
 * harmless. A report more than 3 days old can't help any more and is
 * dropped when it's finally sent.
 */
import * as FileSystem from "expo-file-system/legacy";
import { db } from "@/services/database/sqlite/database";
import {
  submitCivicReport,
  uploadCivicPhoto,
  type CivicCategory,
  type SubmitReportResult,
} from "@/services/engines/CivicEngine";
import { uuid } from "@/services/uuid";

type Row = {
  id: string;
  user_id: string;
  latitude: number;
  longitude: number;
  category: CivicCategory;
  heading: number | null;
  photo_file: string;
  photo_path: string | null;
  reported_at: number;
};

let ready = false;
const ensureTable = () => {
  if (ready) return;
  db.execSync(`
    CREATE TABLE IF NOT EXISTS civic_outbox (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      category TEXT NOT NULL,
      heading REAL,
      photo_file TEXT NOT NULL,
      photo_path TEXT,
      reported_at INTEGER NOT NULL
    );
  `);
  ready = true;
};

const DIR = `${FileSystem.documentDirectory}civic-outbox/`;

const forget = async (row: Row) => {
  db.runSync("DELETE FROM civic_outbox WHERE id = ?", [row.id]);
  await FileSystem.deleteAsync(row.photo_file, { idempotent: true }).catch(() => {});
};

/** Saves a report on the phone (with a copy of its photo) and returns its row. */
export const saveReport = async (
  userId: string,
  r: { latitude: number; longitude: number; category: CivicCategory; heading?: number | null; photoUri: string },
): Promise<Row> => {
  ensureTable();
  const id = uuid();
  await FileSystem.makeDirectoryAsync(DIR, { intermediates: true }).catch(() => {});
  const photo_file = `${DIR}${id}.jpg`;
  await FileSystem.copyAsync({ from: r.photoUri, to: photo_file });
  const row: Row = {
    id,
    user_id: userId,
    latitude: r.latitude,
    longitude: r.longitude,
    category: r.category,
    heading: Number.isFinite(r.heading) ? Number(r.heading) : null,
    photo_file,
    photo_path: null,
    reported_at: Date.now(),
  };
  db.runSync(
    "INSERT INTO civic_outbox (id, user_id, latitude, longitude, category, heading, photo_file, photo_path, reported_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    [row.id, row.user_id, row.latitude, row.longitude, row.category, row.heading, row.photo_file, null, row.reported_at],
  );
  return row;
};

export type SendOutcome =
  | { status: "sent"; result: SubmitReportResult; category: CivicCategory }
  | { status: "waiting" }
  | { status: "refused"; message: string };

/** Tries to send one saved report: photo first, then the report. */
export const sendReport = async (row: Row): Promise<SendOutcome> => {
  let path = row.photo_path;
  if (!path) {
    path = await uploadCivicPhoto(row.user_id, row.photo_file, row.id);
    if (!path) return { status: "waiting" };
    db.runSync("UPDATE civic_outbox SET photo_path = ? WHERE id = ?", [path, row.id]);
  }
  const result = await submitCivicReport(
    row.user_id,
    row.latitude,
    row.longitude,
    row.category,
    path,
    row.heading ?? undefined,
    { reportedAt: row.reported_at, reportId: row.id },
  );
  if (result.success) {
    await forget(row);
    return { status: "sent", result, category: row.category };
  }
  if (result.error === "offline") return { status: "waiting" };
  // Refused for good (already reported today, too old, ...): drop it.
  await forget(row);
  return { status: "refused", message: result.message || "This report couldn't be sent." };
};

/** Sends every report waiting on this phone for this user, oldest first. */
export const flushCivicOutbox = async (userId: string): Promise<SendOutcome[]> => {
  ensureTable();
  const rows = db.getAllSync<Row>("SELECT * FROM civic_outbox WHERE user_id = ? ORDER BY reported_at", [userId]);
  const out: SendOutcome[] = [];
  for (const row of rows) {
    const o = await sendReport(row);
    out.push(o);
    if (o.status === "waiting") break; // still offline: try again later
  }
  return out;
};

export const pendingReportCount = (userId: string): number => {
  ensureTable();
  return db.getFirstSync<{ n: number }>("SELECT COUNT(*) AS n FROM civic_outbox WHERE user_id = ?", [userId])?.n ?? 0;
};
