import { KARELA } from "@/styles/designSystem";
import { haptic } from "@/styles/motion";
import { clockText, kmText, paceText } from "@/services/runMath";
import { Ionicons } from "@expo/vector-icons";
import React, { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, { FadeIn, FadeOut, LinearTransition } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Glass } from "@/components/ui/Glass";
import { ROLE_CONFIG } from "@/components/CivicHUD";
import type { CivicRole } from "@/services/engines/ResonanceSystem";

/**
 * The live panel during a run, in two sizes.
 *
 * Collapsed (the default): one row with the three numbers a runner glances
 * at (distance, time, average pace), so most of the map stays visible.
 * Expanded: big distance and time, current pace, GPS, checkpoints and the
 * Resonance row. Tap the panel or drag it down to open it; tap or drag up
 * to close it.
 *
 * Warnings (paused, in a vehicle, weak GPS) show in both sizes, because
 * they change what the numbers mean.
 */

type Gps = "waiting" | "good" | "fair" | "weak";

export const gpsQuality = (accuracyM: number | null, hasFix: boolean): Gps => {
  if (!hasFix || accuracyM === null) return "waiting";
  if (accuracyM <= 10) return "good";
  if (accuracyM <= 20) return "fair";
  return "weak";
};

export const GPS_LABEL: Record<Gps, string> = { waiting: "Finding GPS", good: "GPS good", fair: "GPS fair", weak: "GPS weak" };
export const GPS_COLOR: Record<Gps, string> = {
  waiting: KARELA.color.textMuted,
  good: KARELA.color.brand,
  fair: KARELA.color.gold,
  weak: KARELA.color.civic,
};

