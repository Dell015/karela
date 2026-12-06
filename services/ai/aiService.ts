import { GoogleGenerativeAI } from "@google/generative-ai";
import { ANI_RULES } from "./aniPersona";

/**
 * Single source of truth for the Gemini model.
 *
 * Keep this in one place: the model name was previously duplicated across
 * aiService.ts and ai_coach.tsx, and all three copies silently kept calling
 * "gemini-2.0-flash" after Google shut it down on 2026-06-01, so every AI
 * feature fell through to its fallback response without any visible error.
 *
 * Check https://ai.google.dev/gemini-api/docs/models before changing.
 */
export const GEMINI_MODEL = "gemini-2.5-flash";

const API_KEY = process.env.EXPO_PUBLIC_GEMINI_API_KEY;
if (!API_KEY) {
  console.warn("EXPO_PUBLIC_GEMINI_API_KEY is not set. Ani coaching will use fallback responses.");
}
const genAI = new GoogleGenerativeAI(API_KEY || "");

/**
 * Whether the person agreed to Ani sending their details to Google Gemini
 * (QA M-11). AuthContext sets it from profile.settings.ai_consent. Accounts
 * made before the split checkbox agreed to the old combined one, so only an
 * explicit "off" stops Gemini calls.
 */
let aiConsent = true;
export const setAiConsent = (on: boolean) => {
  aiConsent = on;
};
export const aiAllowed = () => aiConsent;

export const summarizeRunForAI = async (runData: any) => {
  if (!aiConsent) return "Run saved.";
  try {
    const model = genAI.getGenerativeModel({
      model: GEMINI_MODEL,
      generationConfig: {
        maxOutputTokens: 150,
        temperature: 0.7,
      },
    });

    const prompt = `${ANI_RULES} Run summary: ${runData.distance}m, ${runData.avgSpeed?.toFixed(1)}km/h. Give a 2-sentence coaching summary. Note any pace decay.`;

    const result = await model.generateContent(prompt);
    const response = await result.response;
    return response.text();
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

export const generateAniQuest = async (userProfile: any, runHistory: any[] = []) => {
  if (!aiConsent) return FALLBACK_QUEST();
  try {
    const model = genAI.getGenerativeModel({
      model: GEMINI_MODEL,
      generationConfig: { 
        responseMimeType: "application/json",
        maxOutputTokens: 150  // Reduced — quest JSON is small
      },
    });

    const stats = userProfile.stats;
    const hasHistory = runHistory.length > 0;

    // OPTIMIZED: Minimal prompt — saves ~40% tokens vs the old version
    // ANI_RULES matters here too: ai_notes can mention injuries, which must
    // lead to a light, low-impact quest, never a weight-loss target.
    const prompt = `${ANI_RULES} Generate 1 running quest as JSON. Athlete: level ${stats.level}, ${stats.weight}kg, ${stats.age}y/o. Notes: "${stats.ai_notes || "none"}". ${hasHistory ? `Recent avg: ${Math.round(runHistory.reduce((a: any, r: any) => a + (r.distance || 2000), 0) / runHistory.length)}m.` : "New user."} Return: {"title":"string","description":"string (max 12 words)","goalDistance":number_meters,"goalSpeed":number_kmh,"rewardXP":number}`;

    const result = await model.generateContent(prompt);
    const text = result.response.text();
    const cleanJson = text.replace(/```json|```/g, "").trim();
    return JSON.parse(cleanJson);
    
  } catch (error) {
    console.error("Ani Quest Gen Error:", error);
    return FALLBACK_QUEST();
  }
};