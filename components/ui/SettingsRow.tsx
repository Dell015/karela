import { KARELA } from "@/styles/designSystem";
import { Ionicons } from "@expo/vector-icons";
import React from "react";
import { Pressable, StyleSheet, Switch, Text, View } from "react-native";
import { Glass } from "./Glass";

type IconName = React.ComponentProps<typeof Ionicons>["name"];

interface SettingsRowProps {
  icon: IconName;
  label: string;
  sublabel?: string;
  /** coral label and icon, for destructive actions */
  danger?: boolean;
  /** short value on the right, e.g. "Allowed" */
  value?: string;
  valueTone?: "ok" | "warn" | "muted";
  /** Renders a switch instead of a chevron. */
  toggle?: { value: boolean; onChange: (next: boolean) => void; disabled?: boolean };
  onPress?: () => void;
  /** last row in a group: no divider */
  last?: boolean;
  /** icon tile colour (default lime) */
  tint?: string;
}

/** One row of a settings group: icon, label, hint, and a switch, value or chevron. */
export const SettingsRow = ({
  icon,
  label,
  sublabel,
  danger,
  value,
  valueTone = "muted",
  toggle,
  onPress,
  last,
  tint = KARELA.color.brand,
}: SettingsRowProps) => {
  const ink = danger ? KARELA.color.danger : KARELA.color.textPrimary;
  const valueColor =
    valueTone === "ok"
      ? KARELA.color.brand
      : valueTone === "warn"
        ? KARELA.color.civic
        : KARELA.color.textMuted;

  const body = (
    <>
      <View style={[s.iconBox, { backgroundColor: (danger ? KARELA.color.danger : tint) + "29" }]}>
        <Ionicons name={icon} size={17} color={danger ? KARELA.color.danger : tint} />
      </View>
      <View style={s.text}>
        <Text style={[s.label, { color: ink }]}>{label}</Text>
        {sublabel ? <Text style={s.sublabel}>{sublabel}</Text> : null}
      </View>
      {value ? <Text style={[s.value, { color: valueColor }]}>{value}</Text> : null}
      {toggle ? (
        <Switch
          value={toggle.value}
          onValueChange={toggle.onChange}
          disabled={toggle.disabled}
          trackColor={{ false: KARELA.color.surfaceSoft, true: KARELA.color.brand }}
          thumbColor="#FFFFFF"
          ios_backgroundColor={KARELA.color.surfaceSoft}
          accessibilityLabel={label}
        />
      ) : onPress ? (
        <Ionicons name="chevron-forward" size={18} color={KARELA.color.textFaint} />
      ) : null}
    </>
  );

  // A toggle row is pressable as a whole too: the switch alone is a small target.
  const press = toggle && !toggle.disabled ? () => toggle.onChange(!toggle.value) : onPress;

  if (!press) {
    return (
      <View>
        <View style={s.row}>{body}</View>
        {!last && <View style={s.sep} />}
      </View>
    );
  }
  return (
    <Pressable
      onPress={press}
      accessibilityRole={toggle ? "switch" : "button"}
      accessibilityLabel={label}
      accessibilityHint={sublabel}
      accessibilityState={toggle ? { checked: toggle.value } : undefined}
      style={({ pressed }) => [pressed && s.pressed]}
    >
      <View style={s.row}>{body}</View>
      {!last && <View style={s.sep} />}
    </Pressable>
  );
};

/** A titled group of rows. */
export const SettingsGroup = ({
  title,
  footnote,
  children,
}: {
  title: string;
  footnote?: string;
  children: React.ReactNode;
}) => (
  <View style={s.group}>
    <Text style={s.groupTitle} accessibilityRole="header">
      {title}
    </Text>
    <Glass>{children}</Glass>
    {footnote ? <Text style={s.footnote}>{footnote}</Text> : null}
  </View>
);

const s = StyleSheet.create({
  group: { marginBottom: KARELA.space.xxl },
  groupTitle: {
    color: KARELA.color.textMuted,
    fontSize: KARELA.size.label,
    fontFamily: KARELA.font.bold,
    marginBottom: KARELA.space.sm,
    marginLeft: KARELA.space.lg,
  },
  footnote: {
    color: KARELA.color.textMuted,
    fontSize: KARELA.size.caption,
    fontFamily: KARELA.font.regular,
    lineHeight: 16,
    marginTop: KARELA.space.sm,
    marginHorizontal: KARELA.space.lg,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 54,
    paddingVertical: 10,
    paddingHorizontal: 16,
    gap: 14,
  },
  // Hairline between rows starts after the icon tile, like iOS Settings.
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: KARELA.glass.edge, marginLeft: 16 + 30 + 14 },
  pressed: { backgroundColor: "rgba(255,255,255,0.06)" },
  iconBox: {
    width: 30,
    height: 30,
    borderRadius: 8,
    borderCurve: "continuous",
    justifyContent: "center",
    alignItems: "center",
  },
  text: { flex: 1 },
  label: { fontSize: 17, fontFamily: KARELA.font.regular },
  sublabel: {
    color: KARELA.color.textMuted,
    fontSize: KARELA.size.label,
    fontFamily: KARELA.font.regular,
    lineHeight: 17,
    marginTop: 2,
  },
  value: { fontSize: KARELA.size.label, fontFamily: KARELA.font.medium },
});
