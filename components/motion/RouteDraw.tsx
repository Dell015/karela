import { KARELA } from "@/styles/designSystem";
import React, { useEffect, useMemo } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  Easing,
  useAnimatedProps,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import Svg, { Circle, Defs, LinearGradient, Path, Stop } from "react-native-svg";

const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

type Point = { latitude: number; longitude: number };

/**
 * The run's route drawing itself, start to finish (MOTION_PLAN.md S1).
 * Fast start, slow finish, 1.1 s; a dot pops at the finish when it lands.
 * Only the shape: no map tiles, no street names, so a shared screenshot
 * doesn't show where someone lives. With Reduce Motion it appears whole.
 */
export const RouteDraw = ({ path, height = 180 }: { path: Point[]; height?: number }) => {
  const reduce = useReducedMotion();
  const width = 320; // viewBox width; the SVG scales to the card

  const { d, length, end, start } = useMemo(() => build(path, width, height), [path, height]);

  const p = useSharedValue(reduce ? 1 : 0);
  const dot = useSharedValue(reduce ? 1 : 0);
  useEffect(() => {
    if (reduce) return;
    p.value = withDelay(150, withTiming(1, { duration: 1100, easing: Easing.out(Easing.cubic) }));
    dot.value = withDelay(1200, withSpring(1, { duration: 480, dampingRatio: 0.6 }));
  }, [p, dot, reduce]);

  const line = useAnimatedProps(() => ({ strokeDashoffset: length * (1 - p.value) }));
  const finish = useAnimatedProps(() => ({ r: 6 * dot.value }));

  if (!d) return null;

  return (
    <View style={[s.wrap, { height }]} accessibilityRole="image" accessibilityLabel="The shape of your route">
      <Svg width="100%" height="100%" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMidYMid meet">
        <Defs>
          <LinearGradient id="route" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={KARELA.gradient[0]} />
            <Stop offset="1" stopColor={KARELA.gradient[1]} />
          </LinearGradient>
        </Defs>
        {/* faint full route underneath, so the shape reads before it's drawn */}
        <Path d={d} stroke={KARELA.color.lineSoft} strokeWidth={5} fill="none" strokeLinecap="round" strokeLinejoin="round" />
        <AnimatedPath
          d={d}
          stroke="url(#route)"
          strokeWidth={5}
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeDasharray={`${length} ${length}`}
          animatedProps={line}
        />
        <Circle cx={start.x} cy={start.y} r={4} fill={KARELA.color.textPrimary} />
        <AnimatedCircle cx={end.x} cy={end.y} fill={KARELA.color.brand} stroke={KARELA.color.bg} strokeWidth={2} animatedProps={finish} />
      </Svg>
    </View>
  );
};

/** Projects lat/lng to the box (equirectangular is fine at run scale) and measures the length. */
function build(path: Point[], w: number, h: number) {
  const pts = path.filter((q) => Number.isFinite(q?.latitude) && Number.isFinite(q?.longitude));
  if (pts.length < 2) return { d: "", length: 0, start: { x: 0, y: 0 }, end: { x: 0, y: 0 } };
  const lat0 = (pts[0].latitude * Math.PI) / 180;
  const xs = pts.map((q) => q.longitude * Math.cos(lat0));
  const ys = pts.map((q) => -q.latitude);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const pad = 14;
  const span = Math.max(maxX - minX, maxY - minY) || 1e-6;
  const scale = Math.min((w - pad * 2) / (maxX - minX || span), (h - pad * 2) / (maxY - minY || span));
  const ox = (w - (maxX - minX) * scale) / 2;
  const oy = (h - (maxY - minY) * scale) / 2;
  const P = xs.map((x, i) => ({ x: ox + (x - minX) * scale, y: oy + (ys[i] - minY) * scale }));
  let d = `M${P[0].x.toFixed(1)} ${P[0].y.toFixed(1)}`;
  let length = 0;
  for (let i = 1; i < P.length; i++) {
    d += ` L${P[i].x.toFixed(1)} ${P[i].y.toFixed(1)}`;
    length += Math.hypot(P[i].x - P[i - 1].x, P[i].y - P[i - 1].y);
  }
  return { d, length: Math.max(1, length), start: P[0], end: P[P.length - 1] };
}

const s = StyleSheet.create({
  wrap: { width: "100%" },
});
