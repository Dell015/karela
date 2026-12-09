import { Button } from "@/components/ui/Button";
import { Glass } from "@/components/ui/Glass";
import { getCategoryLabel } from "@/services/engines/CivicEngine";
import { KARELA } from "@/styles/designSystem";
import { Ionicons } from "@expo/vector-icons";
import { StyleSheet, Text, View } from "react-native";
import Animated, { FadeInDown, FadeOutDown } from "react-native-reanimated";

/**
 * One small card for Civic Quests (the paper): either an offer ("add this
 * verified hazard to your route?") or, when passing one, "Still there?".
 * Never a pop-up: the run carries on, and Skip is always there.
 */
export function CivicQuestCard({
  kind,
  category,
  meters,
  bottom,
  onYes,
  onSkip,
}: {
  kind: "offer" | "check";
  category: string;
  meters: number;
  bottom: number;
  onYes: () => void;
  onSkip: () => void;
}) {
  const label = getCategoryLabel(category);
  const away = meters < 1000 ? `${Math.round(meters)} m away` : `${(meters / 1000).toFixed(1)} km away`;
  return (
    <Animated.View
      entering={FadeInDown.duration(220)}
      exiting={FadeOutDown.duration(160)}
      style={[styles.wrap, { bottom }]}
      accessibilityLiveRegion="polite"
    >
      <Glass live style={styles.card}>
        <View style={styles.row}>
          <Ionicons
            name={kind === "check" ? "help-circle-outline" : "flag-outline"}
            size={20}
            color={KARELA.color.civic}
          />
          <View style={styles.text}>
            <Text style={styles.title}>{kind === "check" ? "Still there?" : "Civic Quest nearby"}</Text>
            <Text style={styles.sub} numberOfLines={1}>
              {kind === "check" ? `${label}, right here` : `${label}, ${away}. Neighbours verified it.`}
            </Text>
          </View>
        </View>
        <View style={styles.buttons}>
          <Button
            label={kind === "check" ? "Still there" : "Add to route"}
            variant="civic"
            size="sm"
            icon={kind === "check" ? "checkmark-done" : "add"}
            onPress={onYes}
            style={styles.button}
          />
          <Button label="Skip" variant="secondary" size="sm" onPress={onSkip} style={styles.button} />
        </View>
      </Glass>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", left: KARELA.space.lg, right: KARELA.space.lg, zIndex: 60 },
  card: { padding: KARELA.space.md, gap: KARELA.space.md },
  row: { flexDirection: "row", alignItems: "center", gap: KARELA.space.sm },
  text: { flex: 1 },
  title: { ...KARELA.text.headline, color: KARELA.color.textPrimary },
  sub: { ...KARELA.text.callout, color: KARELA.color.textSecondary },
  buttons: { flexDirection: "row", gap: KARELA.space.sm },
  button: { flex: 1 },
});
