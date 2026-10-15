import { useAuth } from "@/context/AuthContext";
import { Button } from "@/components/ui/Button";
import { KARELA } from "@/styles/designSystem";
import { LinearGradient } from "expo-linear-gradient";
import { usePathname, useRouter, useSegments } from "expo-router";
import React, { useEffect } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";

/**
 * Auth Route Guard.
 * Wraps the app navigation and redirects based on auth state:
 * - Not logged in → redirects to /auth/login (unless already on auth pages)
 * - Logged in → redirects away from auth pages to /drawer/dashboard
 * - Loading → shows a branded splash screen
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

  // Loading state — show branded splash
  if (loading) {
    return (
      <View style={styles.splash}>
        <LinearGradient
          colors={KARELA.gradient}
          style={styles.logo}
        >
          <Text style={styles.logoText}>K</Text>
        </LinearGradient>
        <ActivityIndicator color={KARELA.color.brand} style={styles.spinner} />
        <Text style={styles.loadingText}>Loading...</Text>
      </View>
    );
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
  logo: {
    width: 64,
    height: 64,
    borderRadius: 20,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 24,
  },
  logoText: {
    color: KARELA.color.onBright,
    fontSize: 28,
    fontFamily: KARELA.font.black,
  },
  spinner: { marginBottom: 12 },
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
  loadingText: {
    color: KARELA.color.textMuted,
    fontSize: KARELA.size.label,
    fontFamily: KARELA.font.medium,
  },
});
