// Shared by the Edge Functions (QA C3). Runs on Supabase (Deno), not in the app.
import { createClient, type User } from "npm:@supabase/supabase-js@2";

// Service role: reads profiles and writes edge_calls. Never sent to the app.
export const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

export const preflight = (req: Request) => (req.method === "OPTIONS" ? new Response("ok", { headers: cors }) : null);

/** The signed-in user, or null. The anon key alone is not a user. */
export const requireUser = async (req: Request): Promise<User | null> => {
  const token = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const { data, error } = await admin.auth.getUser(token);
  return error ? null : data.user;
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** True when this user already made `perDay` calls of this kind in the last 24 h. */
export const overLimit = async (userId: string, kind: string, perDay: number) => {
  const { count, error } = await admin
    .from("edge_calls")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("kind", kind)
    .gte("at", new Date(Date.now() - DAY_MS).toISOString());
  if (error) throw error;
  return (count ?? 0) >= perDay;
};

/** Logs a call; now and then clears rows older than 2 days. */
export const logCall = async (userId: string, kind: string) => {
  await admin.from("edge_calls").insert({ user_id: userId, kind });
  if (Math.random() < 0.05) {
    await admin.from("edge_calls").delete().lt("at", new Date(Date.now() - 2 * DAY_MS).toISOString());
  }
};

/** A number within [min, max], or the fallback. */
export const num = (v: unknown, min: number, max: number, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= min && n <= max ? n : fallback;
};

/** Text cut to n characters. */
export const clip = (v: unknown, n: number) => String(v ?? "").slice(0, n);
