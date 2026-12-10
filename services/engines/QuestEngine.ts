/**
 * ============================================================
 * QUEST ENGINE — Karela Mission Generation & Lifecycle
 * ============================================================
 *
 * Quest lifecycle on the phone:
 * 1. First-week quests (onboarding service, days 1 to 7).
 * 2. Daily, weekly and monthly quests: made on the server from written
 *    templates sized to the user (supabase/32_quest_templates.sql,
 *    docs/MISSION_DESIGN.md). No AI call.
 * 3. Expiry of stale quests, claiming, and the Home completion widget.
 */

import {
  getMissions,
  MissionRow,
  updateMission,
} from "../database/supabase/missions";
import { setStats } from "../database/supabase/profiles";
import { callRpc } from "../rpc";
import {
  assignOnboardingQuest,
  getOnboardingDay,
  shouldAssignOnboardingQuest,
} from "../onboarding";
import type { UserProfile } from "@/context/AuthContext";

/** The profile stats quest code reads; any of them can be missing on an old profile. */
export type QuestStats = Partial<UserProfile["stats"]> | null | undefined;
import { messageOf } from "@/services/errorInfo";
import { generateMyQuests } from "@/services/questPrefs";

// ============================================================
// TYPES
// ============================================================

export type QuestFrequency = "daily" | "weekly" | "monthly" | "limited";
export type QuestCategory = "solo" | "team";
export type QuestType = "distance" | "speed" | "civic" | "social" | "streak";

export interface GenerationResult {
  generated: string[];     // IDs or titles of quests generated
  skipped: string[];       // Reasons for skipped generations
  errors: string[];        // Any errors encountered
}

export interface QuestEngineConfig {
  userId: string;
  stats: QuestStats;
}

// ============================================================
// CONSTANTS
// ============================================================

// Expiration windows (hours)
const EXPIRATION_HOURS: Record<QuestFrequency, number> = {
  daily: 24,
  weekly: 168,     // 7 days
  monthly: 720,    // 30 days
  limited: 48,     // 2 days for special events
};


// ============================================================
// CORE ENGINE
// ============================================================

/** One generation per user at a time: concurrent callers share the same run. */
const inFlight = new Map<string, Promise<GenerationResult>>();

