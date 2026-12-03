import { Glass } from "@/components/ui/Glass";
import { KARELA } from "@/styles/designSystem";
import { haptic, spring } from "@/styles/motion";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import React, { useEffect } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

/**
 * The run's bottom controls.
 *
 * Running: one round glass Pause button.
 * Paused: a big gradient Resume pill, and under it a lane you finish the
 * run on: drag the runner along the track, past the lane markers (a tick
 * of haptic at each), across the finish line. The lane fills with the
 * Karela gradient behind you; let go early and the runner jogs back to
 * the start. Tapping the runner nudges it forward a little, to show it moves.
 *
 * Why a slide and not a hold: a slide can't happen by accident in a pocket
 * or with a sweaty thumb, and crossing a line is what finishing a run is.
 *
 * Only transforms and opacity animate; the track is static glass, so its
 * fade is safe (live glass never fades).
 */
const PAUSE = 76;
const ROW = 64;
const KNOB = 52;
const PAD = (ROW - KNOB) / 2;
const MARKERS = 5;
const DONE_AT = 0.9; // share of the lane you must cover

export const RunControls = ({
  paused,
  onPause,
  onResume,
  onFinish,
}: {
  paused: boolean;
  onPause: () => void;
  onResume: () => void;
  onFinish: () => void;
}) => {
  const p = useSharedValue(paused ? 1 : 0);
  const x = useSharedValue(0); // runner offset in the lane
  const laneW = useSharedValue(0); // how far the runner can travel
  const passed = useSharedValue(0); // markers crossed, for the haptic ticks
  const done = useSharedValue(0);
  const flag = useSharedValue(1);

  const tick = () => haptic.select();
  const finish = () => {
    haptic.success();
    setTimeout(onFinish, 260); // let the flag land first
  };

  const pan = usePanGesture({
    activeOffsetX: [-6, 6],
    onUpdate: (e) => {
      "worklet";
      if (done.value) return;
      const max = laneW.value;
      x.value = Math.min(Math.max(0, e.translationX), max);
      const n = max > 0 ? Math.floor((x.value / max) * (MARKERS + 1)) : 0;
      if (n !== passed.value) {
        if (n > passed.value) scheduleOnRN(tick);
        passed.value = n;
      }
    },
    onDeactivate: () => {
      "worklet";
      if (done.value) return;
      const max = laneW.value;
      if (max > 0 && x.value >= max * DONE_AT) {
        done.value = 1;
        x.value = withSpring(max, spring.snappy);
        flag.value = withSequence(withSpring(1.35, spring.bouncy), withSpring(1, spring.bouncy));
        scheduleOnRN(finish);
      } else {
        x.value = withSpring(0, spring.smooth);
        passed.value = 0;
      }
    },
  });

  // Tap the runner: it hops forward and back, so the lane explains itself.
  const nudge = () => {
    haptic.tap();
    x.value = withSequence(withTiming(28, { duration: 160 }), withSpring(0, spring.bouncy));
  };

  // Each pause starts with the runner back at the start line.
  useEffect(() => {
    p.value = withSpring(paused ? 1 : 0, spring.smooth);
    if (paused) {
      x.value = 0;
      passed.value = 0;
      done.value = 0;
      flag.value = 1;
    }
  }, [paused, p, x, passed, done, flag]);

  const pauseStyle = useAnimatedStyle(() => ({
    transform: [{ scale: interpolate(p.value, [0, 0.5], [1, 0.001], "clamp") }],
  }));
  const panel = useAnimatedStyle(() => ({
    opacity: interpolate(p.value, [0.3, 1], [0, 1], "clamp"),
    transform: [{ translateY: (1 - p.value) * 28 }],
  }));
  const knobStyle = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  // The gradient trail: a lane-wide bar slid in from the left, clipped by the track.
  const trail = useAnimatedStyle(() => ({
    transform: [{ translateX: -(laneW.value + KNOB + PAD) + x.value + KNOB + PAD }],
  }));
  const hint = useAnimatedStyle(() => ({
    opacity: laneW.value > 0 ? interpolate(x.value, [0, laneW.value * 0.35], [1, 0], "clamp") : 1,
  }));
  const flagStyle = useAnimatedStyle(() => ({ transform: [{ scale: flag.value }] }));

  return (
    <View style={s.stage} pointerEvents="box-none">
      {/* Paused */}
      <Animated.View style={[s.panel, panel]} pointerEvents={paused ? "box-none" : "none"}>
        <Pressable
          onPress={() => {
            haptic.commit();
            onResume();
          }}
          accessibilityRole="button"
          accessibilityLabel="Resume run"
          style={({ pressed }) => [pressed && { transform: [{ scale: 0.97 }] }]}
        >
          <LinearGradient colors={KARELA.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={s.resume}>
            <View pointerEvents="none" style={s.sheen} />
            <Ionicons name="play" size={22} color={KARELA.color.onBright} />
            <Text style={s.resumeText}>Resume</Text>
          </LinearGradient>
        </Pressable>

        <Glass
          radius={ROW / 2}
          style={s.track}
          // Screen readers get a plain action instead of the drag.
        >
          <View
            style={StyleSheet.absoluteFill}
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel="Slide to finish run"
            accessibilityActions={[{ name: "activate", label: "Finish run" }]}
            onAccessibilityAction={(e) => e.nativeEvent.actionName === "activate" && onFinish()}
            onLayout={(e) => {
              laneW.value = Math.max(0, e.nativeEvent.layout.width - KNOB - PAD * 2);
            }}
          >
            <Animated.View style={[s.trail, trail]} pointerEvents="none">
              <LinearGradient colors={KARELA.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
            </Animated.View>

            <View style={s.markers} pointerEvents="none">
              {Array.from({ length: MARKERS }, (_, i) => (
                <Marker key={i} i={i} x={x} laneW={laneW} />
              ))}
            </View>

            <Animated.Text style={[s.hint, hint]} pointerEvents="none">
              Slide to finish
            </Animated.Text>

            <Animated.View style={[s.flag, flagStyle]} pointerEvents="none">
              <Ionicons name="flag" size={20} color={KARELA.color.textPrimary} />
            </Animated.View>

            <GestureDetector gesture={pan}>
              <Animated.View style={[s.knob, knobStyle]}>
                <Pressable onPress={nudge} hitSlop={8} style={s.knobInner} accessible={false}>
                  <Ionicons name="walk" size={26} color={KARELA.color.onBright} />
                </Pressable>
              </Animated.View>
            </GestureDetector>
          </View>
        </Glass>
      </Animated.View>

      {/* Running */}
      <Animated.View style={[s.pauseSlot, pauseStyle]} pointerEvents={paused ? "none" : "auto"}>
        <Pressable
          onPress={() => {
            haptic.tap();
            onPause();
          }}
          accessibilityRole="button"
          accessibilityLabel="Pause run"
          style={({ pressed }) => [pressed && { transform: [{ scale: 0.94 }] }]}
        >
          <Glass live interactive radius={PAUSE / 2} style={s.pause}>
            <Ionicons name="pause" size={32} color={KARELA.color.textPrimary} />
          </Glass>
        </Pressable>
      </Animated.View>
    </View>
  );
};

/** A lane marker: a faint dash that lights up once the runner passes it. */
const Marker = ({ i, x, laneW }: { i: number; x: SharedValue<number>; laneW: SharedValue<number> }) => {
  const style = useAnimatedStyle(() => {
    const at = (laneW.value * (i + 1)) / (MARKERS + 1);
    const lit = laneW.value > 0 && x.value >= at ? 1 : 0;
    return { opacity: 0.25 + lit * 0.75, transform: [{ scaleY: withSpring(1 + lit * 0.6, spring.snappy) }] };
  });
  return <Animated.View style={[s.marker, style]} />;
};

const GAP = 12;

const s = StyleSheet.create({
  stage: {
    width: "100%",
    height: ROW * 2 + GAP,
    paddingHorizontal: KARELA.space.xl,
    justifyContent: "flex-end",
    alignItems: "center",
  },
  panel: { position: "absolute", top: 0, bottom: 0, left: KARELA.space.xl, right: KARELA.space.xl, gap: GAP },
  resume: {
    height: ROW,
    borderRadius: ROW / 2,
    borderCurve: "continuous",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    overflow: "hidden",
  },
  sheen: {
    position: "absolute",
    top: 0,
    left: 24,
    right: 24,
    height: StyleSheet.hairlineWidth,
    backgroundColor: "rgba(255,255,255,0.55)",
  },
  resumeText: { ...KARELA.text.headline, fontSize: 18, color: KARELA.color.onBright },
  track: { height: ROW, overflow: "hidden" },
  trail: { position: "absolute", top: 0, bottom: 0, left: 0, right: 0, opacity: 0.35 },
  markers: {
    position: "absolute",
    left: PAD + KNOB / 2,
    right: PAD + KNOB / 2,
    top: 0,
    bottom: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-evenly",
  },
  marker: { width: 3, height: 10, borderRadius: 1.5, backgroundColor: KARELA.color.brand },
  hint: {
    ...KARELA.text.callout,
    position: "absolute",
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    textAlign: "center",
    textAlignVertical: "center",
    lineHeight: ROW,
    color: KARELA.color.textSecondary,
  },
  flag: {
    position: "absolute",
    right: PAD,
    top: PAD,
    width: KNOB,
    height: KNOB,
    borderRadius: KNOB / 2,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: KARELA.color.line,
  },
  knob: { position: "absolute", left: PAD, top: PAD, width: KNOB, height: KNOB },
  knobInner: {
    flex: 1,
    borderRadius: KNOB / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: KARELA.color.brand,
  },
  pauseSlot: { alignItems: "center" },
  pause: { width: PAUSE, height: PAUSE, alignItems: "center", justifyContent: "center" },
});
