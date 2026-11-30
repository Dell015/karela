/**
 * Small shared pieces, so every screen draws them the same way
 * (docs/UI_PLAN.md). All motion uses styles/motion.ts and runs on the UI
 * thread; with Reduce Motion on, springs jump to the end.
 */
import { KARELA } from "@/styles/designSystem";
import { countUp, spring } from "@/styles/motion";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient as Gradient } from "expo-linear-gradient";
import React, { useEffect } from "react";
import { StyleSheet, Text, TextInput, TextStyle, View, ViewStyle } from "react-native";
import Animated, {
  Easing,
  useAnimatedProps,
  useAnimatedStyle,
  useDerivedValue,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import Svg, { Circle, Defs, LinearGradient, Stop } from "react-native-svg";

import { Button } from "./Button";

type IconName = keyof typeof Ionicons.glyphMap;

/* ---------- Tag: a small label, the only other place pills are used ---------- */

const TAG_TONES = {
  neutral: { bg: KARELA.glass.fill, fg: KARELA.color.textSecondary },
  brand: { bg: "rgba(124,242,5,0.14)", fg: KARELA.color.brand },
  reward: { bg: "rgba(255,214,10,0.14)", fg: KARELA.color.gold },
  civic: { bg: "rgba(255,159,28,0.14)", fg: KARELA.color.civic },
  danger: { bg: "rgba(255,77,109,0.14)", fg: KARELA.color.danger },
  ghost: { bg: "rgba(0,245,212,0.12)", fg: KARELA.color.aqua },
} as const;

export const Tag = ({
  label,
  tone = "neutral",
  icon,
  style,
}: {
  label: string;
  tone?: keyof typeof TAG_TONES;
  icon?: IconName;
  style?: ViewStyle;
}) => {
  const t = TAG_TONES[tone];
  return (
    <View style={[s.tag, { backgroundColor: t.bg }, style]}>
      {icon ? <Ionicons name={icon} size={12} color={t.fg} /> : null}
      <Text style={[s.tagText, { color: t.fg }]}>{label}</Text>
    </View>
  );
};

/* ---------- ProgressBar: fills with the smooth spring ---------- */

/** Fills with the Karela gradient unless a role colour is passed (gold for rewards, orange for civic). */
export const ProgressBar = ({
  value,
  color,
  height = 6,
  style,
}: {
  /** 0 to 1 */
  value: number;
  color?: string;
  height?: number;
  style?: ViewStyle;
}) => {
  const width = useSharedValue(0);
  const p = useSharedValue(0);
  const target = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  useEffect(() => {
    p.value = withSpring(target, spring.smooth);
  }, [target, p]);
  // translateX, not width: only transforms animate (no layout per frame).
  const fill = useAnimatedStyle(() => ({ transform: [{ translateX: -(1 - p.value) * width.value }] }));
  return (
    <View
      style={[s.track, { height, borderRadius: height / 2 }, style]}
      onLayout={(e) => {
        width.value = e.nativeEvent.layout.width;
      }}
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(target * 100) }}
    >
      <Animated.View style={[StyleSheet.absoluteFill, { borderRadius: height / 2, overflow: "hidden" }, color ? { backgroundColor: color } : null, fill]}>
        {color ? null : (
          <Gradient colors={KARELA.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
        )}
      </Animated.View>
    </View>
  );
};

/* ---------- ProgressRing: the level ring, filled with the Karela gradient ---------- */

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

export const ProgressRing = ({
  value,
  size = 64,
  stroke = 6,
  children,
  colors = KARELA.gradient,
}: {
  value: number;
  size?: number;
  stroke?: number;
  children?: React.ReactNode;
  colors?: readonly [string, string];
}) => {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const p = useSharedValue(0);
  const target = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  useEffect(() => {
    p.value = withSpring(target, spring.smooth);
  }, [target, p]);
  const props = useAnimatedProps(() => ({ strokeDashoffset: c * (1 - p.value) }));
  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id="karela-ring" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={colors[0]} />
            <Stop offset="1" stopColor={colors[1]} />
          </LinearGradient>
        </Defs>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={KARELA.color.lineSoft} strokeWidth={stroke} fill="none" />
        <AnimatedCircle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke="url(#karela-ring)"
          strokeWidth={stroke}
          strokeLinecap="round"
          fill="none"
          strokeDasharray={`${c} ${c}`}
          animatedProps={props}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </Svg>
      {children}
    </View>
  );
};

/* ---------- AnimatedNumber: counts up when the value changes ---------- */

const AnimatedTextInput = Animated.createAnimatedComponent(TextInput);

