import { KARELA } from "@/styles/designSystem";
import { haptic, spring } from "@/styles/motion";
import { Ionicons } from "@expo/vector-icons";
import React, { useRef } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Animated, {
  Easing,
  cancelAnimation,
  runOnJS,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import Svg, { Circle } from "react-native-svg";

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/**
 * Press and hold to confirm (MOTION_PLAN.md section 4): a ring fills around
 * the button while the finger stays down. Let go early and it springs back;
 * hold the whole time and onComplete runs with a success haptic. Replaces a
 * "Are you sure?" alert for Finish, so it's quick but never accidental.
 *
 * Screen readers can't hold, so for them a single tap completes it.
 */
export const HoldButton = ({
  label,
  icon = "stop",
  onComplete,
  holdMs = 800,
  color = KARELA.color.danger,
  size = 72,
}: {
  label: string;
  icon?: keyof typeof Ionicons.glyphMap;
  onComplete: () => void;
  holdMs?: number;
  color?: string;
  size?: number;
}) => {
  const p = useSharedValue(0);
  const scale = useSharedValue(1);
  const done = useRef(false);
  const stroke = 4;
  const r = (size + 10 - stroke) / 2;
  const c = 2 * Math.PI * r;

  const complete = () => {
    if (done.current) return;
    done.current = true;
    haptic.success();
    onComplete();
  };

  const ring = useAnimatedProps(() => ({ strokeDashoffset: c * (1 - p.value) }));
  const press = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  return (
    <View style={s.wrap}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint="Press and hold"
        accessibilityActions={[{ name: "activate" }]}
        onAccessibilityAction={complete}
        onPressIn={() => {
          done.current = false;
          haptic.warn();
          scale.value = withSpring(0.92, spring.press);
          p.value = withTiming(1, { duration: holdMs, easing: Easing.linear }, (finished) => {
            if (finished) runOnJS(complete)();
          });
        }}
        onPressOut={() => {
          scale.value = withSpring(1, spring.press);
          if (!done.current) {
            cancelAnimation(p);
            p.value = withSpring(0, spring.snappy);
          }
        }}
      >
        <View style={{ width: size + 10, height: size + 10, alignItems: "center", justifyContent: "center" }}>
          <Svg width={size + 10} height={size + 10} style={StyleSheet.absoluteFill}>
            <Circle cx={(size + 10) / 2} cy={(size + 10) / 2} r={r} stroke={KARELA.color.line} strokeWidth={stroke} fill="none" />
            <AnimatedCircle
              cx={(size + 10) / 2}
              cy={(size + 10) / 2}
              r={r}
              stroke={color}
              strokeWidth={stroke}
              strokeLinecap="round"
              fill="none"
              strokeDasharray={`${c} ${c}`}
              animatedProps={ring}
              transform={`rotate(-90 ${(size + 10) / 2} ${(size + 10) / 2})`}
            />
          </Svg>
          <Animated.View style={[s.core, { width: size, height: size, borderRadius: size / 2, backgroundColor: color }, press]}>
            <Ionicons name={icon} size={Math.round(size * 0.38)} color={KARELA.color.onBright} />
          </Animated.View>
        </View>
      </Pressable>
      <Text style={s.label}>{label}</Text>
    </View>
  );
};

const s = StyleSheet.create({
  wrap: { alignItems: "center", gap: 6 },
  core: { alignItems: "center", justifyContent: "center" },
  label: { ...KARELA.text.caption, color: KARELA.color.textSecondary },
});
