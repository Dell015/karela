import { useAuth } from "@/context/AuthContext";
import { Button } from "@/components/ui/Button";
import { KARELA } from "@/styles/designSystem";
import * as SplashScreen from "expo-splash-screen";
import { usePathname, useRouter, useSegments } from "expo-router";
import React, { useEffect } from "react";
import { StyleSheet, Text, View } from "react-native";

/**
 * Auth Route Guard.
 * Wraps the app navigation and redirects based on auth state:
 * - Not logged in → redirects to /auth/login (unless already on auth pages)
 * - Logged in → redirects away from auth pages to /drawer/dashboard
 * - Loading → keeps the native splash up, then hides it
 */
export const AuthGate = ({ children }: { children: React.ReactNode }) => {
  const { user, loading, profile, profileFailed, reloadProfile, logout } = useAuth();
  const [retrying, setRetrying] = React.useState(false);
  const segments = useSegments();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (loading) return; // Wait for session check to complete

    const inAuthGroup = segments[0] === "auth";
    const onIndex = pathname === "/" || pathname === "/index";

    if (!user && !inAuthGroup && !onIndex) {
      // Not logged in + trying to access protected route → redirect to login
      router.replace("/auth/login");
    } else if (user && (inAuthGroup || onIndex)) {
      // Logged in but on auth/index pages → redirect to dashboard
      router.replace("/drawer/dashboard");
    }
  }, [user, loading, segments, pathname, router]);

  // The native splash (logo on the app background) stays up while the
  // session loads, then fades into the first real screen. No spinner, no
  // second "loading" screen (docs/UI_PLAN.md 3.1).
  useEffect(() => {
    if (!loading) SplashScreen.hideAsync().catch(() => {});
  }, [loading]);

  if (loading) {
    return <View style={styles.blank} />;
  }

  // Signed in, but the profile could not be loaded (offline or the server is down).
  // Without this the app opens with no profile and every screen is empty.
  if (user && !profile && profileFailed) {
    const retry = async () => {
      setRetrying(true);
      try {
        await reloadProfile();
      } finally {
        setRetrying(false);
      }
    };
    return (
      <View style={styles.splash}>
        <Text style={styles.failTitle} accessibilityRole="header">Couldn&apos;t load your profile</Text>
        <Text style={styles.failBody}>
          Check your connection and try again. Your runs are safe on this phone and will sync when you are back online.
        </Text>
        <Button label="Try again" loading={retrying} onPress={retry} style={styles.failButton} />
        <Button label="Log out" variant="secondary" onPress={logout} />
      </View>
    );
  }

  return <>{children}</>;
};

const styles = StyleSheet.create({
  splash: {
    flex: 1,
    backgroundColor: KARELA.color.bg,
    justifyContent: "center",
    alignItems: "center",
  },
  blank: { flex: 1, backgroundColor: KARELA.color.bg },
  failTitle: {
    color: KARELA.color.textPrimary,
    fontSize: KARELA.size.h1,
    fontFamily: KARELA.font.bold,
    textAlign: "center",
    marginBottom: 8,
    paddingHorizontal: 24,
  },
  failBody: {
    color: KARELA.color.textMuted,
    fontSize: KARELA.size.body,
    fontFamily: KARELA.font.regular,
    textAlign: "center",
    marginBottom: 24,
    paddingHorizontal: 32,
  },
  failButton: { marginBottom: 12 },
});
