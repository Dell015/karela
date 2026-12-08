import { callEdge } from "@/services/edgeFunctions";

/**
 * Bayanihan Protocol, the automatic part (Tier 0 and Tier 1).
 *
 * aboutkarela.md: OpenWeatherMap handles Tier 0-1 automatically.
 *   Tier 0 Normal: no weather advisory.
 *   Tier 1 Watch:  wind > 40 km/h OR rainfall > 10 mm/hr.
 * Tier 2-4 are escalated by an admin from PAGASA bulletins and are not here.
 *
 * Thunderstorms (OpenWeatherMap condition ids 200-299) are also treated as
 * Watch: lightning is dangerous for runners even when wind and rain are low.
 *
 * Rule: Karela must never be the reason someone gets hurt. When in doubt,
 * do not tell the user to go outside.
 */

export type WeatherTier = 0 | 1;

/** The fields we read from an OpenWeatherMap "current weather" response (units=metric). */
export interface OwmCurrent {
  name?: string;
  weather?: { id?: number; description?: string; icon?: string }[];
  wind?: { speed?: number }; // m/s
  rain?: { "1h"?: number }; // mm in the last hour
  main?: { temp?: number; humidity?: number; feels_like?: number };
}

const WIND_LIMIT_KMH = 40;
const RAIN_LIMIT_MM_PER_HR = 10;

export const getWeatherTier = (data: OwmCurrent): WeatherTier => {
  const windKmh = (data.wind?.speed ?? 0) * 3.6;
  const rainMm = data.rain?.["1h"] ?? 0;
  const isThunderstorm = (data.weather ?? []).some(
    (w) => (w.id ?? 0) >= 200 && (w.id ?? 0) < 300,
  );

  if (windKmh > WIND_LIMIT_KMH || rainMm > RAIN_LIMIT_MM_PER_HR || isThunderstorm) {
    return 1;
  }
  return 0;
};

/**
 * Heat index (°C) from air temperature and relative humidity, the measure
 * PAGASA uses for its heat warnings. NOAA's Rothfusz regression, worked in
 * °F and converted back; below about 27°C the heat index is just the
 * temperature. Falls back to OpenWeatherMap's feels_like without humidity.
 */
export const heatIndexC = (tempC?: number, humidity?: number, feelsLike?: number): number | null => {
  if (tempC === undefined || tempC === null || Number.isNaN(tempC)) return feelsLike ?? null;
  if (humidity === undefined || humidity === null) return feelsLike ?? tempC;
  if (tempC < 27) return tempC;
  const T = tempC * 1.8 + 32;
  const R = humidity;
  const hiF =
    -42.379 + 2.04901523 * T + 10.14333127 * R - 0.22475541 * T * R - 0.00683783 * T * T -
    0.05481717 * R * R + 0.00122874 * T * T * R + 0.00085282 * T * R * R - 0.00000199 * T * T * R * R;
  return Math.round(((hiF - 32) / 1.8) * 10) / 10;
};

/** PAGASA heat index levels. */
export type HeatLevel = "none" | "caution" | "extreme_caution" | "danger" | "extreme_danger";
export const heatLevel = (hi: number | null): HeatLevel => {
  if (hi === null) return "none";
  if (hi >= 52) return "extreme_danger";
  if (hi >= 42) return "danger";
  if (hi >= 33) return "extreme_caution";
  if (hi >= 27) return "caution";
  return "none";
};

/** Outside running is unsafe: storm or wind or heavy rain, or a Danger heat index. */
export const isUnsafeToRun = (tier: WeatherTier | null, hi: number | null): boolean =>
  tier === 1 || (hi !== null && hi >= 42);

export interface RunWeather {
  tier: WeatherTier;
  heatIndex: number | null;
  level: HeatLevel;
  desc: string;
}

/**
 * Current weather from OpenWeatherMap, through the "weather" Edge Function
 * (supabase/functions/weather), which holds the key (QA C3). Coordinates are
 * rounded to 2 decimals (about 1 km) before they leave the phone. Returns
 * null when there's no signal, no answer in 5 s, or the server has no key.
 */
export const fetchWeatherData = async (lat: number, lon: number): Promise<OwmCurrent | null> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), 5000);
  });
  try {
    const data = await Promise.race([
      callEdge<OwmCurrent & { cod?: number | string }>("weather", {
        lat: Number(lat.toFixed(2)),
        lon: Number(lon.toFixed(2)),
      }),
      timeout,
    ]);
    if (!data || Number(data.cod) !== 200 || !data.main) return null;
    return data;
  } catch (e) {
    console.warn("Weather unavailable:", e);
    return null;
  } finally {
    clearTimeout(timer);
  }
};

/**
 * The weather where the runner is, for the check when Start is tapped.
 * Returns null when it can't be known; the caller then lets the run start
 * (it can't know, so it doesn't block).
 */
export const fetchRunWeather = async (lat: number, lon: number): Promise<RunWeather | null> => {
  try {
    const data = await fetchWeatherData(lat, lon);
    if (!data?.main) return null;
    const hi = heatIndexC(data.main.temp, data.main.humidity, data.main.feels_like);
    return {
      tier: getWeatherTier(data),
      heatIndex: hi,
      level: heatLevel(hi),
      desc: data.weather?.[0]?.description ?? "",
    };
  } catch {
    return null;
  }
};

/**
 * Ani's one-line weather note on the dashboard. Never says "go run" unless
 * we actually know the weather is safe (Tier 0).
 */
export const getWeatherLine = (w: {
  status: "loading" | "ok" | "unavailable";
  tier: WeatherTier | null;
  desc: string;
  city: string;
  temp: string | number;
  /** PAGASA heat index in °C, when known. */
  heat?: number | null;
}): string => {
  if (w.status === "loading") return "Checking the weather...";
  if (w.status === "unavailable" || w.tier === null) {
    return "I can't get the weather right now. Check the sky before you head out.";
  }

  const desc = w.desc.charAt(0).toUpperCase() + w.desc.slice(1);
  const where = `${desc} in ${w.city}, ${w.temp}°C.`;

  if (w.tier >= 1) {
    return `${where} Strong wind, heavy rain or a storm. Stay in today. A short indoor stretch is a good option.`;
  }
  const level = heatLevel(w.heat ?? null);
  const feels = w.heat != null ? ` It feels like ${Math.round(w.heat)}°C.` : "";
  if (level === "danger" || level === "extreme_danger") {
    return `${where}${feels} That's PAGASA's danger level for heat. Skip the outdoor run for now; an indoor workout is safer.`;
  }
  if (level === "extreme_caution") {
    return `${where}${feels} Very hot. If you run, go early or late, keep it short and bring water.`;
  }
  if (level === "caution") {
    return `${where}${feels} Warm, so bring water.`;
  }
  return `${where} Good weather for a run.`;
};
