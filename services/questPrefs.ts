import { supabase } from "@/services/database/supabase/config";
import { updateProfile } from "@/services/database/supabase/profiles";
import { callRpc } from "@/services/rpc";

/**
 * Quest settings (supabase/32_quest_templates.sql, docs/MISSION_DESIGN.md):
 * how hard quests are, and the user's health limits, which always win.
 */
export type QuestDifficulty = "easy" | "normal" | "hard" | "surprise";

export const DIFFICULTIES: { id: QuestDifficulty; label: string; hint: string }[] = [
  { id: "easy", label: "Easy", hint: "Smaller goals. Good for building the habit." },
  { id: "normal", label: "Normal", hint: "Sized to what you usually do." },
  { id: "hard", label: "Hard", hint: "A bit past your usual. Still grows slowly." },
  { id: "surprise", label: "Surprise", hint: "Changes each time, from easy to hard. +10% XP." },
];

export type HealthLimits = {
  walking_only: boolean;
  low_impact: boolean;
  short_sessions: boolean;
  heat_sensitive: boolean;
  doctor_limit: boolean;
  see_doctor: boolean;
};

export const NO_LIMITS: HealthLimits = {
  walking_only: false,
  low_impact: false,
  short_sessions: false,
  heat_sensitive: false,
  doctor_limit: false,
  see_doctor: false,
};

export const LIMITS: { key: Exclude<keyof HealthLimits, "see_doctor">; label: string; hint: string }[] = [
  { key: "walking_only", label: "Walking only", hint: "No running or pace quests." },
  { key: "low_impact", label: "Low impact", hint: "Easy on the joints: no fast pace." },
  { key: "short_sessions", label: "Short sessions", hint: "Daily quests fit in about 15 minutes." },
  { key: "heat_sensitive", label: "Heat makes me unwell", hint: "Quests suggest early morning or evening." },
  { key: "doctor_limit", label: "My doctor told me to limit exercise", hint: "Quests stay at Easy at most." },
];

export const setDifficulty = (userId: string, settings: Record<string, unknown>, d: QuestDifficulty) =>
  updateProfile(userId, { settings: { ...settings, quest_difficulty: d } });

/** The user's own limits, or null if they never set any. */
export const getHealthLimits = async (userId: string): Promise<HealthLimits | null> => {
  const { data, error } = await supabase
    .from("health_limits")
    .select("walking_only, low_impact, short_sessions, heat_sensitive, doctor_limit, see_doctor")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  return (data as HealthLimits | null) ?? null;
};

export const saveHealthLimits = async (userId: string, limits: HealthLimits) => {
  const { error } = await supabase
    .from("health_limits")
    .upsert({ user_id: userId, ...limits, updated_at: new Date().toISOString() });
  if (error) throw error;
};

export const clearHealthLimits = async (userId: string) => {
  const { error } = await supabase.from("health_limits").delete().eq("user_id", userId);
  if (error) throw error;
};

/** Makes this period's daily, weekly and monthly quests if they're missing. */
export const generateMyQuests = () =>
  callRpc<{ made: { period: string; template: string; target: number }[]; note?: string }>("generate_my_quests");
