import { haptic, spring } from "@/styles/motion";
import { KARELA } from "@/styles/designSystem";
import React, { useState } from "react";
import { LayoutChangeEvent, Pressable, StyleSheet, Text, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";

/**
 * iOS-style segmented control: a glass capsule with a lighter pill that
 * slides to the selected option (spring.snappy). Replaces the underline tabs
 * on Quests (Daily / Weekly / Monthly) and Squad (Squad / Guild / Territory).
 */
type Option<K extends string> = { key: K; label: string };

export function Segmented<K extends string>({
  options,
  value,
  onChange,
}: {
  options: Option<K>[];
  value: K;
  onChange: (k: K) => void;
}) {
  const [w, setW] = useState(0);
  const segW = w > 0 ? (w - PAD * 2) / options.length : 0;
  const index = Math.max(0, options.findIndex((o) => o.key === value));
  const x = useSharedValue(0);

  // Move the pill whenever the width is known or the selection changes.
  React.useEffect(() => {
    x.value = withSpring(index * segW, spring.snappy);
  }, [index, segW, x]);

  const pill = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));

  return (
    <View
      style={s.track}
      onLayout={(e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width)}
      accessibilityRole="tablist"
    >
      {segW > 0 && <Animated.View pointerEvents="none" style={[s.pill, { width: segW }, pill]} />}
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressable
            key={o.key}
            style={s.seg}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => {
              if (on) return;
              haptic.select();
              onChange(o.key);
            }}
          >
            <Text style={[s.label, on && s.labelOn]} numberOfLines={1}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const PAD = 3;
const H = 36;

const s = StyleSheet.create({
  track: {
    flexDirection: "row",
    height: H,
    padding: PAD,
    borderRadius: H / 2,
    borderCurve: "continuous",
    backgroundColor: KARELA.glass.fill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: KARELA.glass.edge,
  },
  pill: {
    position: "absolute",
    top: PAD,
    left: PAD,
    bottom: PAD,
    borderRadius: (H - PAD * 2) / 2,
    borderCurve: "continuous",
    backgroundColor: "rgba(255,255,255,0.16)",
  },
  seg: { flex: 1, alignItems: "center", justifyContent: "center" },
  label: { ...KARELA.text.callout, fontSize: 14, color: KARELA.color.textSecondary },
  labelOn: { color: KARELA.color.textPrimary, fontFamily: KARELA.font.bold },
});
