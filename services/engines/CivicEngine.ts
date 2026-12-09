/**
 * ============================================================
 * CIVIC ENGINE — Karela Distributed Urban Sensing
 * ============================================================
 *
 * Thesis Component: DBSCAN-Inspired Spatial Consensus + Temporal Decay
 * Research Question (RQ2): "Does a geospatial crowdsourcing system that scales
 *   Civic Quest complexity from individual reports to collaborative multi-user
 *   verification tasks produce higher civic participation rates and lower
 *   false-report rates compared to a flat single-submission reporting system?"
 *
 * Architecture:
 * - Users submit reports (photo + GPS + category) during runs
 * - Reports cluster spatially via ST_DWithin() (PostGIS)
 * - 3+ independent reporters within ε radius + time window → node verified
 * - Verified nodes decay over time: C(t) = C_0 × e^(−μ × (t − t_verified))
 * - Reconfirmation resets the decay timer
 *
 * Node Lifecycle:
 *   Pending → Verified → Aging → Expired
 *                ↑                    |
 *                └─── Reconfirmed ────┘
 */

import { decode } from "base64-arraybuffer";
import type { IoniconName } from "../iconName";
import { isTransientNetworkError, logRequestError } from "../networkErrors";
import * as FileSystem from "expo-file-system/legacy";
import { supabase } from "../database/supabase/config";

// ============================================================
// TYPES
// ============================================================

export type CivicCategory =
  | "trash"
  | "flooding"
  | "drain_blockage"
  | "damaged_infrastructure"
  | "unsafe_area";

export type NodeStatus = "pending" | "verified" | "aging" | "expired";

export interface CivicNode {
  id: string;
  location: unknown; // PostGIS GEOGRAPHY; read latitude/longitude instead
  latitude: number;
  longitude: number;
  category: CivicCategory;
  status: NodeStatus;
  confidence: number;
  decay_rate: number;
  report_count: number;
  first_reported: string;
  verified_at: string | null;
  last_confirmed: string | null;
  created_by: string;
  zone_name: string | null;
}

export interface CivicReport {
  id: string;
  user_id: string;
  node_id: string;
  category: CivicCategory;
  photo_url: string | null;
  created_at: string;
}

export type CivicRewardNote =
  | "paid"
  | "pending"
  | "not_independent"
  | "unpaid_category"
  | "daily_limit"
  | "already_paid"
  | "already_sent";

export interface SubmitReportResult {
  success: boolean;
  report_id?: string;
  node_id?: string;
  consensus_reached?: boolean;
  node_status?: NodeStatus;
  /**
   * Paid by the server (supabase/15_server_rewards.sql). Missing before 15.
   * From 18 on it's always there, with a note: nothing is paid until the
   * report is verified by independent people (supabase/18_civic_anti_farming.sql).
   */
  reward?: { xp: number; gems: number; note?: CivicRewardNote };
  /** 18: whether this report counts toward the 3 independent reporters. */
  counted?: boolean;
  error?: string;
  message?: string;
}

// ============================================================
// CONSTANTS
// ============================================================

// Labels match the landing page's report screen. The ids are stored in the
// database, so never rename an id, only its label.
export const CIVIC_CATEGORIES: { id: CivicCategory; label: string; icon: IoniconName }[] = [
  { id: "trash", label: "Trash", icon: "trash-outline" },
  { id: "flooding", label: "Flooding", icon: "water-outline" },
  { id: "drain_blockage", label: "Drain blockage", icon: "warning-outline" },
  { id: "damaged_infrastructure", label: "Road damage", icon: "construct-outline" },
  { id: "unsafe_area", label: "Unsafe area", icon: "alert-circle-outline" },
];

export const getCategoryLabel = (id: string): string =>
  CIVIC_CATEGORIES.find((c) => c.id === id)?.label ?? id;

// Category-specific decay rates (μ) — matches the SQL function
export const DECAY_RATES: Record<CivicCategory, number> = {
  trash: 0.15,                    // Cleared within days
  flooding: 0.08,                 // Seasonal, variable
  drain_blockage: 0.08,           // Medium
  damaged_infrastructure: 0.03,   // Persists weeks/months
  unsafe_area: 0.05,              // Medium-slow
};

// Spatial consensus parameters
export const CONSENSUS_CONFIG = {
  EPSILON_METERS: 25,       // Radius for cluster membership
  MIN_REPORTS: 3,           // Minimum independent reporters needed
  TIME_WINDOW_HOURS: 72,    // Reports must arrive within this window
};

