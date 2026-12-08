/**
 * weather: current weather from OpenWeatherMap, with the key kept on the
 * server (QA C3).
 *
 * POST { lat, lon } -> OpenWeatherMap's current-weather JSON (cod 200), as
 * the app read it before. Coordinates are rounded to 2 decimals (about 1 km)
 * here too, so a precise location never reaches OpenWeatherMap.
 *
 * Errors: { error: "sign_in" | "not_configured" | "daily_limit" | "bad_request" | "upstream" }
 * Secret: OPENWEATHER_API_KEY (Supabase dashboard > Edge Functions > Secrets).
 */
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, logCall, num, overLimit, preflight, requireUser } from "../_shared/common.ts";

// Home and the run screen check at most every 15 to 30 minutes; this leaves room.
const DAILY_LIMIT = 150;

Deno.serve(async (req) => {
  const pre = preflight(req);
  if (pre) return pre;
  if (req.method !== "POST") return json({ error: "bad_request" }, 405);

  const user = await requireUser(req);
  if (!user) return json({ error: "sign_in" }, 401);
  const key = Deno.env.get("OPENWEATHER_API_KEY");
  if (!key) return json({ error: "not_configured" }, 503);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: "bad_request" }, 400);
  }
  const lat = num(body.lat, -90, 90, NaN);
  const lon = num(body.lon, -180, 180, NaN);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return json({ error: "bad_request" }, 400);

  if (await overLimit(user.id, "weather", DAILY_LIMIT)) return json({ error: "daily_limit" }, 429);
  await logCall(user.id, "weather");

  const url = `https://api.openweathermap.org/data/2.5/weather?lat=${lat.toFixed(2)}&lon=${lon.toFixed(2)}&units=metric&appid=${key}`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    const data = await res.json();
    if (Number(data?.cod) !== 200) {
      console.error("OpenWeatherMap", data?.cod, data?.message);
      return json({ error: "upstream" }, 502);
    }
    return json(data);
  } catch (e) {
    console.error("OpenWeatherMap fetch failed", String(e));
    return json({ error: "upstream" }, 502);
  }
});
