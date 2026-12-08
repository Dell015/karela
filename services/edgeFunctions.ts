import { FunctionsHttpError } from "@supabase/supabase-js";
import { supabase } from "@/services/database/supabase/config";

/**
 * Calls a Supabase Edge Function (supabase/functions/). The Gemini and
 * weather keys live there now, not in the app (QA C3). Supabase adds the
 * signed-in user's token, which the functions check.
 */

/** Why a call failed: the function's own error code, or "network". */
export type EdgeErrorCode =
  | "sign_in"
  | "not_configured"
  | "no_consent"
  | "daily_limit"
  | "bad_request"
  | "upstream"
  | "network";

export class EdgeError extends Error {
  readonly code: EdgeErrorCode;
  constructor(code: EdgeErrorCode) {
    super(`Edge function failed: ${code}`);
    this.code = code;
  }
}

export const callEdge = async <T>(name: "ani" | "weather", body: Record<string, unknown>): Promise<T> => {
  const { data, error } = await supabase.functions.invoke(name, { body });
  if (!error) return data as T;
  if (error instanceof FunctionsHttpError) {
    try {
      const payload = await (error.context as Response).json();
      throw new EdgeError((payload?.error as EdgeErrorCode) ?? "upstream");
    } catch (e) {
      if (e instanceof EdgeError) throw e;
      throw new EdgeError("upstream");
    }
  }
  throw new EdgeError("network");
};
