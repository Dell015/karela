import { KARELA } from "@/styles/designSystem";
import { haptic, spring } from "@/styles/motion";
import React, { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text } from "react-native";
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSequence, withSpring, withTiming } from "react-native-reanimated";

/**
 * 3, 2, 1, Go before a run (MOTION_PLAN.md S7). Each number pops in with the
 * bouncy spring and a light tap; "Go" gets a firmer one. Tap anywhere to
 * skip. With Reduce Motion the numbers only fade.
 */
export const Countdown = ({ onDone }: { onDone: () => void }) => {
  const steps = ["3", "2", "1", "Go"];
  const [i, setI] = useState(0);
  const reduce = useReducedMotion();
  const scale = useSharedValue(0.4);
  const opacity = useSharedValue(0);
  const finished = useRef(false);

  const finish = () => {
    if (finished.current) return;
    finished.current = true;
    onDone();
  };

  useEffect(() => {
    if (i >= steps.length) {
      finish();
      return;
    }
    if (steps[i] === "Go") haptic.commit();
    else haptic.tap();
    scale.value = reduce ? 1 : 0.4;
    scale.value = reduce ? 1 : withSequence(withSpring(1, spring.bouncy), withTiming(0.85, { duration: 250 }));
    opacity.value = withSequence(withTiming(1, { duration: 120 }), withTiming(1, { duration: 400 }), withTiming(0, { duration: 160 }));
    const t = setTimeout(() => setI((n) => n + 1), steps[i] === "Go" ? 500 : 700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i]);

  const style = useAnimatedStyle(() => ({ opacity: opacity.value, transform: [{ scale: scale.value }] }));

  return (
    <Pressable style={s.layer} onPress={finish} accessibilityRole="button" accessibilityLabel="Starting. Tap to start now.">
      <Animated.View style={style}>
        <Text style={[s.num, steps[i] === "Go" && s.go]}>{steps[Math.min(i, steps.length - 1)]}</Text>
      </Animated.View>
      <Text style={s.hint}>Tap to skip</Text>
    </Pressable>
  );
};

const s = StyleSheet.create({
  layer: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 2000,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(14,25,22,0.55)",
  },
  num: { fontFamily: KARELA.font.black, fontSize: 120, lineHeight: 130, color: KARELA.color.textPrimary, fontVariant: ["tabular-nums"] },
  go: { color: KARELA.color.brand },
  hint: { ...KARELA.text.callout, color: KARELA.color.textMuted, position: "absolute", bottom: 80 },
});
