import React, { createContext, useContext, useEffect, useState } from "react";
import { AppState } from "react-native";
import { supabase } from "../services/database/supabase/config";
import {
    EDITABLE_STATS,
    getProfile,
    incrementStats,
    setStats,
    subscribeToProfile,
} from "../services/database/supabase/profiles";
import { applyStreakMultiplier } from "../services/streakMultiplier";
import { clearBuffs, getBuffs, refreshBuffs } from "../services/buffs";
import { getEffectiveStreak, settleStreak } from "../services/streakService";
import { flushTerritoryQueue, getTerritories } from "../services/territory";
import { syncRunOutbox, type SyncResult } from "../services/runOutbox";
import { refreshStudyMode, restoreGhostHistory } from "../services/studyLog";
import { flushCivicOutbox } from "../services/civicOutbox";
import { setAiConsent } from "../services/ai/aiService";

// 1. STYLED INTERFACE (unchanged — keeps the rest of the app compatible)
export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  username?: string;
  isVerified: boolean;
  profilePicture?: string;
  stats: {
    age: number;
    weight: number;
    height: number;
    bmi: number;
    level: number;
    xp: number;
    gems: number;
    streak_freeze_count: number;
    fitness_score: number;
    ghostWins: number;
    streak: number;
    longest_streak: number;
    last_active_date: string;
    total_distance_km: number;
    total_calories_burned: number;
    total_missions_completed: number;
    avg_pace_mins_km: number;
    target_weight: number;
    ai_notes: string;
    last_daily_reset?: string;
    last_weekly_reset?: string;
    last_monthly_reset?: string;
    /** "YYYY-MM-DD", latest Freeze/Repair/Shield day (server, migration 10). */
    streak_protected_through?: string;
  };
  settings: {
    units: "metric" | "imperial";
    notifications: boolean;
    /** Ani may send details to Google Gemini (QA M-11). Missing means yes (older accounts). */
    ai_consent?: boolean;
  };
  createdAt: string;
}

// Normalized user object so existing `user.uid` / `user.displayName` usages keep working.
interface AppUser {
  uid: string;
  email: string;
  displayName: string;
}

interface AuthContextType {
  user: AppUser | null;
  profile: UserProfile | null;
  loading: boolean;
  reloadProfile: () => Promise<void>;
  /** True when the last profile load failed (offline, server down). AuthGate shows a retry screen while there is no profile. */
  profileFailed: boolean;
  logout: () => Promise<void>;
  gainXP: (amount: number) => Promise<void>;
  syncProgression: () => Promise<void>;
  earnGems: (amount: number) => Promise<void>;
  /** Sends runs saved on this phone (services/runOutbox.ts). */
  syncRuns: () => Promise<SyncResult>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  profile: null,
  loading: true,
  reloadProfile: async () => {},
  profileFailed: false,
  logout: async () => {},
  gainXP: async () => {},
  syncProgression: async () => {},
  earnGems: async () => {},
  syncRuns: async () => ({ synced: 0, pending: 0 }),
});

const DEFAULT_STATS = {
  age: 20,
  weight: 70,
  height: 170,
  bmi: 24.2,
  level: 1,
  xp: 0,
  gems: 0,
  streak_freeze_count: 0,
  fitness_score: 1.0,
  ghostWins: 0,
  streak: 0,
  longest_streak: 0,
  last_active_date: new Date().toISOString(),
  total_distance_km: 0,
  total_calories_burned: 0,
  total_missions_completed: 0,
  avg_pace_mins_km: 0,
  target_weight: 70,
  ai_notes: "",
  last_daily_reset: "",
  last_weekly_reset: "",
  last_monthly_reset: "",
};

// Maps a Supabase profiles row → the app's UserProfile shape.
const mapRowToProfile = (row: any): UserProfile => ({
  uid: row.id,
  email: row.email || "",
  displayName: row.display_name || "New Strider",
  username: row.username,
  isVerified: row.is_verified ?? false,
  profilePicture: row.profile_picture,
  stats: { ...DEFAULT_STATS, ...(row.stats || {}) },
  settings: row.settings || { units: "metric", notifications: true },
  createdAt: row.created_at,
});

// If accumulated XP has crossed the 1000 threshold, roll it into levels
// and persist the correction. Returns true if a correction was applied.
//
// MUTEX: A module-level Set tracks which UIDs are currently being normalized.
// Concurrent calls (e.g. gainXP + realtime subscription firing at the same time)
// would both see xp >= 1000, both compute the same negative delta, and both apply
// it — driving XP deep into negative territory. The mutex makes the second call
// a no-op while the first is in flight.
const normalizingUIDs = new Set<string>();

