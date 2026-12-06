/**
 * Signup form checks, kept apart from the screen so they are easy to test.
 *
 * The body ranges match what the server accepts (supabase/07_close_stats_hole.sql
 * drops weight outside 20 to 300 kg, height outside 100 to 250 cm and age
 * outside 10 to 100). Checking here means a person sees what to fix instead
 * of silently losing a number.
 */

/**
 * Youngest age that can sign up. 18 is the age of majority in the
 * Philippines, so the person can give their own consent to health data
 * processing under RA 10173 (QA M-11). Change it here.
 */
export const MIN_AGE = 18;
export const MAX_AGE = 100;
export const WEIGHT_KG = { min: 20, max: 300 } as const;
export const HEIGHT_CM = { min: 100, max: 250 } as const;
export const MIN_PASSWORD = 8;

export type SignupFields = {
  fullName: string;
  username: string;
  email: string;
  password: string;
  confirmPassword: string;
  weight: string;
  height: string;
  age: string;
  agreed: boolean;
};

export type SignupErrors = Partial<Record<keyof SignupFields, string>>;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const USERNAME = /^[A-Za-z0-9_]{3,20}$/;

/** "65,5" and "65.5" both mean 65.5. Returns NaN for anything else. */
export const toNumber = (s: string): number => {
  const t = s.trim().replace(",", ".");
  return /^\d+(\.\d+)?$/.test(t) ? Number(t) : NaN;
};

/** Returns one plain message per field that needs fixing. Empty object means ready to send. */
export const validateSignup = (f: SignupFields): SignupErrors => {
  const e: SignupErrors = {};

  const name = f.fullName.trim();
  if (name && (name.length < 2 || name.length > 60)) e.fullName = "Use 2 to 60 characters.";

  const user = f.username.trim();
  if (user && !USERNAME.test(user)) e.username = "Use 3 to 20 letters, numbers or underscores.";

  if (!f.email.trim()) e.email = "Enter your email.";
  else if (!EMAIL.test(f.email.trim())) e.email = "That doesn't look like an email. Check for typos.";

  if (!f.password) e.password = "Enter a password.";
  else if (f.password.length < MIN_PASSWORD) e.password = `Use at least ${MIN_PASSWORD} characters.`;
  else if (!/[A-Za-z]/.test(f.password) || !/\d/.test(f.password))
    e.password = "Use at least one letter and one number.";

  if (!f.confirmPassword) e.confirmPassword = "Type your password again.";
  else if (f.confirmPassword !== f.password) e.confirmPassword = "The two passwords don't match.";

  const w = toNumber(f.weight);
  if (!f.weight.trim()) e.weight = "Enter your weight.";
  else if (!(w >= WEIGHT_KG.min && w <= WEIGHT_KG.max))
    e.weight = `Use ${WEIGHT_KG.min} to ${WEIGHT_KG.max} kg.`;

  const h = toNumber(f.height);
  if (!f.height.trim()) e.height = "Enter your height.";
  else if (!(h >= HEIGHT_CM.min && h <= HEIGHT_CM.max))
    e.height = `Use ${HEIGHT_CM.min} to ${HEIGHT_CM.max} cm.`;

  const a = toNumber(f.age);
  if (!f.age.trim()) e.age = "Enter your age.";
  else if (!Number.isInteger(a) || a > MAX_AGE) e.age = `Use a whole number up to ${MAX_AGE}.`;
  else if (a < MIN_AGE) e.age = `Karela is for ages ${MIN_AGE} and up.`;

  if (!f.agreed) e.agreed = "Tick this to continue.";

  return e;
};
