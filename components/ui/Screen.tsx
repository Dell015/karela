import { GlowVariant, KARELA } from "@/styles/designSystem";
import React from "react";
import { StyleSheet, View, ViewStyle } from "react-native";
import { Backdrop } from "./Backdrop";

interface ScreenProps {
  children: React.ReactNode;
  /** @deprecated kept so old screens compile; every screen shares one backdrop now. */
  variant?: GlowVariant;
  /** Turn the glow off (the Run map fills the screen) and keep the base and grain. */
  glow?: boolean;
  /** @deprecated no effect. */
  randomize?: boolean;
  style?: ViewStyle;
}

/**
 * Every screen sits on the same backdrop: the deep green-teal fade, soft
 * lime and aqua glows, and grain (components/ui/Backdrop.tsx). Nothing here
 * animates: tabs switch instantly and pushed screens slide natively.
 *
 * Children should have a transparent background so the backdrop shows.
 */
export const Screen = ({ children, glow = true, style }: ScreenProps) => (
  <View style={[styles.base, style]}>
    <Backdrop glow={glow} />
    <View style={styles.content}>{children}</View>
  </View>
);

const styles = StyleSheet.create({
  content: { flex: 1 },
  base: { flex: 1, backgroundColor: KARELA.color.bg },
});