export const AnimatedNumber = ({
  value,
  from,
  decimals = 0,
  style,
  format,
}: {
  value: number;
  /** Count up from this on first show (e.g. 0 on the run summary). Default: no count on mount. */
  from?: number;
  /** Digits after the point, e.g. 2 for km. */
  decimals?: number;
  style?: TextStyle | TextStyle[];
  /** Text for screen readers and the first frame; defaults to the same format. */
  format?: (n: number) => string;
}) => {
  const n = useSharedValue(from ?? value);
  useEffect(() => {
    n.value = withTiming(Number.isFinite(value) ? value : 0, countUp);
  }, [value, n]);
  const text = useDerivedValue(() => {
    "worklet";
    // Thousands separators by hand: regex literals aren't safe in worklets.
    const fixed = Math.abs(n.value).toFixed(decimals);
    const dot = fixed.indexOf(".");
    const digits = dot >= 0 ? fixed.slice(0, dot) : fixed;
    let out = "";
    for (let i = 0; i < digits.length; i++) {
      if (i > 0 && (digits.length - i) % 3 === 0) out += ",";
      out += digits[i];
    }
    if (dot >= 0) out += fixed.slice(dot);
    return n.value < 0 ? "-" + out : out;
  });
  const label = format ? format(value) : value.toLocaleString("en-PH", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  const props = useAnimatedProps(() => ({ text: text.value, defaultValue: text.value }) as any);
  return (
    <AnimatedTextInput
      editable={false}
      underlineColorAndroid="transparent"
      style={[s.number, style]}
      animatedProps={props}
      defaultValue={label}
      accessibilityLabel={label}
    />
  );
};

/* ---------- Stat: a big number with a small label under it ---------- */

export const Stat = ({
  value,
  label,
  tone = "default",
  small,
  style,
}: {
  value: string | number;
  label: string;
  tone?: "default" | "reward" | "brand";
  small?: boolean;
  style?: ViewStyle;
}) => (
  <View style={style}>
    <Text
      style={[
        small ? KARELA.text.statSm : KARELA.text.stat,
        { color: tone === "reward" ? KARELA.color.gold : tone === "brand" ? KARELA.color.brand : KARELA.color.textPrimary },
      ]}
    >
      {value}
    </Text>
    <Text style={s.statLabel}>{label}</Text>
  </View>
);

/* ---------- EmptyState: say what to do next, with one button ---------- */

export const EmptyState = ({
  icon,
  title,
  body,
  action,
  onAction,
  style,
}: {
  icon?: IconName;
  title: string;
  body?: string;
  action?: string;
  onAction?: () => void;
  style?: ViewStyle;
}) => (
  <View style={[s.empty, style]}>
    {icon ? <Ionicons name={icon} size={28} color={KARELA.color.textMuted} /> : null}
    <Text style={s.emptyTitle}>{title}</Text>
    {body ? <Text style={s.emptyBody}>{body}</Text> : null}
    {action && onAction ? <Button label={action} variant="secondary" size="sm" onPress={onAction} style={{ marginTop: KARELA.space.md, alignSelf: "center" }} /> : null}
  </View>
);

/* ---------- Skeleton: a placeholder in the real layout while loading ---------- */

export const Skeleton = ({ height = 16, width = "100%", radius = 8, style }: {
  height?: number;
  width?: number | `${number}%`;
  radius?: number;
  style?: ViewStyle;
}) => {
  const reduceMotion = useReducedMotion();
  const o = useSharedValue(0.5);
  useEffect(() => {
    if (reduceMotion) return;
    o.value = withRepeat(withTiming(1, { duration: 1200, easing: Easing.inOut(Easing.quad) }), -1, true);
  }, [o, reduceMotion]);
  const a = useAnimatedStyle(() => ({ opacity: o.value }));
  return <Animated.View style={[{ height, width, borderRadius: radius, backgroundColor: KARELA.color.lineSoft }, a, style]} />;
};

const s = StyleSheet.create({
  tag: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: KARELA.corner.pill,
    borderCurve: "continuous",
  },
  tagText: { fontFamily: KARELA.font.bold, fontSize: 12, lineHeight: 16 },
  track: { backgroundColor: KARELA.color.line, overflow: "hidden", width: "100%" },
  number: { padding: 0, margin: 0, color: KARELA.color.textPrimary, ...KARELA.text.statSm },
  statLabel: { ...KARELA.text.caption, color: KARELA.color.textMuted, marginTop: 2 },
  empty: { alignItems: "center", paddingVertical: KARELA.space.xxl, paddingHorizontal: KARELA.space.xl, gap: 6 },
  emptyTitle: { ...KARELA.text.headline, color: KARELA.color.textPrimary, textAlign: "center", marginTop: 4 },
  emptyBody: { ...KARELA.text.body, color: KARELA.color.textSecondary, textAlign: "center" },
});
