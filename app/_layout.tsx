import { AuthGate } from "@/components/AuthGate";
import { AuthProvider } from "@/context/AuthContext";
import { initDatabase } from "@/services/database/sqlite/database";
// Defines the background run task; it must load with the app (see the file).
import "@/services/backgroundRun";
import { initGhostModelTable } from "@/services/engines/GhostModelManager";
import { KARELA } from "@/styles/designSystem";
import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import React, { useEffect } from "react";
import { View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";

// Keep the native splash up until the fonts and the session are ready, so
// the first frame the user sees is the real screen (AuthGate hides it).
SplashScreen.preventAutoHideAsync().catch(() => {});
SplashScreen.setOptions({ fade: true, duration: 250 });

/**
 * Navigation and motion (docs/UI_PLAN.md section 2):
 *   - pushed screens use the platform's own transition (on iOS the real
 *     UIKit push with parallax) and swipe back works everywhere
 *   - the run opens as a full-screen layer from the Run button
 *   - only moving between "worlds" (welcome, sign in, the app) crossfades
 * Native transitions already follow the system Reduce Motion setting.
 */
export default function RootLayout() {
  // Every Excon weight the design system names. In a store build they are
  // built in (app.config.js expo-font plugin); in Expo Go they load here.
  const [fontsLoaded, fontError] = useFonts({
    "Excon-Thin": require("@/assets/fonts/Excon-Thin.otf"),
    "Excon-Light": require("@/assets/fonts/Excon-Light.otf"),
    "Excon-Regular": require("@/assets/fonts/Excon-Regular.otf"),
    "Excon-Medium": require("@/assets/fonts/Excon-Medium.otf"),
    "Excon-Bold": require("@/assets/fonts/Excon-Bold.otf"),
    "Excon-Black": require("@/assets/fonts/Excon-Black.otf"),
  });

  // Initialize local SQLite tables once at app startup
  useEffect(() => {
    try {
      initDatabase();
      initGhostModelTable();
    } catch (e) {
      console.error("Database init failed:", e);
    }
  }, []);

  // Fonts failed? Carry on with the system font rather than a blank app.
  if (!fontsLoaded && !fontError) return <View style={{ flex: 1, backgroundColor: KARELA.color.bg }} />;

  const world = { animation: "fade" as const, gestureEnabled: false };

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: KARELA.color.bg }}>
      <AuthProvider>
        <AuthGate>
          <Stack
            screenOptions={{
              headerShown: false,
              gestureEnabled: true,
              fullScreenGestureEnabled: true, // swipe back from anywhere, not only the edge
              animation: "default",
              contentStyle: { backgroundColor: KARELA.color.bg },
            }}
          >
            {/* Worlds: crossfade, no swipe back between them */}
            <Stack.Screen name="index" options={world} />
            <Stack.Screen name="auth/login" options={world} />
            <Stack.Screen name="auth/signup" options={{ animation: "default" }} />
            <Stack.Screen name="auth/reset" options={{ animation: "default" }} />
            <Stack.Screen name="drawer" options={world} />

            {/* The run: a full-screen layer over the app. No swipe to close
                mid-run; it ends with Stop. */}
            <Stack.Screen
              name="run"
              options={{ presentation: "fullScreenModal", animation: "slide_from_bottom", gestureEnabled: false }}
            />
            {/* The result of a run: rises from below, saved with a button. */}
            <Stack.Screen name="summary" options={{ animation: "slide_from_bottom", gestureEnabled: false }} />

            {/* Everything else is pushed with the native transition and swipe back. */}
            <Stack.Screen name="settings/index" />
            <Stack.Screen name="settings/privacy-zones" />
            <Stack.Screen name="settings/saved-places" />
            <Stack.Screen name="settings/your-data" />
            <Stack.Screen name="shop" />
            <Stack.Screen name="scout-pass" />
            <Stack.Screen name="progress" />
            <Stack.Screen name="calendar" />
            <Stack.Screen name="performanceGraph" />
            <Stack.Screen name="ai_coach" />
            <Stack.Screen name="indoor" />
            <Stack.Screen name="territory-map" />
            <Stack.Screen name="homepage/CustomizeAni" />
            <Stack.Screen name="dashboard/character_creation" />
          </Stack>
        </AuthGate>
      </AuthProvider>
    </GestureHandlerRootView>
  );
}
