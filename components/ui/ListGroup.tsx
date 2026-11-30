import { KARELA } from "@/styles/designSystem";
import { Ionicons } from "@expo/vector-icons";
import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Glass } from "./Glass";
import { PressableScale } from "./PressableScale";

/**
 * Inset grouped list, like iOS Settings: rows share one rounded glass card,
 * each row has a small tinted icon tile, and the hairline between rows
 * starts after the icon, not at the card's edge.
 *
 * <ListGroup>
 *   <ListRow icon="stats-chart" tint={KARELA.color.brand} label="Progress" onPress={...} />
 *   <ListRow icon="calendar-outline" tint={KARELA.color.sky} label="Calendar" onPress={...} />
 * </ListGroup>
 */
type IconName = keyof typeof Ionicons.glyphMap;

export function ListGroup({ children, title }: { children: React.ReactNode; title?: string }) {
  const rows = React.Children.toArray(children).filter(Boolean);
  return (
    <View style={s.wrap}>
      {title ? <Text style={s.title}>{title}</Text> : null}
      <Glass>
        {rows.map((row, i) => (
          <View key={i}>
            {i > 0 && <View style={s.sep} />}
            {row}
          </View>
        ))}
      </Glass>
    </View>
  );
}

export function ListRow({
  icon,
  tint = KARELA.color.textPrimary,
  label,
  value,
  destructive,
  onPress,
  right,
}: {
  icon?: IconName;
  tint?: string;
  label: string;
  value?: string;
  destructive?: boolean;
  onPress?: () => void;
  right?: React.ReactNode;
}) {
  const body = (
    <View style={s.row}>
      {icon ? (
        <View style={[s.tile, { backgroundColor: tint + "29" }]}>
          <Ionicons name={icon} size={17} color={tint} />
        </View>
      ) : null}
      <Text style={[s.label, destructive && { color: KARELA.color.danger }]} numberOfLines={1}>
        {label}
      </Text>
      {value ? <Text style={s.value} numberOfLines={1}>{value}</Text> : null}
      {right}
      {onPress && !right ? <Ionicons name="chevron-forward" size={17} color={KARELA.color.textFaint} /> : null}
    </View>
  );
  if (!onPress) return body;
  return (
    <PressableScale kind="card" onPress={onPress} accessibilityRole="button" accessibilityLabel={value ? `${label}, ${value}` : label}>
      {body}
    </PressableScale>
  );
}

const ICON = 30;
const PADX = 16;

const s = StyleSheet.create({
  wrap: { gap: 8 },
  title: { ...KARELA.text.callout, color: KARELA.color.textMuted, marginLeft: PADX },
  row: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 54, paddingHorizontal: PADX },
  tile: { width: ICON, height: ICON, borderRadius: 8, borderCurve: "continuous", alignItems: "center", justifyContent: "center" },
  label: { ...KARELA.text.body, fontSize: 17, color: KARELA.color.textPrimary, flex: 1 },
  value: { ...KARELA.text.body, color: KARELA.color.textMuted },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: KARELA.glass.edge, marginLeft: PADX + ICON + 14 },
});
