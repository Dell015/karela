import { KarelaIcon } from "@/components/icons/KarelaIcon";
import { Card, PressableScale, ProgressBar, ProgressRing } from "@/components/ui";
import { getStreakTier } from "@/services/streakMultiplier";
import { KARELA } from "@/styles/designSystem";
import { Ionicons } from "@expo/vector-icons";
import React from "react";
import { StyleSheet, Text, View } from "react-native";

interface PlayerCardProps {
  level: number;
  /** XP inside the current level (0 to 999). */
  xp: number;
  /** Effective streak (services/streakService.getEffectiveStreak). */
  streak: number;
  /** Has a streak but hasn't run (or been protected) today. */
  streakAtRisk?: boolean;
  gems: number;
  /** Streak Freezes held (Shop). */
  freezes: number;
  /** Opens Progress. */
  onPress?: () => void;
  /** Opens the Shop. */
  onGemsPress?: () => void;
}

const XP_PER_LEVEL = 1000; // COMPUTATIONS.md

/**
 * The player card on Home (live glass, the one hero card): level ring with
 * the Karela gradient, XP to the next level, streak and its multiplier,
 * Gems and Streak Freezes. Tapping the card opens Progress; tapping the
 * Gems opens the Shop.
 *
 * Never tells the user to run: in a storm the app must not (Bayanihan rule).
 * TodayCard, which knows the weather, gives that advice.
 */
export const PlayerCard = ({
  level,
  xp,
  streak,
  streakAtRisk,
  gems,
  freezes,
  onPress,
  onGemsPress,
}: PlayerCardProps) => {
  // XP can briefly read 1000+ before the level-up lands; never show more than a full bar.
  const levelXP = Math.min(Math.max(0, xp), XP_PER_LEVEL);
  const toNext = XP_PER_LEVEL - levelXP;
  const tier = getStreakTier(streak);
  const lit = streak > 0;
  const flame = !lit ? KARELA.color.textFaint : streakAtRisk ? KARELA.color.civic : KARELA.color.gold;

  const a11y = [
    `Level ${level}, ${toNext.toLocaleString()} XP to level ${level + 1}`,
    lit ? `${streak}-day streak, ${tier.multiplier}x XP${streakAtRisk ? ", at risk today" : ""}` : "No streak yet",
    `${freezes} Streak ${freezes === 1 ? "Freeze" : "Freezes"}`,
  ].join(". ");

  return (
    <Card hero style={styles.card}>
      <PressableScale
        kind="card"
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={a11y}
        accessibilityHint="Opens your progress"
      >
        <View style={styles.top}>
          <ProgressRing value={levelXP / XP_PER_LEVEL} size={68} stroke={6}>
            <Text style={styles.ringNumber}>{level}</Text>
          </ProgressRing>
          <View style={styles.topText}>
            <Text style={styles.level}>Level {level}</Text>
            <Text style={styles.toNext}>
              {toNext.toLocaleString()} XP to level {level + 1}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={KARELA.color.textFaint} />
        </View>

        <ProgressBar value={levelXP / XP_PER_LEVEL} height={8} style={styles.bar} />

        <View style={styles.statsRow}>
          <View style={styles.stat}>
            <KarelaIcon name="streak" size={18} color={flame} fillOpacity={lit ? 0.35 : 0} />
            <Text style={styles.statValue}>{lit ? `${streak}-day streak` : "No streak yet"}</Text>
            {lit ? (
              <Text style={[styles.statNote, streakAtRisk && { color: KARELA.color.civic }]}>
                {streakAtRisk ? "at risk today" : `${tier.multiplier}x XP`}
              </Text>
            ) : null}
          </View>
          <View style={styles.stat}>
            <KarelaIcon name="freeze" size={16} color={KARELA.color.aqua} />
            <Text style={styles.statValue}>{freezes}</Text>
          </View>
        </View>
      </PressableScale>

      <PressableScale
        kind="icon"
        feedback="tap"
        onPress={onGemsPress}
        accessibilityRole="button"
        accessibilityLabel={`${gems.toLocaleString()} Gems. Open the Shop.`}
        style={styles.gems}
      >
        <KarelaIcon name="gem" size={15} color={KARELA.color.gold} />
        <Text style={styles.gemsText}>{gems.toLocaleString()}</Text>
      </PressableScale>
    </Card>
  );
};

const styles = StyleSheet.create({
  card: { marginBottom: KARELA.space.lg },
  top: { flexDirection: "row", alignItems: "center", gap: 14, paddingRight: 84 },
  topText: { flex: 1 },
  ringNumber: { ...KARELA.text.statSm, color: KARELA.color.textPrimary },
  level: { ...KARELA.text.title, color: KARELA.color.textPrimary },
  toNext: { ...KARELA.text.callout, color: KARELA.color.textMuted, marginTop: 2 },
  bar: { marginTop: KARELA.space.lg },
  statsRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 14 },
  stat: { flexDirection: "row", alignItems: "center", gap: 6 },
  statValue: { ...KARELA.text.callout, fontSize: 14, color: KARELA.color.textPrimary, fontFamily: KARELA.font.bold },
  statNote: { ...KARELA.text.callout, color: KARELA.color.brand },
  gems: {
    position: "absolute",
    top: KARELA.space.xl,
    right: KARELA.space.xl,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 32,
    paddingHorizontal: 12,
    borderRadius: KARELA.corner.pill,
    borderCurve: "continuous",
    backgroundColor: "rgba(255,214,10,0.12)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,214,10,0.32)",
  },
  gemsText: { ...KARELA.text.callout, fontSize: 14, fontFamily: KARELA.font.bold, color: KARELA.color.gold },
});
