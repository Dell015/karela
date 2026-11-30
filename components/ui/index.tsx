import { KARELA } from "@/styles/designSystem";
import React from "react";
import { StyleSheet, Text, TextStyle, View, ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { IconButton } from "./Button";
import { Glass } from "./Glass";

export { Screen } from "./Screen";
export { Backdrop } from "./Backdrop";
export { Glass } from "./Glass";
export { Segmented } from "./Segmented";
export { ListGroup, ListRow } from "./ListGroup";
export { RewardPop } from "./RewardPop";
export { PressableScale } from "./PressableScale";
/* Buttons: one family for the whole app. See ./Button.tsx. */
export { Button, Chip, IconButton } from "./Button";
export {
  AnimatedNumber,
  EmptyState,
  ProgressBar,
  ProgressRing,
  Skeleton,
  Stat,
  Tag,
} from "./kit";

/* ============================================================
   CARD: the standard raised surface
   ============================================================
   Static glass (see-through fill, hairline edge, top highlight). `hero`
   is the one big card on a screen and gets live glass (real blur). */
interface CardProps {
  children: React.ReactNode;
  style?: ViewStyle | ViewStyle[];
  hero?: boolean;
  /** @deprecated the side bar is gone; kept so old code compiles. */
  accent?: boolean;
}

export const Card = ({ children, style, hero }: CardProps) => (
  <Glass live={hero} radius={hero ? KARELA.corner.hero : KARELA.corner.card} style={[hero ? ui.hero : ui.card, style]}>
    {children}
  </Glass>
);

/* ============================================================
   SCREEN HEADER: for screens pushed on top (Back on the left)
   ============================================================
   iOS-style: small centred title, back chevron, optional right action.
   Tab screens use LargeTitle instead. Sits below the status bar. */
interface ScreenHeaderProps {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  right?: React.ReactNode;
}

export const ScreenHeader = ({ title, subtitle, onBack, right }: ScreenHeaderProps) => {
  const insets = useSafeAreaInsets();
  return (
    <View style={[ui.header, { paddingTop: insets.top + KARELA.space.sm }]}>
      <View style={ui.headerSide}>
        {onBack ? <IconButton icon="chevron-back" label="Back" size={40} onPress={onBack} /> : null}
      </View>
      <View style={ui.headerCenter}>
        <Text style={ui.headerTitle} numberOfLines={1} accessibilityRole="header">
          {title}
        </Text>
        {subtitle ? (
          <Text style={ui.headerSubtitle} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      <View style={[ui.headerSide, ui.headerRight]}>{right}</View>
    </View>
  );
};

/* ============================================================
   LARGE TITLE: the top of a tab (Home, Quests, Squad, You)
   ============================================================ */
export const LargeTitle = ({
  title,
  right,
  style,
}: {
  title: string;
  right?: React.ReactNode;
  style?: ViewStyle;
}) => {
  const insets = useSafeAreaInsets();
  return (
    <View style={[ui.large, { paddingTop: insets.top + KARELA.space.md }, style]}>
      <Text style={ui.largeText} accessibilityRole="header" numberOfLines={1}>
        {title}
      </Text>
      {right ? <View style={ui.largeRight}>{right}</View> : null}
    </View>
  );
};

/* ============================================================
   SECTION TITLE / SECTION HEADER
   ============================================================ */
export const SectionTitle = ({ children, style }: { children: React.ReactNode; style?: TextStyle }) => (
  <Text style={[ui.sectionTitle, style]} accessibilityRole="header">
    {children}
  </Text>
);

/** Section title with an optional action on the right ("See all"). */
export const SectionHeader = ({
  title,
  action,
  style,
}: {
  title: string;
  action?: React.ReactNode;
  style?: ViewStyle;
}) => (
  <View style={[ui.sectionRow, style]}>
    <Text style={ui.sectionTitleInline} accessibilityRole="header">
      {title}
    </Text>
    {action}
  </View>
);

const ui = StyleSheet.create({
  card: { padding: 18 },
  hero: { padding: KARELA.space.xl },

  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: KARELA.space.sm,
    paddingBottom: KARELA.space.sm,
    minHeight: 52,
  },
  headerSide: { width: 56, alignItems: "flex-start", justifyContent: "center" },
  headerRight: { alignItems: "flex-end", paddingRight: KARELA.space.sm },
  headerCenter: { flex: 1, alignItems: "center" },
  headerTitle: { ...KARELA.text.headline, color: KARELA.color.textPrimary },
  headerSubtitle: { ...KARELA.text.caption, color: KARELA.color.textMuted, marginTop: 1 },

  large: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: KARELA.space.xl,
    paddingBottom: KARELA.space.md,
  },
  largeText: { ...KARELA.text.largeTitle, color: KARELA.color.textPrimary, flex: 1 },
  largeRight: { flexDirection: "row", alignItems: "center", gap: KARELA.space.sm },

  sectionTitle: {
    ...KARELA.text.headline,
    color: KARELA.color.textPrimary,
    marginBottom: KARELA.space.md,
  },
  sectionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: KARELA.space.md,
  },
  sectionTitleInline: { ...KARELA.text.headline, color: KARELA.color.textPrimary },
});
