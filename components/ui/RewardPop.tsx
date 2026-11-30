import { haptic, spring } from "@/styles/motion";
import { KARELA } from "@/styles/designSystem";
import React, { useEffect } from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { Glass } from "./Glass";

/**
 * The one celebration in the app. Shown for: quest claimed, run finished,
 * report verified, level up, badge earned. Never for anything else.
 *
 * Pops in with spring.bouncy plus a success haptic, holds 1.4 s, then
 * scales down and fades. With Reduce Motion it only fades.
 *
 * Mount it with a key per reward so it plays again:
 *   {reward && <RewardPop key={reward.id} xp={reward.xp} gems={reward.gems} onDone={() => setReward(null)} />}
 */
export function RewardPop({
  xp,
  gems,
  title = "Nice work",
  onDone,
}: {
  xp?: number;
  gems?: number;
  title?: string;
  onDone?: () => void;
}) {
  const reduce = useReducedMotion();
  const scale = useSharedValue(reduce ? 1 : 0.6);
  const opacity = useSharedValue(0);

  useEffect(() => {
    haptic.success();
    const finish = () => onDone?.();
    opacity.value = withSequence(
      withTiming(1, { duration: 120 }),
      withDelay(1400, withTiming(0, { duration: 200 }, (ok) => ok && runOnJS(finish)())),
    );
    if (!reduce) {
      scale.value = withSequence(withSpring(1, spring.bouncy), withDelay(1300, withSpring(0.92, spring.snappy)));
    }
  }, [opacity, scale, reduce, onDone]);

  const style = useAnimatedStyle(() => ({ opacity: opacity.value, transform: [{ scale: scale.value }] }));
  const parts = [xp ? `+${xp} XP` : null, gems ? `+${gems} Gems` : null].filter(Boolean).join("   ");

  return (
    <View pointerEvents="none" style={s.layer} accessibilityLiveRegion="polite" accessibilityLabel={`${title}. ${parts}`}>
      {/* Static glass on purpose: it fades, and fading a live glass view breaks the effect. */}
      <Animated.View style={style}>
        <Glass radius={KARELA.corner.hero} style={s.card}>
          <Text style={s.title}>{title}</Text>
          {parts ? <Text style={s.reward}>{parts}</Text> : null}
        </Glass>
      </Animated.View>
    </View>
  );
}

const s = StyleSheet.create({
  layer: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center", zIndex: 100 },
  card: { paddingHorizontal: 28, paddingVertical: 22, alignItems: "center", gap: 6, minWidth: 220 },
  title: { ...KARELA.text.headline, color: KARELA.color.textPrimary },
  reward: { ...KARELA.text.statSm, color: KARELA.color.gold },
});
