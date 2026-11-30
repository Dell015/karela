import { KarelaIcon, KarelaIconName } from "@/components/icons/KarelaIcon";
import { KARELA } from "@/styles/designSystem";
import { haptic, spring } from "@/styles/motion";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import type { BottomTabBarProps } from "expo-router/js-tabs";
import React, { useEffect, useState } from "react";
import { Keyboard, Pressable, StyleSheet, Text, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Glass } from "@/components/ui/Glass";
import { PressableScale } from "@/components/ui/PressableScale";

/**
 * The bottom dock: the app's tab bar (app/drawer/_layout.tsx).
 *
 *   Home  Quests  [Run]  Squad  You
 *
 * Like an iOS tab bar, switching tabs is instant: only the selection
 * indicator moves, with the snappy spring, and a selection haptic plays.
 * Run is the gradient button: it opens the full-screen run (app/run.tsx)
 * on top, so it isn't a tab.
 *
 * The dock is live glass (components/ui/Glass.tsx): Liquid Glass on iOS 26,
 * a blur on older iOS, a tinted fill on Android.
 */
type IconName = keyof typeof Ionicons.glyphMap;

const TABS: Record<string, { label: string; icon: IconName; iconActive: IconName; karela?: KarelaIconName }> = {
  dashboard: { label: "Home", icon: "home-outline", iconActive: "home" },
  quests: { label: "Quests", icon: "trophy-outline", iconActive: "trophy", karela: "medal" },
  guilds: { label: "Squad", icon: "people-outline", iconActive: "people", karela: "squad" },
  profile: { label: "You", icon: "person-circle-outline", iconActive: "person-circle" },
};
/** Slot order; "run" is the centre button. */
const ORDER = ["dashboard", "quests", "run", "guilds", "profile"] as const;

/** Space a screen should leave at the bottom so content clears the dock. */
export const DOCK_SPACE = 120;

export const DynamicDock = ({ state, navigateToTab }: BottomTabBarProps) => {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [width, setWidth] = useState(0);
  const slot = width / ORDER.length;

  const activeName = state.routes[state.index]?.name;
  const activeSlot = Math.max(0, ORDER.indexOf(activeName as (typeof ORDER)[number]));

  // The pill behind the active tab slides with the snappy spring.
  const x = useSharedValue(0);
  useEffect(() => {
    if (slot > 0) x.value = withSpring(activeSlot * slot, spring.snappy);
  }, [activeSlot, slot, x]);
  const pill = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));

  // Get out of the way while typing.
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener("keyboardDidShow", () => setKeyboardOpen(true));
    const hide = Keyboard.addListener("keyboardDidHide", () => setKeyboardOpen(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  if (keyboardOpen || !TABS[activeName ?? ""]) return null;

  const go = (name: string) => {
    const route = state.routes.find((r) => r.name === name);
    if (!route) return;
    if (name !== activeName) {
      haptic.select();
      navigateToTab(route.key);
    }
  };

  return (
    <View style={[styles.container, { paddingBottom: Math.max(insets.bottom - 6, KARELA.space.md) }]} pointerEvents="box-none">
      <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} accessibilityRole="tablist">
      <Glass live radius={32} style={styles.dock}>
        {slot > 0 && activeName !== "run" ? (
          <Animated.View style={[styles.pillWrap, { width: slot }, pill]} pointerEvents="none">
            <View style={styles.pill} />
          </Animated.View>
        ) : null}
        {ORDER.map((name) => {
          if (name === "run") {
            return (
              <View key="run" style={styles.slot}>
                <PressableScale
                  kind="icon"
                  feedback="commit"
                  onPress={() => router.push("/run")}
                  accessibilityRole="button"
                  accessibilityLabel="Start a run"
                  style={styles.run}
                >
                  <LinearGradient
                    colors={KARELA.gradient}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={styles.runFill}
                  >
                    <Ionicons name="play" size={24} color={KARELA.color.onBright} style={{ marginLeft: 3 }} />
                  </LinearGradient>
                </PressableScale>
              </View>
            );
          }
          const tab = TABS[name];
          const active = name === activeName;
          const color = active ? KARELA.color.brand : KARELA.color.textMuted;
          return (
            <Pressable
              key={name}
              style={styles.slot}
              onPress={() => go(name)}
              accessibilityRole="tab"
              accessibilityLabel={tab.label}
              accessibilityState={{ selected: active }}
            >
              {tab.karela ? (
                <KarelaIcon name={tab.karela} size={22} color={color} fillOpacity={active ? 0.3 : 0} />
              ) : (
                <Ionicons name={active ? tab.iconActive : tab.icon} size={22} color={color} />
              )}
              <Text style={[styles.label, active && styles.labelActive]}>{tab.label}</Text>
            </Pressable>
          );
        })}
      </Glass>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: KARELA.space.lg,
  },
  dock: {
    flexDirection: "row",
    alignItems: "center",
    height: 64,
  },
  slot: { flex: 1, height: "100%", alignItems: "center", justifyContent: "center", gap: 2 },
  pillWrap: { position: "absolute", top: 0, bottom: 0, left: 0, alignItems: "center", justifyContent: "center" },
  pill: { width: 56, height: 48, borderRadius: 24, borderCurve: "continuous", backgroundColor: "rgba(255,255,255,0.14)" },
  run: {
    width: 52,
    height: 52,
    borderRadius: 26,
    shadowColor: KARELA.color.aqua,
    shadowOpacity: 0.35,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
  },
  runFill: { flex: 1, borderRadius: 26, alignItems: "center", justifyContent: "center" },
  label: { fontFamily: KARELA.font.medium, fontSize: 11, lineHeight: 13, color: KARELA.color.textMuted },
  labelActive: { color: KARELA.color.textPrimary },
});