const normalizeXP = async (uid: string, stats: any): Promise<boolean> => {
  const XP_THRESHOLD = 1000;
  const xp = Number(stats?.xp || 0);
  if (xp < XP_THRESHOLD) return false;

  // Skip if normalization is already running for this user
  if (normalizingUIDs.has(uid)) return false;
  normalizingUIDs.add(uid);

  try {
    // Re-read from DB right before writing so we always act on the latest value,
    // not a potentially stale snapshot passed in via `stats`.
    const fresh = await getProfile(uid);
    const freshXP = Number(fresh?.stats?.xp || 0);
    if (freshXP < XP_THRESHOLD) return false;

    const levelUps = Math.floor(freshXP / XP_THRESHOLD);
    // Atomic deltas rather than an absolute write: a concurrent XP award
    // (e.g. QuestEngine.claimQuest) would otherwise be silently overwritten.
    await incrementStats(uid, {
      xp: -levelUps * XP_THRESHOLD,
      level: levelUps,
    });
  } catch (e) {
    console.warn("XP normalization failed (non-fatal):", e);
  } finally {
    normalizingUIDs.delete(uid);
  }
  return true;
};

export const AuthProvider = ({ children }: { children: React.ReactNode }) => {
  const [user, setUser] = useState<AppUser | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);

  // QA M-11: Gemini calls follow the person's choice in Settings.
  const aiConsent = profile?.settings?.ai_consent !== false;
  useEffect(() => {
    setAiConsent(aiConsent);
  }, [aiConsent]);
  const [loading, setLoading] = useState(true);
  const [profileFailed, setProfileFailed] = useState(false);

  const gainXP = async (amount: number) => {
    if (!user || !profile) return;

    // Apply streak multiplier to the raw XP amount. Effective streak: a
    // streak lost by missing a day must not keep boosting XP.
    const streak = getEffectiveStreak(profile.stats);
    // Guild Pioneer badge: +2% XP (services/buffs.ts).
    const { xp_multiplier } = await getBuffs();
    const boostedAmount =
      amount > 0 ? Math.round(applyStreakMultiplier(amount, streak) * xp_multiplier) : 0;

    try {
      // Atomic add so a stale client value can never overwrite server state.
      if (boostedAmount > 0) {
        await incrementStats(user.uid, { xp: boostedAmount });
      }
      // normalizeXP re-reads from DB internally and is mutex-protected
      // against concurrent calls from the realtime subscription.
      await normalizeXP(user.uid, { xp: boostedAmount });
      await reloadProfile();
    } catch (error) {
      console.error("XP Update Failed:", error);
    }
  };

  /**
   * Reconciles level/XP after a reward was granted server-side
   * (e.g. QuestEngine.claimQuest) without re-awarding anything.
   */
  const syncProgression = async () => {
    if (!user) return;
    try {
      // Pass xp=1000 so normalizeXP passes the threshold guard and re-reads
      // the real value from DB internally. The mutex prevents any race.
      await normalizeXP(user.uid, { xp: 1000 });
      await reloadProfile();
    } catch (error) {
      console.error("Progression Sync Failed:", error);
    }
  };

  const earnGems = async (amount: number) => {
    if (!user || !profile || amount <= 0) return;
    try {
      // Guild Century Walkers badge: +5% Gems (services/buffs.ts).
      const { gem_multiplier } = await getBuffs();
      await incrementStats(user.uid, { gems: Math.round(amount * gem_multiplier) });
      await reloadProfile();
    } catch (error) {
      console.error("Gem Update Failed:", error);
    }
  };

  const loadProfile = async (uid: string) => {
    try {
      const row = await getProfile(uid);
      const mapped = mapRowToProfile(row);

      // Patch any missing stat fields (older rows / partial signup data)
      // Only keys the app may set: earned stats (XP, Gems...) are the
      // server's, and mapRowToProfile already fills them in for display.
      const missingKeys = Object.keys(DEFAULT_STATS).filter(
        (k) =>
          (EDITABLE_STATS as readonly string[]).includes(k) && (row.stats || {})[k] === undefined,
      );
      if (missingKeys.length > 0) {
        const patch: Record<string, any> = {};
        missingKeys.forEach((k) => {
          patch[k] = (DEFAULT_STATS as any)[k];
        });
        try {
          await setStats(uid, patch);
        } catch (e) {
          console.warn("Stat patch failed (non-fatal):", e);
        }
      }

      setProfile(mapped);
      setProfileFailed(false);

      // Missing stat fields patched above; normalization is handled by the
      // realtime subscription callback to avoid double-firing on load.
    } catch (error) {
      console.error("Profile load failed:", error);
      setProfileFailed(true);
    }
  };

  const reloadProfile = async () => {
    if (user) await loadProfile(user.uid);
  };

  const syncRuns = async (): Promise<SyncResult> => {
    if (!user) return { synced: 0, pending: 0 };
    const result = await syncRunOutbox(user.uid);
    if (result.synced > 0) await loadProfile(user.uid);
    return result;
  };

  const logout = async () => {
    try {
      await supabase.auth.signOut();
    } catch (error) {
      console.error("Logout Error:", error);
    }
  };

  useEffect(() => {
    let unsubscribeProfile: (() => void) | null = null;
    // getSession() and onAuthStateChange(INITIAL_SESSION) both fire, so two
    // handleSession calls can interleave across their awaits. Without a token,
    // both see unsubscribeProfile === null and each creates a channel — and
    // subscribeToProfile uses a random channel name, so Supabase does not
    // dedupe them and the first one leaks.
    let disposed = false;
    let sessionSeq = 0;

    const handleSession = async (session: any) => {
      const seq = ++sessionSeq;

      if (session?.user) {
        const su = session.user;
        const appUser: AppUser = {
          uid: su.id,
          email: su.email || "",
          displayName:
            su.user_metadata?.display_name || su.email?.split("@")[0] || "Strider",
        };
        setUser(appUser);

        await loadProfile(su.id);

        // Superseded by a newer session event, or unmounted — do not subscribe.
        if (disposed || seq !== sessionSeq) return;

        // Once per sign-in: let the server use Streak Freezes for missed days,
        // load Shop and guild buffs, and send territory saved while offline.
        // None of it blocks the app; each keeps working offline.
        void (async () => {
          if (await settleStreak()) await loadProfile(su.id);
          const buffs = await refreshBuffs();
          if (buffs.guild_id) await getTerritories().catch(() => {});
          // Runs finished offline, then the territory they queued.
          if ((await syncRunOutbox(su.id)).synced > 0) await loadProfile(su.id);
          await flushTerritoryQueue();
          // Civic reports made offline (services/civicOutbox.ts).
          const sentReports = await flushCivicOutbox(su.id).catch(() => []);
          if (sentReports.some((o) => o.status === "sent")) await loadProfile(su.id);
          // Study: which Ghost this account gets (set by the research team),
          // and the Ghost history on a new phone (services/studyLog.ts).
          await refreshStudyMode();
          await restoreGhostHistory();
        })();

        // Realtime profile subscription (replaces Firestore onSnapshot)
        if (unsubscribeProfile) unsubscribeProfile();
        unsubscribeProfile = subscribeToProfile(su.id, (row) => {
          const mapped = mapRowToProfile(row);
          setProfile(mapped);
          // Correct XP overflow if a write pushed xp past the threshold
          normalizeXP(su.id, mapped.stats);
        });
      } else {
        if (unsubscribeProfile) {
          unsubscribeProfile();
          unsubscribeProfile = null;
        }
        setUser(null);
        setProfile(null);
        clearBuffs();
      }
      if (!disposed) setLoading(false);
    };

    // Listen for auth changes (QA M-8). INITIAL_SESSION fires once on
    // subscribe, so no separate getSession() call is needed. Only sign-in and
    // sign-out change who is using the app: TOKEN_REFRESHED and USER_UPDATED
    // keep the same person and must not reload everything. The work is moved
    // out of the callback with setTimeout, because awaiting Supabase calls
    // inside onAuthStateChange can deadlock the auth client.
    let handledUid: string | null | undefined;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (
        event !== "INITIAL_SESSION" &&
        event !== "SIGNED_IN" &&
        event !== "SIGNED_OUT" &&
        event !== "PASSWORD_RECOVERY"
      ) {
        return;
      }
      const uid = session?.user?.id ?? null;
      if (uid === handledUid) return; // same person, nothing to reload
      handledUid = uid;
      setTimeout(() => {
        if (!disposed) void handleSession(session);
      }, 0);
    });

    return () => {
      disposed = true;
      subscription.unsubscribe();
      if (unsubscribeProfile) {
        unsubscribeProfile();
        unsubscribeProfile = null;
      }
    };
  }, []);

  // Back in the app (maybe back online): send runs still waiting.
  const uid = user?.uid;
  useEffect(() => {
    if (!uid) return;
    const sub = AppState.addEventListener("change", (state) => {
      if (state !== "active") return;
      void syncRunOutbox(uid).then(async (r) => {
        if (r.synced > 0) await loadProfile(uid);
        await flushTerritoryQueue();
        const sentReports = await flushCivicOutbox(uid).catch(() => []);
        if (sentReports.some((o) => o.status === "sent")) await loadProfile(uid);
        // The experimental group's Ghost changes at week 3: check again.
        await refreshStudyMode();
      });
    });
    return () => sub.remove();
  }, [uid]);

  return (
    <AuthContext.Provider
      value={{ user, profile, loading, reloadProfile, profileFailed, logout, gainXP, syncProgression, earnGems, syncRuns }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