/** "40 m" under a kilometre, "1.2 km" past it. */
const gapText = (m: number) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`);

const resize = LinearTransition.springify().duration(380).dampingRatio(1);
const appear = FadeIn.duration(180).delay(80);
const vanish = FadeOut.duration(120);

export const RunHUD = ({
  meters,
  seconds,
  avgPaceS,
  speedKmh,
  gps,
  paused,
  inVehicle,
  noSteps = false,
  flags,
  resonance,
  ghostGapM,
}: {
  meters: number;
  seconds: number;
  avgPaceS: number | null;
  /** current speed from GPS */
  speedKmh: number;
  gps: Gps;
  paused: boolean;
  /** the last stretch was too fast to be on foot */
  inVehicle: boolean;
  /** the last stretch had too few steps to be running (QA H4) */
  noSteps?: boolean;
  /** checkpoints on the route, if any */
  flags?: { reached: number; total: number };
  /** Resonance role and stamina (0 to 1), shown in the expanded panel. */
  resonance?: { role: CivicRole; stamina: number };
  /** Ghost distance minus user distance: positive means ghost ahead. null when disabled. */
  ghostGapM?: number | null;
}) => {
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  // Current pace from GPS speed; below a slow walk it means nothing.
  const nowPace = speedKmh >= 3 ? 3600 / speedKmh : null;

  const setTo = (next: boolean) => {
    if (next === open) return;
    haptic.select();
    setOpen(next);
  };
  const toggle = () => setTo(!open);

  // Drag down opens, drag up closes. Small drags are left to the tap.
  const pull = usePanGesture({
    activeOffsetY: [-12, 12],
    onDeactivate: (e) => {
      "worklet";
      if (e.translationY > 24) scheduleOnRN(setTo, true);
      else if (e.translationY < -24) scheduleOnRN(setTo, false);
    },
  });

  const status = paused
    ? { icon: "pause" as const, text: "Paused. Distance and time aren't counting.", color: KARELA.color.gold }
    : inVehicle
      ? { icon: "car-outline" as const, text: "Moving too fast for running. This stretch doesn't count.", color: KARELA.color.danger }
      : noSteps
        ? { icon: "footsteps-outline" as const, text: "No steps detected. This stretch doesn't count.", color: KARELA.color.danger }
        : gps === "waiting"
          ? { icon: "locate-outline" as const, text: "Finding your location. Stay in the open for a moment.", color: KARELA.color.textSecondary }
          : gps === "weak"
            ? { icon: "cellular-outline" as const, text: "Weak GPS. Distance may lag until the signal improves.", color: KARELA.color.civic }
            : null;

  const ghost =
    ghostGapM === null || ghostGapM === undefined
      ? null
      : Math.round(Math.abs(ghostGapM)) === 0
        ? { icon: "swap-horizontal" as const, text: "Level with your ghost", color: KARELA.color.aqua }
        : ghostGapM > 0
          ? { icon: "arrow-up-circle" as const, text: `Ghost ${gapText(ghostGapM)} ahead`, color: KARELA.color.aqua }
          : { icon: "arrow-down-circle" as const, text: `Ghost ${gapText(-ghostGapM)} behind`, color: KARELA.color.brand };
  const a11y = `${kmText(meters)} kilometres in ${clockText(seconds)}. Average pace ${paceText(avgPaceS)} per kilometre. ${GPS_LABEL[gps]}.${resonance ? ` ${ROLE_CONFIG[resonance.role].label}, ${Math.round(resonance.stamina * 100)} percent stamina.` : ""}${ghost ? ` ${ghost.text}.` : ""}${paused ? " Paused." : ""}`;
  const timeColor = paused ? { color: KARELA.color.gold } : null;

  return (
    <View style={[s.wrap, { top: insets.top + KARELA.space.sm }]} pointerEvents="box-none">
      <GestureDetector gesture={pull}>
        <Animated.View layout={resize}>
          <Pressable
            onPress={toggle}
            accessible
            accessibilityRole="button"
            accessibilityLabel={a11y}
            accessibilityHint={open ? "Shows fewer numbers" : "Shows all run details"}
            accessibilityState={{ expanded: open }}
          >
            <Glass live radius={KARELA.corner.hero} style={[s.card, paused && s.cardPaused]}>
              {open ? (
                <Animated.View key="full" entering={appear} exiting={vanish}>
                  <View style={s.main}>
                    <View style={{ flex: 1 }}>
                      <Text style={s.bigValue} numberOfLines={1} adjustsFontSizeToFit>
                        {kmText(meters)}
                        <Text style={s.bigUnit}> km</Text>
                      </Text>
                      <Text style={s.label}>Distance</Text>
                    </View>
                    <View style={s.mainRule} />
                    <View style={{ flex: 1, alignItems: "flex-end" }}>
                      <Text style={[s.bigValue, timeColor]} numberOfLines={1} adjustsFontSizeToFit>
                        {clockText(seconds)}
                      </Text>
                      <Text style={s.label}>Time</Text>
                    </View>
                  </View>

                  <View style={s.sub}>
                    <View style={s.subItem}>
                      <Text style={s.subValue}>{paceText(avgPaceS)}</Text>
                      <Text style={s.label}>Avg pace /km</Text>
                    </View>
                    <View style={s.subItem}>
                      <Text style={s.subValue}>{paused ? "--" : paceText(nowPace)}</Text>
                      <Text style={s.label}>Now /km</Text>
                    </View>
                    <View style={[s.subItem, { alignItems: "flex-end" }]}>
                      <View style={s.gpsRow}>
                        <Ionicons name="navigate" size={12} color={GPS_COLOR[gps]} />
                        <Text style={s.gpsText}>{GPS_LABEL[gps]}</Text>
                      </View>
                      {flags && flags.total > 0 ? (
                        <Text style={s.label}>
                          Checkpoints {flags.reached} of {flags.total}
                        </Text>
                      ) : (
                        <Text style={s.label}>Signal</Text>
                      )}
                    </View>
                  </View>

                  {resonance && (
                    <View style={s.resonance}>
                      <Text style={[s.roleLabel, { color: ROLE_CONFIG[resonance.role].color }]}>
                        {ROLE_CONFIG[resonance.role].label}
                      </Text>
                      <Text style={s.roleSub} numberOfLines={1}>
                        {ROLE_CONFIG[resonance.role].sub}
                      </Text>
                      <Text style={s.stamina}>
                        {Math.round(resonance.stamina * 100)}
                        <Text style={s.label}>% stamina</Text>
                      </Text>
                    </View>
                  )}
                </Animated.View>
              ) : (
                <Animated.View key="mini" entering={appear} exiting={vanish} style={s.mini}>
                  <View style={s.miniItem}>
                    <Text style={s.miniValue} numberOfLines={1} adjustsFontSizeToFit>
                      {kmText(meters)}
                      <Text style={s.miniUnit}> km</Text>
                    </Text>
                    <Text style={s.label}>Distance</Text>
                  </View>
                  <View style={[s.miniItem, s.center]}>
                    <Text style={[s.miniValue, timeColor]} numberOfLines={1} adjustsFontSizeToFit>
                      {clockText(seconds)}
                    </Text>
                    <Text style={s.label}>Time</Text>
                  </View>
                  <View style={[s.miniItem, s.end]}>
                    <Text style={s.miniValue} numberOfLines={1} adjustsFontSizeToFit>
                      {paceText(avgPaceS)}
                    </Text>
                    <Text style={s.label}>Avg /km</Text>
                  </View>
                </Animated.View>
              )}

              {ghost && (
                <View style={s.status}>
                  {/* Words and shape, not colour alone (QA M9). */}
                  <Ionicons name={ghost.icon} size={16} color={ghost.color} />
                  <Text style={[s.statusText, { color: ghost.color }]}>{ghost.text}</Text>
                </View>
              )}

              {status && (
                <View style={s.status}>
                  <Ionicons name={status.icon} size={16} color={status.color} />
                  <Text style={[s.statusText, { color: status.color }]}>{status.text}</Text>
                </View>
              )}

              {/* Grabber: says "this pulls down" without words. */}
              <View style={s.grabber} />
            </Glass>
          </Pressable>
        </Animated.View>
      </GestureDetector>
    </View>
  );
};

const s = StyleSheet.create({
  wrap: { position: "absolute", left: KARELA.space.md, right: KARELA.space.md, zIndex: 1000 },
  card: {
    paddingHorizontal: KARELA.space.lg,
    paddingTop: KARELA.space.md,
    paddingBottom: KARELA.space.sm,
  },
  cardPaused: { borderColor: KARELA.color.gold, borderWidth: 1 },
  main: { flexDirection: "row", alignItems: "flex-end", gap: KARELA.space.md },
  mainRule: { width: 1, alignSelf: "stretch", backgroundColor: KARELA.color.line, marginVertical: 4 },
  bigValue: { color: KARELA.color.textPrimary, fontSize: 40, lineHeight: 46, fontFamily: KARELA.font.black, fontVariant: ["tabular-nums"] },
  bigUnit: { color: KARELA.color.textSecondary, fontSize: KARELA.size.h2, fontFamily: KARELA.font.bold },
  label: { color: KARELA.color.textMuted, fontSize: KARELA.size.caption, fontFamily: KARELA.font.regular, marginTop: 1 },
  mini: { flexDirection: "row", alignItems: "flex-end" },
  miniItem: { flex: 1 },
  center: { alignItems: "center" },
  end: { alignItems: "flex-end" },
  miniValue: { color: KARELA.color.textPrimary, fontSize: 26, lineHeight: 31, fontFamily: KARELA.font.black, fontVariant: ["tabular-nums"] },
  miniUnit: { color: KARELA.color.textSecondary, fontSize: 15, fontFamily: KARELA.font.bold },
  sub: {
    flexDirection: "row",
    marginTop: KARELA.space.md,
    paddingTop: KARELA.space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: KARELA.glass.edge,
  },
  subItem: { flex: 1 },
  subValue: { color: KARELA.color.textPrimary, fontSize: KARELA.size.h2, fontFamily: KARELA.font.bold, fontVariant: ["tabular-nums"] },
  gpsRow: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 24 },
  gpsText: { color: KARELA.color.textSecondary, fontSize: KARELA.size.label, fontFamily: KARELA.font.medium },
  resonance: {
    flexDirection: "row",
    alignItems: "center",
    gap: KARELA.space.sm,
    marginTop: KARELA.space.sm,
    paddingTop: KARELA.space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: KARELA.glass.edge,
  },
  roleLabel: { fontSize: KARELA.size.label, fontFamily: KARELA.font.bold },
  roleSub: { flex: 1, color: KARELA.color.textMuted, fontSize: KARELA.size.label, fontFamily: KARELA.font.regular },
  stamina: { color: KARELA.color.textPrimary, fontSize: KARELA.size.label, fontFamily: KARELA.font.bold, fontVariant: ["tabular-nums"] },
  status: {
    flexDirection: "row",
    alignItems: "center",
    gap: KARELA.space.sm,
    marginTop: KARELA.space.sm,
    paddingTop: KARELA.space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: KARELA.glass.edge,
  },
  statusText: { flex: 1, fontSize: KARELA.size.label, fontFamily: KARELA.font.medium, lineHeight: 17 },
  grabber: {
    alignSelf: "center",
    width: 36,
    height: 4,
    borderRadius: 2,
    marginTop: KARELA.space.sm,
    backgroundColor: KARELA.color.line,
  },
});
