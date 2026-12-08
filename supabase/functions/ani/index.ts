/**
 * ani: Ani's coaching, with the Gemini key kept on the server (QA C3).
 *
 * POST { task: "chat", message, history?: [{ who: "user" | "ani", text }], recentRuns?: string[] }
 *      { task: "summary", distance, avgSpeed }
 *      { task: "quest", avgDistance? }
 * -> { text }   (for "quest", text is the quest as JSON)
 *
 * The server builds every prompt and always adds Ani's rules. Name, weight,
 * age, level and notes come from the user's own profile, not the request.
 * Refuses when the user turned Ani off (profile.settings.ai_consent = false)
 * and after DAILY_LIMIT calls in 24 h.
 *
 * Errors: { error: "sign_in" | "not_configured" | "no_consent" | "daily_limit" | "bad_request" | "upstream" }
 * Secret: GEMINI_API_KEY (Supabase dashboard > Edge Functions > Secrets).
 */
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { ANI_RULES } from "../_shared/aniPersona.ts";
import { admin, clip, json, logCall, num, overLimit, preflight, requireUser } from "../_shared/common.ts";

// Check https://ai.google.dev/gemini-api/docs/models before changing.
const MODEL = "gemini-2.5-flash";
const DAILY_LIMIT = 50;

type Turn = { who?: string; text?: unknown };

Deno.serve(async (req) => {
  const pre = preflight(req);
  if (pre) return pre;
  if (req.method !== "POST") return json({ error: "bad_request" }, 405);

  const user = await requireUser(req);
  if (!user) return json({ error: "sign_in" }, 401);
  const key = Deno.env.get("GEMINI_API_KEY");
  if (!key) return json({ error: "not_configured" }, 503);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: "bad_request" }, 400);
  }
  const task = body.task;
  if (task !== "chat" && task !== "summary" && task !== "quest") return json({ error: "bad_request" }, 400);

  const { data: profile } = await admin
    .from("profiles")
    .select("display_name, stats, settings")
    .eq("id", user.id)
    .maybeSingle();
  if (profile?.settings?.ai_consent === false) return json({ error: "no_consent" }, 403);
  if (await overLimit(user.id, "ani", DAILY_LIMIT)) return json({ error: "daily_limit" }, 429);

  const stats = (profile?.stats ?? {}) as Record<string, unknown>;
  const weight = num(stats.weight, 20, 300, 70);
  const level = num(stats.level, 1, 1000, 1);
  let prompt: string;
  let config: Record<string, unknown>;

  if (task === "chat") {
    const message = clip(body.message, 1000).trim();
    if (!message) return json({ error: "bad_request" }, 400);
    const history = (Array.isArray(body.history) ? (body.history as Turn[]) : [])
      .slice(-6)
      .map((t) => `${t?.who === "ani" ? "Ani" : "User"}: ${clip(t?.text, 400)}`)
      .join("\n");
    const runs = (Array.isArray(body.recentRuns) ? body.recentRuns : []).slice(0, 5).map((r) => clip(r, 300));
    const memory = runs.length ? `Recent Runs: ${runs.join(" | ")}` : "No recent runs.";
    const name = clip(profile?.display_name || "Strider", 60);
    prompt = `${ANI_RULES} Athlete: ${name}, ${weight}kg, level ${level}. ${memory} If off-topic, gently bring it back to running, walking or civic quests.${history ? `\n\nConversation so far:\n${history}` : ""}\n\nUser: ${message}`;
    config = { maxOutputTokens: 600 };
  } else if (task === "summary") {
    const distance = Math.round(num(body.distance, 0, 100000, 0));
    const avgSpeed = num(body.avgSpeed, 0, 60, 0);
    prompt = `${ANI_RULES} Run summary: ${distance}m, ${avgSpeed.toFixed(1)}km/h. Give a 2-sentence coaching summary. Note any pace decay.`;
    config = { maxOutputTokens: 150, temperature: 0.7 };
  } else {
    const age = num(stats.age, 10, 120, 25);
    const notes = clip(stats.ai_notes || "none", 300);
    const avg = body.avgDistance == null ? null : Math.round(num(body.avgDistance, 0, 60000, 2000));
    prompt = `${ANI_RULES} Generate 1 running quest as JSON. Athlete: level ${level}, ${weight}kg, ${age}y/o. Notes: "${notes}". ${avg !== null ? `Recent avg: ${avg}m.` : "New user."} Return: {"title":"string","description":"string (max 12 words)","goalDistance":number_meters,"goalSpeed":number_kmh,"rewardXP":number}`;
    config = { responseMimeType: "application/json", maxOutputTokens: 150 };
  }

  await logCall(user.id, "ani");
  // No "thinking" tokens: they count toward maxOutputTokens and can leave
  // a short reply empty. These are short coaching answers.
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { ...config, thinkingConfig: { thinkingBudget: 0 } },
    }),
  });
  if (!res.ok) {
    console.error("Gemini", res.status, (await res.text()).slice(0, 300));
    return json({ error: "upstream" }, 502);
  }
  const data = await res.json();
  const text = (data?.candidates?.[0]?.content?.parts ?? [])
    .map((p: { text?: string }) => p.text ?? "")
    .join("")
    .trim();
  if (!text) return json({ error: "upstream" }, 502);
  return json({ text });
});
