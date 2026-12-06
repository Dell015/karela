import { supabase } from "./config";

/**
 * Registers a user in Supabase Auth.
 * Initial profile data (display_name, username, stats, settings) is passed
 * as user_metadata; the `handle_new_user` SQL trigger creates the profiles row.
 * Supabase sends a confirmation email automatically (if enabled in Auth settings).
 */
export const registerUser = async (
  email: string,
  password: string,
  userData: {
    displayName: string;
    username: string;
    stats: Record<string, any>;
    settings: Record<string, any>;
  }
) => {
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: {
        display_name: userData.displayName,
        username: userData.username,
        stats: userData.stats,
        settings: userData.settings,
      },
    },
  });

  if (error) throw error;
  return data.user?.id;
};

/**
 * Signs in with email/password.
 * If email confirmation is enabled and the user hasn't confirmed,
 * Supabase returns an "Email not confirmed" error.
 */
export const signIn = async (email: string, password: string) => {
  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });
  if (error) throw error;
  return data.user;
};

export const signOutUser = async () => {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
};

export const resendVerification = async (email: string) => {
  const { error } = await supabase.auth.resend({ type: "signup", email });
  if (error) throw error;
};

/**
 * Sends a password reset email (QA M-6). The link opens the app at
 * app/auth/reset.tsx. That address (for example karela://auth/reset, and the
 * exp://... address while testing in Expo Go) must be listed under
 * Authentication > URL Configuration > Redirect URLs in Supabase.
 */
export const requestPasswordReset = async (email: string, redirectTo: string) => {
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo });
  if (error) throw error;
};

/** Reads the tokens a recovery link carries and signs in with them. */
export const startRecoverySession = async (url: string) => {
  const fragment = url.includes("#") ? url.split("#")[1] : url.split("?")[1] ?? "";
  const params = new URLSearchParams(fragment);
  const errorDescription = params.get("error_description");
  if (errorDescription) throw new Error(errorDescription);
  const access_token = params.get("access_token");
  const refresh_token = params.get("refresh_token");
  if (!access_token || !refresh_token) throw new Error("This reset link is incomplete or has expired.");
  const { error } = await supabase.auth.setSession({ access_token, refresh_token });
  if (error) throw error;
};

export const updatePassword = async (password: string) => {
  const { error } = await supabase.auth.updateUser({ password });
  if (error) throw error;
};
