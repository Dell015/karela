import { callEdge } from "@/services/edgeFunctions";

/**
 * Ani's Gemini calls go through the "ani" Edge Function
 * (supabase/functions/ani), which holds the key, builds the prompts and adds
 * Ani's rules (QA C3). The model name lives there too.
 */

/** Sends one request to Ani and returns her text. Throws EdgeError. */
export const askAni = async (body: Record<string, unknown>): Promise<string> => {
  const { text } = await callEdge<{ text: string }>("ani", body);
  return text;
};

/**
 * Whether the person agreed to Ani sending their details to Google Gemini
 * (QA M-11, H9). AuthContext sets it from profile.settings.ai_consent; only
 * an explicit yes counts, and it starts off until the profile has loaded.
 */
let aiConsent = false;
export const setAiConsent = (on: boolean) => {
  aiConsent = on;
};
export const aiAllowed = () => aiConsent;

/** What Ani's run recap reads. */
export type RunForAI = { distance: number; avgSpeed: number; duration?: number; pace?: number; sectors?: unknown[] };

export const summarizeRunForAI = async (runData: RunForAI) => {
  if (!aiConsent) return "Run saved.";
  try {
    return await askAni({ task: "summary", distance: runData.distance, avgSpeed: runData.avgSpeed });
  } catch (error) {
    console.error("Gemini Agent Error:", error);
    return "Run saved. Ani couldn't write a recap this time.";
  }
};

const FALLBACK_QUEST = () => ({
  id: `fail_${Date.now()}`,
  title: "Steady 2 km",
  description: "A steady 2 km at your own pace.",
  goalDistance: 2000,
  goalSpeed: 6.5,
  rewardXP: 50,
});

export const generateAniQuest = async (_userProfile: unknown, runHistory: { distance?: number }[] = []) => {
  if (!aiConsent) return FALLBACK_QUEST();
  try {
    // The server reads level, weight, age and notes from the profile.
    const avgDistance = runHistory.length
      ? Math.round(runHistory.reduce((a, r) => a + (r.distance || 2000), 0) / runHistory.length)
      : null;
    const text = await askAni({ task: "quest", avgDistance });
    const cleanJson = text.replace(/```json|```/g, "").trim();
    return JSON.parse(cleanJson);
    
  } catch (error) {
    console.error("Ani Quest Gen Error:", error);
    return FALLBACK_QUEST();
  }
};