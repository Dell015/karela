import { DOCK_SPACE } from "@/components/DynamicDock";
import {
  Button,
  Card,
  Chip,
  EmptyState,
  ProgressBar,
  RewardPop,
  Screen,
  Segmented,
  Skeleton,
  Tag,
} from "@/components/ui";
import { useAuth } from "@/context/AuthContext";
import { subscribeToMissions } from "@/services/database/supabase/missions";
import { QuestEngine } from "@/services/engines/QuestEngine";
import { getOnboardingProgress } from "@/services/onboarding";
import { DIFFICULTIES } from "@/services/questPrefs";
import { useRouter } from "expo-router";
import { RpcError } from "@/services/rpc";
import { getEffectiveStreak } from "@/services/streakService";
import { KARELA } from "@/styles/designSystem";
import React, { useEffect, useState } from "react";
import { Alert, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const FREQS = [
  { key: "daily", label: "Daily" },
  { key: "weekly", label: "Weekly" },
  { key: "monthly", label: "Monthly" },
] as const;

const PERIOD = { daily: "today", weekly: "this week", monthly: "this month", limited: "now" } as const;

/** "0.8 / 1.9 km" for distance, plain numbers for everything else. */
const progressText = (type: string, current: number, target: number) =>
  type === "distance"
    ? `${current.toFixed(1)} / ${target.toFixed(1)} km`
    : `${Math.floor(current)} / ${Math.floor(target)}`;

/** One quest as this screen shows it. */
type QuestCard = {
  id: string;
  title: string;
  description: string;
  currentValue: number;
  targetValue: number;
  xpReward: number;
  status: string;
  type: string;
  frequency: string;
};

export default function QuestsScreen() {
  const { user, profile, syncProgression } = useAuth();

  // --- FILTERS ---
  const [activeCategory, setActiveCategory] = useState<"solo" | "team">("solo");
  const [activeFreq, setActiveFreq] = useState<
    "daily" | "weekly" | "monthly" | "limited"
  >("daily");

  const [missions, setMissions] = useState<QuestCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [reward, setReward] = useState<{ id: string; xp: number; gems: number } | null>(null);
  const insets = useSafeAreaInsets();
  const router = useRouter();

  // Quests are created only on Home (QuestEngine.generateQuests); this screen lists and claims.

  // --- REAL-TIME MISSION LISTENER ---
  useEffect(() => {
    if (!user?.uid) return;
    setLoading(true);

    const unsubscribe = subscribeToMissions(
      user.uid,
      {
        status: "active",
        category: activeCategory,
        frequency: activeFreq,
      },
      (rows) => {
        const missionData = rows.map((r) => ({
          id: r.id,
          title: r.title,
          description: r.description,
          currentValue: r.current_value,
          targetValue: r.target_value,
          xpReward: r.xp_reward,
          status: r.status,
          type: r.type,
          frequency: r.frequency,
        }));
        setMissions(missionData);
        setLoading(false);
      },
    );

    return () => unsubscribe();
  }, [user?.uid, activeCategory, activeFreq]);

  // --- CLAIM LOGIC ---
  const claimReward = async (mission: QuestCard) => {
    if (!user?.uid) return;
    try {
      const { xpAwarded, gemsAwarded } = await QuestEngine.claimQuest(
        user.uid,
        mission.id,
        {
          xpReward: Number(mission.xpReward),
          type: mission.type,
          frequency: mission.frequency,
        },
        getEffectiveStreak(profile?.stats)
      );

      await syncProgression(); // Reconcile level from server state (no re-award)

      // claimQuest returns 0/0 when objectives are not actually met.
      if (xpAwarded === 0 && gemsAwarded === 0) {
        Alert.alert("Not done yet", "Finish the quest goal first, then claim your reward.");
        return;
      }

      setReward({ id: mission.id, xp: xpAwarded, gems: gemsAwarded });
    } catch (e) {
      // The server's refusals are written for people; anything else is a connection problem.
      Alert.alert(
        "Couldn't claim",
        e instanceof RpcError && !e.notSetUp
          ? e.message
          : "Your reward wasn't saved. Check your connection and try again.",
      );
    }
  };

  const done = missions.filter((m) => Number(m.targetValue) > 0 && (m.currentValue || 0) >= Number(m.targetValue)).length;
  const firstWeek = getOnboardingProgress(profile?.stats);
  const difficulty = (profile?.settings as { quest_difficulty?: string } | undefined)?.quest_difficulty ?? "normal";
  const difficultyLabel = DIFFICULTIES.find((d) => d.id === difficulty)?.label ?? "Normal";

  return (
    <Screen>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.content, { paddingTop: insets.top + KARELA.space.md }]}
      >
        <Text style={styles.title} accessibilityRole="header">
          Quests
        </Text>

        <Segmented options={[...FREQS]} value={activeFreq as (typeof FREQS)[number]["key"]} onChange={setActiveFreq} />

        {/* Difficulty and health limits (docs/MISSION_DESIGN.md) */}
        <Button
          label={`Difficulty: ${difficultyLabel}. Health limits`}
          variant="link"
          size="sm"
          icon="options-outline"
          onPress={() => router.push("/settings/quests")}
          style={styles.prefs}
        />

        <View style={styles.subRow}>
          <Text style={styles.count}>
            {loading ? " " : missions.length === 0 ? "Nothing open" : `${done} of ${missions.length} done ${PERIOD[activeFreq]}`}
          </Text>
          <View style={styles.chips}>
            {(["solo", "team"] as const).map((cat) => (
              <Chip
                key={cat}
                label={cat === "solo" ? "Solo" : "Team"}
                selected={activeCategory === cat}
                onPress={() => setActiveCategory(cat)}
              />
            ))}
          </View>
        </View>

        {/* The first week: seven short quests, one a day, that carry over until done */}
        {!firstWeek.isComplete && activeCategory === "solo" && activeFreq === "daily" ? (
          <Card hero style={styles.week}>
            <View style={styles.weekTop}>
              <Text style={styles.weekTitle}>Your first week</Text>
              <Text style={styles.weekDay}>
                Day {firstWeek.currentDay} of {firstWeek.totalDays}
              </Text>
            </View>
            <View style={styles.weekSegs}>
              {Array.from({ length: firstWeek.totalDays }).map((_, i) => (
                <ProgressBar key={i} value={i < firstWeek.completedDays ? 1 : 0} height={6} style={styles.weekSeg} />
              ))}
            </View>
          </Card>
        ) : null}

        {loading ? (
          <View style={{ gap: KARELA.space.md }}>
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} height={120} radius={KARELA.corner.card} />
            ))}
          </View>
        ) : missions.length === 0 ? (
          <Card>
            <EmptyState
              icon="trophy-outline"
              title="No quests right now"
              body={activeCategory === "team" ? "Team quests come from your squad." : "New ones arrive with the next day, week or month."}
            />
          </Card>
        ) : (
          missions.map((item) => {
            const target = Number(item.targetValue) || 0;
            const current = Number(item.currentValue) || 0;
            const progress = target > 0 ? current / target : 0;
            const isComplete = progress >= 1;

            return (
              <Card key={item.id} style={styles.card}>
                <View style={styles.cardHeader}>
                  <Text style={styles.missionTitle}>{item.title}</Text>
                  <Tag label={`+${item.xpReward} XP`} tone="reward" />
                </View>
                {item.description ? (
                  <Text style={styles.missionDesc} numberOfLines={2}>
                    {item.description}
                  </Text>
                ) : null}
                <ProgressBar value={progress} height={8} style={{ marginTop: KARELA.space.md }} />
                <Text style={styles.progressLabel}>{progressText(item.type, current, target)}</Text>
                {isComplete ? (
                  <Button
                    label={`Claim ${item.xpReward} XP`}
                    icon="gift-outline"
                    block
                    onPress={() => claimReward(item)}
                    style={{ marginTop: KARELA.space.md }}
                  />
                ) : null}
              </Card>
            );
          })
        )}
      </ScrollView>

      {reward ? (
        <RewardPop key={reward.id} title="Quest complete" xp={reward.xp} gems={reward.gems} onDone={() => setReward(null)} />
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: KARELA.space.xl, paddingBottom: DOCK_SPACE },
  title: { ...KARELA.text.largeTitle, color: KARELA.color.textPrimary, marginBottom: KARELA.space.lg },
  prefs: { alignSelf: "flex-start", marginTop: KARELA.space.sm },
  subRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: KARELA.space.md,
    marginBottom: KARELA.space.lg,
    gap: KARELA.space.sm,
  },
  count: { ...KARELA.text.callout, color: KARELA.color.textMuted, flex: 1 },
  chips: { flexDirection: "row", gap: 6 },
  week: { marginBottom: KARELA.space.lg },
  weekTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline" },
  weekTitle: { ...KARELA.text.headline, color: KARELA.color.textPrimary },
  weekDay: { ...KARELA.text.callout, color: KARELA.color.brand },
  weekSegs: { flexDirection: "row", gap: 6, marginTop: KARELA.space.md },
  weekSeg: { flex: 1, width: undefined },
  card: { marginBottom: KARELA.space.md },
  cardHeader: { flexDirection: "row", alignItems: "flex-start", gap: KARELA.space.md },
  missionTitle: { ...KARELA.text.headline, color: KARELA.color.textPrimary, flex: 1 },
  missionDesc: { ...KARELA.text.body, fontSize: 14, lineHeight: 19, color: KARELA.color.textMuted, marginTop: 4 },
  progressLabel: { ...KARELA.text.caption, color: KARELA.color.textMuted, marginTop: 6 },
});
