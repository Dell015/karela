import { KARELA } from "@/styles/designSystem";
import { BlurView } from "expo-blur";
import { GlassView, isLiquidGlassAvailable } from "expo-glass-effect";
import React, { useEffect, useState } from "react";
import { AccessibilityInfo, Platform, StyleProp, StyleSheet, View, ViewStyle } from "react-native";

/**
 * One glass surface for the whole app.
 *
 * live   = real blur. Use only for things that float: the dock, sheets,
 *          the top card of a screen, round icon buttons. iOS 26 gets Apple's
 *          Liquid Glass; older iOS gets a blur; Android gets the tinted fill.
 * static = see-through tinted fill with the same edge and highlight, no blur.
 *          Use for cards inside scrolling lists so scrolling stays at 60 fps.
 *
 * If the person turns on Reduce Transparency, both become a solid surface.
 * Never animate opacity on a glass view or its parents (it breaks the
 * effect); animate transform instead.
 */
type Props = {
  live?: boolean;
  radius?: number;
  interactive?: boolean;
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
};

const LIQUID = Platform.OS === "ios" && isLiquidGlassAvailable();

function useReduceTransparency() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceTransparencyEnabled().then(setOn).catch(() => {});
    const sub = AccessibilityInfo.addEventListener("reduceTransparencyChanged", setOn);
    return () => sub.remove();
  }, []);
  return on;
}

export function Glass({ live = false, radius = KARELA.corner.card, interactive, style, children }: Props) {
  const solid = useReduceTransparency();
  const shape: ViewStyle = { borderRadius: radius, borderCurve: "continuous", overflow: "hidden" };

  if (solid) {
    return <View style={[shape, styles.solid, style]}>{children}</View>;
  }

  if (live && LIQUID) {
    return (
      <GlassView
        glassEffectStyle="regular"
        tintColor={KARELA.glass.tint}
        isInteractive={interactive}
        style={[shape, style]}
      >
        {children}
      </GlassView>
    );
  }

  if (live && Platform.OS === "ios") {
    return (
      <View style={[shape, styles.edge, style]}>
        <BlurView intensity={40} tint="dark" style={StyleSheet.absoluteFill} />
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.fill]} />
        <View pointerEvents="none" style={styles.highlight} />
        {children}
      </View>
    );
  }

  return (
    <View style={[shape, styles.fill, styles.edge, style]}>
      <View pointerEvents="none" style={styles.highlight} />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { backgroundColor: KARELA.glass.fill },
  edge: { borderWidth: StyleSheet.hairlineWidth, borderColor: KARELA.glass.edge },
  highlight: {
    position: "absolute", top: 0, left: 16, right: 16, height: StyleSheet.hairlineWidth,
    backgroundColor: KARELA.glass.highlight,
  },
  solid: { backgroundColor: KARELA.color.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: KARELA.glass.edge },
});
