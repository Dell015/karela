import { supabase } from "./config";

export interface MissionRow {
  id: string;
  user_id: string;
  title: string;
  description: string;
  target_value: number;
  current_value: number;
  xp_reward: number;
  status: string;
  category: string;
  frequency: string;
  type: string;
  created_at_key: string;
  created_at: string;
  /** Speed quests: the pace a run must reach to count. */
  target_speed_kmh?: number | null;
  /** First-week quest day (15_). */
  onboarding_day?: number | null;
}

/**
 * Inserts a new mission for a user.
 */
export const addMission = async (
  uid: string,
  mission: {
    title: string;
    description: string;
    target_value: number;
    xp_reward: number;
    category?: string;
    frequency?: string;
    type?: string;
    created_at_key?: string;
    /** First-week quest day, 1 to 7 (needs supabase/15_server_rewards.sql). */
    onboarding_day?: number;
    /** Speed quests only: the pace a run must reach to count (29_). */
    target_speed_kmh?: number;
  }
) => {
  const row = {
    user_id: uid,
    title: mission.title,
    description: mission.description,
    target_value: mission.target_value,
    current_value: 0,
    xp_reward: mission.xp_reward,
    status: "active",
    category: mission.category ?? "solo",
    frequency: mission.frequency ?? "daily",
    type: mission.type ?? "distance",
    created_at_key: mission.created_at_key,
    ...(mission.onboarding_day ? { onboarding_day: mission.onboarding_day } : {}),
    ...(mission.type === "speed" && mission.target_speed_kmh ? { target_speed_kmh: mission.target_speed_kmh } : {}),
  };
  const { error } = await supabase.from("missions").insert(row);
  if (error) throw error;
};

/** More than any screen shows; active quests are a handful a day. */
const MISSION_LIMIT = 200;

/**
 * Fetches a user's missions filtered by status/category/frequency.
 */
export const getMissions = async (
  uid: string,
  filters: { status?: string; category?: string; frequency?: string } = {}
) => {
  let q = supabase.from("missions").select("*").eq("user_id", uid);
  if (filters.status) q = q.eq("status", filters.status);
  if (filters.category) q = q.eq("category", filters.category);
  if (filters.frequency) q = q.eq("frequency", filters.frequency);

  // Newest first, capped: a long-time user can have thousands of old quests.
  const { data, error } = await q.order("created_at", { ascending: false }).limit(MISSION_LIMIT);
  if (error) throw error;
  return (data || []) as MissionRow[];
};

/**
 * Updates fields on a mission.
 */
export const updateMission = async (
  missionId: string,
  updates: Record<string, any>
) => {
  const { error } = await supabase
    .from("missions")
    .update(updates)
    .eq("id", missionId);
  if (error) throw error;
};

/**
 * Realtime subscription to a user's missions (replaces Firestore onSnapshot).
 * Re-fetches the filtered list on any change. Returns an unsubscribe function.
 */
export const subscribeToMissions = (
  uid: string,
  filters: { status?: string; category?: string; frequency?: string },
  onChange: (missions: MissionRow[]) => void
) => {
  const refetch = async () => {
    try {
      onChange(await getMissions(uid, filters));
    } catch (e) {
      // Must still notify, otherwise screens that clear their loading flag
      // inside onChange (e.g. quests.tsx) hang on a spinner forever.
      console.error("Mission refetch failed:", e);
      onChange([]);
    }
  };

  // initial load
  refetch();

  const channel = supabase
    .channel(`missions:${uid}:${Math.random().toString(36).slice(2)}`)
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "missions",
        filter: `user_id=eq.${uid}`,
      },
      () => refetch()
    )
    .subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
};
