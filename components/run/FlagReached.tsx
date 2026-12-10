import { KARELA } from "@/styles/designSystem";
import { haptic, spring } from "@/styles/motion";
import { Ionicons } from "@expo/vector-icons";
import React, { useEffect } from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";

const SHOW_MS = 2200;

/**
 * The moment you reach a flag: a firm haptic, and a card that springs in,
 * shows a ring of progress (one segment per flag, the new one fills), then
 * slides away. One orchestrated moment, no confetti.
 * With Reduce Motion the card just fades in and out; the haptic stays.
 */
export const FlagReached = ({
  reached,
  total,
  onDone,
}: {
  /** how many flags are reached now (1-based) */
  reached: number;
  total: number;
  onDone: () => void;
}) => {
  const reduce = useReducedMotion();
  const scale = useSharedValue(reduce ? 1 : 0.6);
  const opacity = useSharedValue(0);
  const lift = useSharedValue(0);
  const fill = useSharedValue(0);
  const last = reached >= total;

  useEffect(() => {
    if (last) haptic.success();
    else haptic.commit();
    opacity.value = withSequence(withTiming(1, { duration: 140 }), withDelay(SHOW_MS - 400, withTiming(0, { duration: 260 })));
    if (!reduce) {
      scale.value = withSpring(1, spring.bouncy);
      lift.value = withDelay(SHOW_MS - 400, withTiming(-16, { duration: 260 }));
      fill.value = withDelay(180, withSpring(1, spring.smooth));
    } else {
      fill.value = 1;
    }
    const t = setTimeout(onDone, SHOW_MS);
    return () => clearTimeout(t);
    // One run of the moment per flag (the parent keys this by flag).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const card = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: lift.value }, { scale: scale.value }],
  }));
  const newSegment = useAnimatedStyle(() => ({ transform: [{ scaleX: fill.value }] }));

  return (
    <View pointerEvents="none" style={s.wrap}>
      <Animated.View
        style={[s.card, card]}
        accessibilityLiveRegion="polite"
        accessibilityLabel={last ? "Last flag reached" : `Flag ${reached} of ${total} reached`}
      >
        <View style={[s.badge, last && s.badgeLast]}>
          <Ionicons name={last ? "trophy" : "flag"} size={22} color={KARELA.color.onBright} />
        </View>
        <View style={s.body}>
          <Text style={s.title}>{last ? "Last flag reached" : `Flag ${reached} of ${total}`}</Text>
          <View style={s.track}>
            {Array.from({ length: total }, (_, i) => (
              <View key={i} style={s.segment}>
                {i < reached - 1 && <View style={s.segmentFill} />}
                {i === reached - 1 && <Animated.View style={[s.segmentFill, s.segmentNew, newSegment]} />}
              </View>
            ))}
          </View>
        </View>
      </Animated.View>
    </View>
  );
};

const s = StyleSheet.create({
  wrap: { position: "absolute", top: "28%", left: 0, right: 0, alignItems: "center", zIndex: 1500 },
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: KARELA.space.md,
    paddingVertical: KARELA.space.md,
    paddingHorizontal: KARELA.space.lg,
    borderRadius: KARELA.corner.card,
    borderCurve: "continuous",
    backgroundColor: KARELA.color.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: KARELA.color.gold,
    minWidth: 220,
  },
  badge: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: KARELA.color.gold,
  },
  badgeLast: { backgroundColor: KARELA.color.brand },
  body: { gap: KARELA.space.xs, flexShrink: 1 },
  title: { ...KARELA.text.headline, color: KARELA.color.textPrimary },
  track: { flexDirection: "row", gap: 4 },
  segment: { flex: 1, minWidth: 14, height: 6, borderRadius: 3, backgroundColor: KARELA.color.surfaceSoft, overflow: "hidden" },
  segmentFill: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: KARELA.color.gold },
  segmentNew: { transformOrigin: "left" },
});
