/**
 * Read fields from a caught error without typing it as `any` (QA L2).
 * Thrown things can be anything, so each read checks first.
 */
const field = (e: unknown, key: string): unknown =>
  e && typeof e === "object" && key in e ? (e as Record<string, unknown>)[key] : undefined;

/** The error's message, or "" when it has none. */
export const messageOf = (e: unknown): string => {
  const m = field(e, "message");
  return typeof m === "string" ? m : typeof e === "string" ? e : "";
};

/** A database or API error code (e.g. "42501"), if there is one. */
export const codeOf = (e: unknown): string | undefined => {
  const c = field(e, "code");
  return typeof c === "string" ? c : undefined;
};

/** An HTTP status (e.g. 429), if there is one. */
export const statusOf = (e: unknown): number | undefined => {
  const s = field(e, "status");
  return typeof s === "number" ? s : undefined;
};