/**
 * Plain-language progress toward verification, like the site's
 * "2 of 3 reports. One more verifies it."
 */
export const describeConsensus = (
  reportCount: number,
  minReports: number = CONSENSUS_CONFIG.MIN_REPORTS,
): string => {
  const count = Math.max(0, Math.min(reportCount, minReports));
  const left = minReports - count;
  if (left <= 0) return `${minReports} of ${minReports} reports. Verified by neighbours.`;
  const more = left === 1 ? "One more report verifies it." : `${left} more reports verify it.`;
  return `${count} of ${minReports} reports here. ${more}`;
};

// ============================================================
// PUBLIC API
// ============================================================

/**
 * Reads how many people have reported a node. submit_civic_report does not
 * return this, and logged-in users may read civic_nodes (05_lock_down_civic.sql
 * keeps SELECT). Returns null if it cannot be read (offline, etc).
 */
export const getNodeReportCount = async (nodeId: string): Promise<number | null> => {
  const { data, error } = await supabase
    .from("civic_nodes")
    .select("report_count")
    .eq("id", nodeId)
    .single();
  if (error || data == null) return null;
  return Number(data.report_count);
};

/**
 * Submits a civic report.
 * Handles node creation/clustering + consensus check server-side.
 * Returns whether consensus was reached (node promoted to verified).
 * Also syncs progress to any active civic quests.
 */
export const submitCivicReport = async (
  userId: string,
  latitude: number,
  longitude: number,
  category: CivicCategory,
  photoUrl?: string,
  deviceHeading?: number,
  /**
   * For reports sent later (services/civicOutbox.ts, 25_offline_civic_reports.sql):
   * when the photo was taken, and the id made on the phone, so a retry is
   * never counted twice.
   */
  sent?: { reportedAt: number; reportId: string },
): Promise<SubmitReportResult> => {
  const { data, error } = await supabase.rpc("submit_civic_report", {
    p_user_id: userId,
    p_latitude: latitude,
    p_longitude: longitude,
    p_category: category,
    p_photo_url: photoUrl ?? null,
    p_device_heading: deviceHeading ?? null,
    p_epsilon_meters: CONSENSUS_CONFIG.EPSILON_METERS,
    ...(sent ? { p_reported_at: new Date(sent.reportedAt).toISOString(), p_report_id: sent.reportId } : {}),
  });

  if (error) {
    // No connection: the caller keeps the report and sends it later.
    if (isTransientNetworkError(error)) return { success: false, error: "offline" };
    logRequestError("Civic report submission failed:", error);
    // The server's own words ("Take a photo of the issue...") reach the user.
    return { success: false, error: "refused", message: error.message };
  }

  const result = data as SubmitReportResult;

  // Civic quest progress is added by the server with the reward (15_).
  return result;
};

/**
 * Fetches civic nodes near a given location (for map overlay).
 * The get_nearby_nodes RPC now returns explicit latitude/longitude columns.
 */
export const getNearbyNodes = async (
  latitude: number,
  longitude: number,
  radiusMeters: number = 500,
  statusFilter?: NodeStatus
): Promise<CivicNode[]> => {
  const { data, error } = await supabase.rpc("get_nearby_nodes", {
    p_latitude: latitude,
    p_longitude: longitude,
    p_radius_meters: radiusMeters,
    p_status: statusFilter ?? null,
  });

  if (error) {
    logRequestError("Failed to fetch nearby nodes:", error);
    return [];
  }

  // RPC returns latitude/longitude as plain floats (via ST_Y/ST_X)
  return ((data || []) as (Omit<CivicNode, "latitude" | "longitude"> & { latitude: number | string; longitude: number | string })[]).map((node) => ({
    ...node,
    latitude: Number(node.latitude),
    longitude: Number(node.longitude),
  }));
};

/**
 * Uploads a civic report photo to Supabase Storage.
 * Returns the photo's storage path (civic-photos/<user id>/<time>.jpg), or
 * null on failure. The bucket is private (21_civic_privacy.sql), so there is
 * no public URL; the path is what goes into civic_reports.photo_url.
 */
