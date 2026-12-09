import { KARELA } from "@/styles/designSystem";
import { LinearGradient } from "expo-linear-gradient";
import React, { memo } from "react";
import { Image, StyleSheet, View } from "react-native";
import Svg, { Defs, RadialGradient, Rect, Stop } from "react-native-svg";

/**
 * The shared screen background: deep green-teal base, soft lime and aqua
 * glows, and a fine grain on top. It never moves, so it costs nothing per
 * frame. Put it once behind each screen (Screen does this for you).
 */
const GLOWS = [
  { id: "g1", cx: "12%", cy: "4%", rx: "60%", ry: "28%", color: KARELA.color.brand, opacity: 0.42 },
  { id: "g2", cx: "96%", cy: "20%", rx: "62%", ry: "30%", color: KARELA.color.aqua, opacity: 0.3 },
  { id: "g3", cx: "28%", cy: "62%", rx: "70%", ry: "28%", color: KARELA.color.brandDeep, opacity: 0.24 },
  { id: "g4", cx: "92%", cy: "94%", rx: "60%", ry: "26%", color: KARELA.color.aqua, opacity: 0.16 },
] as const;

function BackdropBase({ glow = true }: { glow?: boolean }) {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <LinearGradient
        colors={[KARELA.color.bgTop, KARELA.color.bg, KARELA.color.bgBottom]}
        locations={[0, 0.45, 1]}
        style={StyleSheet.absoluteFill}
      />
      {glow && (
        <Svg style={StyleSheet.absoluteFill} width="100%" height="100%">
          <Defs>
            {GLOWS.map((g) => (
              <RadialGradient key={g.id} id={g.id} cx={g.cx} cy={g.cy} rx={g.rx} ry={g.ry} fx={g.cx} fy={g.cy}>
                <Stop offset="0" stopColor={g.color} stopOpacity={g.opacity} />
                <Stop offset="1" stopColor={g.color} stopOpacity={0} />
              </RadialGradient>
            ))}
          </Defs>
          {GLOWS.map((g) => (
            <Rect key={g.id} x="0" y="0" width="100%" height="100%" fill={`url(#${g.id})`} />
          ))}
        </Svg>
      )}
      <Image
        source={require("@/assets/images/grain.png")}
        resizeMode="repeat"
        style={[StyleSheet.absoluteFill, styles.grain]}
        accessible={false}
        importantForAccessibility="no"
      />
    </View>
  );
}

export const Backdrop = memo(BackdropBase);

const styles = StyleSheet.create({
  grain: { opacity: 0.07, width: "100%", height: "100%" },
});
