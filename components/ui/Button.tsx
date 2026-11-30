import { KARELA } from "@/styles/designSystem";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import React from "react";
import {
  ActivityIndicator,
  PressableProps,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from "react-native";

import { Glass } from "./Glass";
import { PressableScale } from "./PressableScale";

/**
 * Karela buttons. One family for the whole app (IMPLEMENTATION_PLAN.md 1):
 *
 *   primary    Karela gradient capsule, dark ink   the ONE main action on a screen
 *   secondary  aqua-tinted capsule, aqua ink       second choice ("Chat with Ani")
 *   civic      solid orange capsule                reporting
 *   danger     solid coral capsule                 stop, destructive
 *   link       lime text, no box                   "See all", "Edit"
 *
 * Capsules with smooth corners, a thin light line along the top edge for
 * the glassy highlight, press-down spring (PressableScale) and a light
 * haptic for the coloured ones. Every size reaches a 48 pt tap target.
 */

type Variant = "primary" | "civic" | "danger" | "secondary" | "link";
type Size = "lg" | "md" | "sm";
type IconName = keyof typeof Ionicons.glyphMap;

const INK: Record<Variant, string> = {
  primary: KARELA.color.onBright,
  civic: KARELA.color.onBright,
  danger: KARELA.color.onBright,
  secondary: "#7CF8DE",
  link: KARELA.color.brand,
};

const HEIGHT: Record<Size, number> = { lg: 56, md: 52, sm: 40 };

interface ButtonProps extends Omit<PressableProps, "children" | "style"> {
  label: string;
  variant?: Variant;
  size?: Size;
  icon?: IconName;
  loading?: boolean;
  /** Stretch to the container's width. */
  block?: boolean;
  style?: StyleProp<ViewStyle>;
  /** Replace the label with custom content (e.g. an animated label). */
  children?: React.ReactNode;
}

export const Button = ({
  label,
  variant = "primary",
  size = "md",
  icon,
  loading,
  block,
  disabled,
  style,
  children,
  ...rest
}: ButtonProps) => {
  const ink = INK[variant];
  const isLink = variant === "link";
  const isOff = disabled || loading;
  const h = HEIGHT[size];
  const slop = Math.max(0, (KARELA.tap - h) / 2);

  const content = (
    <View style={styles.inner}>
      {loading ? (
        <ActivityIndicator color={ink} />
      ) : (
        <>
          {icon && <Ionicons name={icon} size={size === "sm" ? 16 : 18} color={ink} />}
          {children ?? (
            <Text style={[styles.label, size === "sm" && styles.labelSm, size === "lg" && styles.labelLg, { color: ink }]}>
              {label}
            </Text>
          )}
        </>
      )}
    </View>
  );

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!isOff, busy: !!loading }}
      disabled={isOff}
      hitSlop={isLink ? 12 : slop}
      feedback={isLink || variant === "secondary" ? "none" : "tap"}
      style={[
        block ? styles.block : styles.hug,
        isLink ? styles.link : [styles.box, { height: h }, size === "sm" && styles.boxSm, BOX[variant]],
        isOff && styles.off,
        style,
      ]}
      {...rest}
    >
      {variant === "primary" && (
        <LinearGradient
          colors={KARELA.gradient}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
      )}
      {!isLink && <View pointerEvents="none" style={styles.highlight} />}
      {content}
    </PressableScale>
  );
};

/* ------------------------------------------------------------------ */

interface IconButtonProps extends Omit<PressableProps, "children" | "style"> {
  icon: IconName;
  /** Required: what the button does, for screen readers. */
  label: string;
  /** surface: round glass (readable over maps); brand: gradient circle; plain: icon only. */
  tone?: "surface" | "brand" | "plain";
  iconColor?: string;
  size?: number;
  style?: StyleProp<ViewStyle>;
}

export const IconButton = ({
  icon,
  label,
  tone = "surface",
  iconColor,
  size = 44,
  style,
  ...rest
}: IconButtonProps) => {
  const color = iconColor ?? (tone === "brand" ? KARELA.color.onBright : KARELA.color.textPrimary);
  const slop = Math.max(0, (KARELA.tap - size) / 2);
  const glyph = <Ionicons name={icon} size={Math.round(size * 0.46)} color={color} />;
  return (
    <PressableScale
      kind="icon"
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={slop}
      style={[styles.iconBtn, { width: size, height: size, borderRadius: size / 2 }, style]}
      {...rest}
    >
      {tone === "surface" ? (
        <Glass live interactive radius={size / 2} style={[styles.iconFill, { width: size, height: size }]}>
          {glyph}
        </Glass>
      ) : tone === "brand" ? (
        <LinearGradient
          colors={KARELA.gradient}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[styles.iconFill, { width: size, height: size, borderRadius: size / 2 }]}
        >
          {glyph}
        </LinearGradient>
      ) : (
        glyph
      )}
    </PressableScale>
  );
};

/* ------------------------------------------------------------------ */

interface ChipProps extends Omit<PressableProps, "children" | "style"> {
  label: string;
  selected?: boolean;
  icon?: IconName;
  style?: StyleProp<ViewStyle>;
}

/** Selectable tag: glass capsule, lime tint when selected. */
export const Chip = ({ label, selected, icon, style, ...rest }: ChipProps) => {
  const ink = selected ? KARELA.color.brand : KARELA.color.textSecondary;
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: !!selected }}
      hitSlop={6}
      feedback="select"
      style={[styles.chip, selected && styles.chipOn, style]}
      {...rest}
    >
      {icon && <Ionicons name={icon} size={14} color={selected ? ink : KARELA.color.textMuted} />}
      <Text style={[styles.chipText, { color: ink }]}>{label}</Text>
    </PressableScale>
  );
};

const BOX: Record<Exclude<Variant, "link">, ViewStyle> = {
  primary: {},
  secondary: {
    backgroundColor: "rgba(0,245,212,0.14)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(0,245,212,0.32)",
  },
  civic: { backgroundColor: KARELA.color.civic },
  danger: { backgroundColor: KARELA.color.danger },
};

const styles = StyleSheet.create({
  // Never truncate a label: buttons that size to their text never shrink below it.
  hug: { alignSelf: "flex-start", flexShrink: 0 },
  block: { alignSelf: "stretch" },
  off: { opacity: 0.45 },
  box: {
    borderRadius: KARELA.corner.pill,
    borderCurve: "continuous",
    overflow: "hidden",
    paddingHorizontal: 24,
    justifyContent: "center",
    alignItems: "center",
  },
  boxSm: { paddingHorizontal: 16 },
  highlight: {
    position: "absolute",
    top: 0,
    left: 18,
    right: 18,
    height: StyleSheet.hairlineWidth,
    backgroundColor: "rgba(255,255,255,0.45)",
  },
  link: { justifyContent: "center", minHeight: 32 },
  inner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: KARELA.space.sm,
  },
  label: { fontFamily: KARELA.font.bold, fontSize: 16 },
  labelSm: { fontSize: 14 },
  labelLg: { fontSize: 17 },

  iconBtn: { justifyContent: "center", alignItems: "center" },
  iconFill: { justifyContent: "center", alignItems: "center" },

  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: KARELA.corner.pill,
    borderCurve: "continuous",
    backgroundColor: KARELA.glass.fill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: KARELA.glass.edge,
  },
  chipOn: { backgroundColor: "rgba(124,242,5,0.16)", borderColor: "rgba(124,242,5,0.4)" },
  chipText: { fontFamily: KARELA.font.medium, fontSize: 14 },
});
