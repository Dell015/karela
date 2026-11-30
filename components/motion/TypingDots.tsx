import { KARELA } from "@/styles/designSystem";
import React, { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from "react-native-reanimated";

/** Three dots that rise in turn while Ani is writing. Still dots with Reduce Motion. */
const Dot = ({ delay }: { delay: number }) => {
  const reduce = useReducedMotion();
  const y = useSharedValue(0);
  useEffect(() => {
    if (reduce) return;
    y.value = withDelay(
      delay,
      withRepeat(
        withSequence(
          withTiming(-4, { duration: 260, easing: Easing.out(Easing.quad) }),
          withTiming(0, { duration: 260, easing: Easing.in(Easing.quad) }),
          withTiming(0, { duration: 300 }),
        ),
        -1,
      ),
    );
    return () => cancelAnimation(y);
  }, [delay, reduce, y]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  return <Animated.View style={[s.dot, style]} />;
};

export const TypingDots = () => (
  <View style={s.row} accessibilityLabel="Ani is writing" accessibilityLiveRegion="polite">
    <Dot delay={0} />
    <Dot delay={140} />
    <Dot delay={280} />
  </View>
);

const s = StyleSheet.create({
  row: { flexDirection: "row", gap: 5, paddingVertical: 4, paddingHorizontal: 2 },
  dot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: KARELA.color.textSecondary },
});