export const QuestEngine = {
  /**
   * Main generation entry point. Only Home calls it (app/drawer/dashboard.tsx).
   * If a run is already going for this user, callers get that same run,
   * so two screens loading at once can't add the same quest twice.
   */
  generateQuests: (config: QuestEngineConfig): Promise<GenerationResult> => {
    const key = config.userId;
    const running = inFlight.get(key);
    if (running) return running;
    const run = QuestEngine.runGeneration(config).finally(() => inFlight.delete(key));
    inFlight.set(key, run);
    return run;
  },

  /** Handles all frequencies in one pass. Use generateQuests, not this. */
  runGeneration: async (config: QuestEngineConfig): Promise<GenerationResult> => {
    const { userId, stats } = config;
    const result: GenerationResult = { generated: [], skipped: [], errors: [] };

    if (!userId || !stats) {
      result.errors.push("Missing userId or stats");
      return result;
    }

    const now = new Date();
    // Local day key — toISOString() would use UTC, which in UTC+8 rolls the
    // "day" over at 08:00 local time and disagrees with weekKey/monthKey below.
    const todayKey = getDayKey(now);
    const weekKey = getWeekKey(now);
    const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;

    // --- Check onboarding first ---
    if (shouldAssignOnboardingQuest(stats)) {
      try {
        const assigned = await assignOnboardingQuest(userId, stats);
        if (assigned) {
          result.generated.push("onboarding_quest");
          return result; // During onboarding, only assign onboarding quests
        }
      } catch (err) {
        result.errors.push(`Onboarding: ${messageOf(err)}`);
      }
    }

    // If still in onboarding arc, don't generate regular quests
    if (getOnboardingDay(stats) !== null) {
      result.skipped.push("Still in onboarding arc — skipping regular generation");
      return result;
    }

    // --- DAILY, WEEKLY, MONTHLY ---
    // The server picks a written template for each period and sizes it for
    // this user (supabase/32_quest_templates.sql, docs/MISSION_DESIGN.md).
    // No AI call; it does nothing for a period that already has its quest.
    if (stats.last_daily_reset !== todayKey || stats.last_weekly_reset !== weekKey || stats.last_monthly_reset !== monthKey) {
      try {
        const made = await generateMyQuests();
        result.generated.push(...made.made.map((m) => `${m.period}:${m.template}`));
        await setStats(userId, { last_daily_reset: todayKey, last_weekly_reset: weekKey, last_monthly_reset: monthKey });
      } catch (err) {
        result.errors.push(`Quests: ${messageOf(err)}`);
      }
    } else {
      result.skipped.push("This period's quests are already made");
    }

    // --- EXPIRE OLD QUESTS ---
    try {
      const expired = await QuestEngine.expireStaleQuests(userId);
      if (expired > 0) {
        result.generated.push(`expired_${expired}_quests`);
      }
    } catch (err) {
      result.errors.push(`Expiration: ${messageOf(err)}`);
    }

    return result;
  },

  /**
   * Expires missions that have exceeded their time window.
   * Returns the count of expired missions.
   */
  expireStaleQuests: async (userId: string): Promise<number> => {
    const activeMissions = await getMissions(userId, { status: "active" });
    const now = Date.now();
    let expiredCount = 0;

    for (const mission of activeMissions) {
      // A first-week quest stays until it's done; it carries over day to day.
      if (mission.onboarding_day) continue;
      const createdAt = new Date(mission.created_at).getTime();
      const frequency = (mission.frequency as QuestFrequency) || "daily";
      const maxAgeMs = EXPIRATION_HOURS[frequency] * 60 * 60 * 1000;

      if (now - createdAt > maxAgeMs) {
        await updateMission(mission.id, { status: "expired" });
        expiredCount++;
      }
    }

    return expiredCount;
  },

  /**
   * Claims a completed quest — awards XP, gems, and updates stats.
   * Returns the total XP awarded (after streak multiplier).
   *
   * The server checks the goal and pays in one step (claim_mission,
   * supabase/15_server_rewards.sql), and first-week quests move onboarding to
   * the next day. Its refusals ("Finish the quest goal first...") are thrown
   * as RpcError with a message for the user. The old phone-side claim was
   * removed (QA M-13): the app can no longer write XP or quest status itself.
   */
  claimQuest: async (
    _userId: string,
    missionId: string,
    _mission: { xpReward: number; type?: string; frequency?: string },
    _streak: number
  ): Promise<{ xpAwarded: number; gemsAwarded: number }> => {
    const r = await callRpc<{ xp: number; gems: number }>("claim_mission", { p_mission: missionId });
    return { xpAwarded: r.xp, gemsAwarded: r.gems };
  },

  /**
   * Gets quest completion stats for the dashboard widget.
   */
  getCompletionStats: async (
    userId: string
  ): Promise<{
    overallCompletion: number;
    activeQuests: { id: string; mission: string; progress: number; xp: number }[];
    totalActive: number;
    totalCompleted: number;
  }> => {
    const active = await getMissions(userId, { status: "active" });

    const quests = active.map((m) => ({
      id: m.id,
      mission: m.title || "Unknown Mission",
      progress: m.target_value > 0 ? Number(m.current_value || 0) / m.target_value : 0,
      xp: m.xp_reward,
    }));

    // Overall = average progress across all active quests
    const overallCompletion =
      quests.length > 0
        ? quests.reduce((sum, q) => sum + Math.min(1, q.progress), 0) / quests.length
        : 0;

    // Count completed this week (claimed missions)
    const weekStart = getWeekStartDate(new Date());
    // We approximate by checking missions that exist — real count is from claimed
    const totalCompleted = active.filter(
      (m) => Number(m.current_value || 0) >= m.target_value
    ).length;

    return {
      overallCompletion,
      activeQuests: quests.slice(0, 5), // Top 5 for the widget
      totalActive: active.length,
      totalCompleted,
    };
  },
};

// ============================================================
// UTILITIES
// ============================================================

/**
 * Returns a local-timezone day key like "2026-07-31".
 * Deliberately NOT toISOString(), which is UTC and would roll the day over at
 * 08:00 local time in the Philippines (UTC+8).
 */
function getDayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Returns ISO week key like "2026-W26".
 * Uses the ISO week-YEAR (not the calendar year) so the last days of December
 * that belong to week 1 of the next year don't collide with the current year's
 * week 1 — a collision would skip a week of quest generation.
 */
function getWeekKey(date: Date): string {
  const { year, week } = getISOWeekParts(date);
  return `${year}-W${String(week).padStart(2, "0")}`;
}

/**
 * Canonical ISO-8601 week/week-year computation.
 * Normalizes to UTC midnight first: keeping the input's time-of-day makes the
 * day delta fractional, which Math.ceil then rounds up into the next week.
 */
function getISOWeekParts(date: Date): { year: number; week: number } {
  const d = new Date(
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())
  );
  // Shift to the Thursday of this ISO week; its year is the ISO week-year.
  const dayNum = d.getUTCDay() || 7; // Mon=1 .. Sun=7
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const isoYear = d.getUTCFullYear();
  const yearStart = Date.UTC(isoYear, 0, 1);
  const week = Math.ceil(((d.getTime() - yearStart) / 86400000 + 1) / 7);
  return { year: isoYear, week };
}

/**
 * Returns the Monday of the current week.
 */
function getWeekStartDate(date: Date): Date {
  const d = new Date(date.getTime());
  const day = d.getDay() || 7; // Make Sunday = 7
  d.setDate(d.getDate() - day + 1);
  d.setHours(0, 0, 0, 0);
  return d;
}

export default QuestEngine;