export const uploadCivicPhoto = async (
  userId: string,
  fileUri: string,
  /** File name to use (the report id), so a retried upload replaces itself. */
  name?: string,
): Promise<string | null> => {
  try {
    // Read the local file as base64, then convert to ArrayBuffer for upload
    const base64 = await FileSystem.readAsStringAsync(fileUri, {
      encoding: FileSystem.EncodingType.Base64,
    });
    const arrayBuffer = decode(base64);

    const filePath = `${userId}/${name ?? Date.now()}.jpg`;

    const { error } = await supabase.storage
      .from("civic-photos")
      .upload(filePath, arrayBuffer, {
        contentType: "image/jpeg",
        upsert: false,
      });

    if (error) {
      // A retry of an upload that already finished: the photo is there.
      const already = name && /already exists|duplicate|409/i.test(`${error.message} ${(error as { statusCode?: string }).statusCode ?? ""}`);
      if (!already) {
        logRequestError("Photo upload failed:", error);
        return null;
      }
    }

    return filePath;
  } catch (e) {
    logRequestError("Photo upload error:", e);
    return null;
  }
};

export type ReconfirmResult =
  | { ok: true }
  | { ok: false; reason: "too_far" | "already_today" | "daily_limit" | "not_active" | "error"; meters?: number; limit?: number };

/**
 * "Still there" on a verified or aging hazard: resets its decay. The server
 * counts it only within 50 m of the hazard, once per hazard per day, and 20
 * times a day per user (27_reconfirm_limits.sql). The position is checked,
 * not stored.
 */
export const reconfirmNode = async (
  nodeId: string,
  userId: string,
  at: { latitude: number; longitude: number } | null,
): Promise<ReconfirmResult> => {
  const { data, error } = await supabase.rpc("reconfirm_civic_node", {
    p_node_id: nodeId,
    p_user_id: userId,
    p_latitude: at?.latitude ?? null,
    p_longitude: at?.longitude ?? null,
  });
  if (error) {
    logRequestError("Reconfirmation failed:", error);
    return { ok: false, reason: "error" };
  }
  return data as ReconfirmResult;
};

/** What to tell the user when a "Still there" didn't count. */
export const reconfirmMessage = (r: ReconfirmResult): string | null => {
  if (r.ok) return null;
  switch (r.reason) {
    case "too_far": return `Get within ${r.meters ?? 50} m of it to confirm it's still there.`;
    case "already_today": return "You already confirmed this one today.";
    case "daily_limit": return `You've confirmed ${r.limit ?? 20} hazards today. Try again tomorrow.`;
    case "not_active": return "This hazard is no longer on the map.";
    default: return "Couldn't send that. Check your connection.";
  }
};

/**
 * Triggers temporal decay processing (call periodically or on app open).
 * In production this would be a Supabase Edge Function cron job.
 */
export const applyDecay = async (): Promise<number> => {
  const { data, error } = await supabase.rpc("apply_temporal_decay");

  if (error) {
    console.error("Temporal decay failed:", error);
    return 0;
  }

  return data as number;
};

/**
 * Gets all nodes for a user's civic contribution history.
 */
export const getUserReports = async (userId: string): Promise<CivicReport[]> => {
  const { data, error } = await supabase
    .from("civic_reports")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false });

  if (error) {
    console.error("Failed to fetch user reports:", error);
    return [];
  }

  return data || [];
};

/**
 * Calculates the Civic Contribution Score for a user.
 *
 * C = (XP_mission × S) + (V × CivicXP_base × B)
 *
 * Where:
 *   XP_mission = distance-based XP from the run
 *   S = streak multiplier
 *   V = verification status (0, 0.5, 1.0)
 *   CivicXP_base = base per category
 *   B = Bayanihan buff (1.0 baseline, 1.5 during emergency)
 */
export const calculateCivicScore = (
  distanceXP: number,
  streakMultiplier: number,
  verificationStatus: 0 | 0.5 | 1,
  category: CivicCategory,
  isBayanihanActive: boolean = false
): number => {
  const CIVIC_XP_BASE: Record<CivicCategory, number> = {
    trash: 100,
    flooding: 150,
    drain_blockage: 150,
    damaged_infrastructure: 200,
    unsafe_area: 175,
  };

  const bayanihanBuff = isBayanihanActive ? 1.5 : 1.0;
  const civicBase = CIVIC_XP_BASE[category] || 100;

  return Math.floor(
    (distanceXP * streakMultiplier) + (verificationStatus * civicBase * bayanihanBuff)
  );
};

// ============================================================
// UTILITIES
// ============================================================
// (coordinate parsing now handled server-side via ST_Y/ST_X in get_nearby_nodes)
