import { RouteDraw } from "@/components/motion/RouteDraw";
import { GhostResultCard } from "@/components/run/GhostResultCard";
import { AnimatedNumber, Button, Card, Screen } from "@/components/ui";
import { useAuth } from "@/context/AuthContext";
import { KARELA } from "@/styles/designSystem";
import { saveGhostRun } from "@/services/database/sqlite/database";
import { onRunCompleted } from "@/services/engines/GhostModelManager";
import { stripPrivacyZones } from "@/services/privacyZones";
import {
  caloriesFor,
  clockText,
  keepCheck,
  kmText,
  paceFor,
  paceText,
  speedFor,
  xpFor,
} from "@/services/runMath";
import { discardRun, getRun, queueRun } from "@/services/runOutbox";
import { LinearGradient } from "expo-linear-gradient";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useState } from "react";
import { Alert, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";


export default function SummaryScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { user, profile, syncRuns } = useAuth();
  const [isSaving, setIsSaving] = useState(false);
  const insets = useSafeAreaInsets();

  // The run is read from the phone by its id (services/runOutbox.ts), so a
  // link can't hand this screen a distance. XP and calories are worked out
  // here with the shared formulas (services/runMath.ts), never NaN.
  const [run] = useState(() => (typeof id === "string" ? getRun(id) : null));
  const meters = run?.meters ?? 0;
  const seconds = run?.seconds ?? 0;
  const xp = xpFor(meters);
  const kcal = caloriesFor(meters, profile?.stats?.weight);
  const avgPace = paceFor(meters, seconds);
  const avgKmh = speedFor(meters, seconds);
  // A saved run is a finished run that passes this check (the paper's
  // definition). It is kept when the user taps Done; Discard throws it away.
  const check = run ? keepCheck(meters, seconds, run.path) : null;

  /**
   * Adds the run to the Ghost's history on this phone (the AEDFM learns from
   * it). Best effort: the run itself is already kept, and its one-minute
   * paces also reach the server (services/studyLog.ts), where a new phone
   * can rebuild the history from.
   */
  const addToGhostHistory = async () => {
    if (!run) return;
    try {
      // Points inside Privacy Zones were dropped before the run was saved;
      // this also drops any zone added since.
      const safePath = await stripPrivacyZones(run.path);
      if (safePath.length < 2) return;
      const saved = await saveGhostRun(meters, seconds, safePath);
      if (!saved) return;
      onRunCompleted({
        id: Date.now(),
        date: Date.now(),
        distance: meters,
        duration: seconds,
        avg_speed: seconds > 0 ? (meters / seconds) * 3.6 : 0,
        path_data: JSON.stringify(safePath),
      });
    } catch (e) {
      console.warn("Ghost history not updated:", e);
    }
  };

  // Done keeps the run: it joins the outbox, then syncs. Offline it waits on
  // the phone and goes the next time Karela opens with a connection; every
  // step is keyed to the run's id, so nothing is counted twice.
  const handleKeep = async () => {
    if (!user || !run) return;
    setIsSaving(true);
    try {
      queueRun(run.id, kcal, xp);
      await addToGhostHistory();
      await syncRuns();
      if (getRun(run.id)) {
        Alert.alert(
          "Saved on this phone",
          "Your run couldn't reach your account just now. It's kept on this phone and will be sent the next time you open Karela with a connection.",
        );
      }
      router.dismissTo("/drawer/dashboard");
    } catch (error) {
      console.error("Finalize Error:", error);
      Alert.alert("Run not saved", "This run couldn't be saved on your phone. Try again.");
    } finally {
      setIsSaving(false);
    }
  };

  const leave = () => router.dismissTo("/drawer/dashboard");
  const handleDiscard = () => {
    if (!run) return;
    Alert.alert("Discard this run?", "It won't count toward your distance, XP or streak, and your Ghost won't learn from it.", [
      { text: "Keep it", style: "cancel" },
      {
        text: "Discard",
        style: "destructive",
        onPress: () => {
          discardRun(run.id);
          leave();
        },
      },
    ]);
  };
  const handleCloseUnkept = () => {
    if (run) discardRun(run.id);
    leave();
  };

  if (!run) {
    return (
      <Screen>
        <View style={[styles.container, styles.missing, { paddingTop: insets.top }]}>
          <Text style={styles.title}>Run not found</Text>
          <Text style={styles.missingText}>
            This run isn&apos;t on this phone any more. If you saved it, it&apos;s already in your history.
          </Text>
          <Button label="Back to home" block onPress={() => router.dismissTo("/drawer/dashboard")} />
        </View>
      </Screen>
    );
  }

  const when = new Date(run.startedAt).toLocaleString("en-PH", {
    weekday: "long",
    hour: "numeric",
    minute: "2-digit",
  });

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingTop: insets.top + KARELA.space.lg, paddingBottom: insets.bottom + 180 }]}
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.title} accessibilityRole="header">
          Run complete
        </Text>
        <Text style={styles.when}>{when}</Text>

        {/* The route draws itself, then the numbers roll in */}
        {run.path && run.path.length > 1 ? (
          <Card hero style={styles.routeCard}>
            <RouteDraw path={run.path} />
          </Card>
        ) : null}

        <View style={styles.bigRow} accessible accessibilityLabel={`${kmText(meters)} kilometres`}>
          <AnimatedNumber value={Number(kmText(meters))} from={0} decimals={2} style={styles.big} />
          <Text style={styles.bigUnit}>km</Text>
        </View>

        <View style={styles.grid}>
          <Card style={styles.tile}>
            <Text style={styles.tileValue}>{clockText(seconds)}</Text>
            <Text style={styles.tileLabel}>Time</Text>
          </Card>
          <Card style={styles.tile}>
            <Text style={styles.tileValue}>{avgPace ? paceText(avgPace) : "--"}</Text>
            <Text style={styles.tileLabel}>{avgPace && avgKmh ? `Avg pace /km, ${avgKmh.toFixed(1)} km/h` : "Avg pace /km"}</Text>
          </Card>
          <Card style={styles.tile}>
            <Text style={styles.tileValue}>{kcal}</Text>
            <Text style={styles.tileLabel}>Calories, est.</Text>
          </Card>
          <Card style={styles.tile}>
            <View style={styles.xpRow}>
              <Text style={[styles.tileValue, { color: KARELA.color.gold }]}>+</Text>
              <AnimatedNumber value={xp} from={0} style={[styles.tileValue, { color: KARELA.color.gold }]} />
            </View>
            <Text style={styles.tileLabel}>XP, before streak bonus</Text>
          </Card>
        </View>
        {run.ghostTrace && run.ghostTrace.samples.length > 0 && (
          <GhostResultCard trace={run.ghostTrace} type={run.ghostType} meters={meters} seconds={seconds} />
        )}
        {!avgPace && <Text style={styles.paceNote}>Pace shows once a run is at least 100 m long.</Text>}
        {check && !check.ok && (
          <Card style={styles.notKept}>
            <Text style={styles.notKeptTitle}>This run can&apos;t be kept</Text>
            <Text style={styles.notKeptText}>
              {check.reason} Runs need at least 50 m, 2 minutes and mostly walking or running to count.
            </Text>
          </Card>
        )}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + KARELA.space.lg }]}>
        <LinearGradient
          colors={["rgba(12,22,19,0)", KARELA.color.bgBottom]}
          locations={[0, 0.35]}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
        {check?.ok ? (
          <>
            <Button label="Done" size="lg" block loading={isSaving} onPress={handleKeep} />
            <Button label="Discard this run" variant="secondary" block disabled={isSaving} onPress={handleDiscard} />
          </>
        ) : (
          <Button label="Close" size="lg" block onPress={handleCloseUnkept} />
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { paddingHorizontal: KARELA.space.xl },
  title: { ...KARELA.text.largeTitle, color: KARELA.color.textPrimary },
  when: { ...KARELA.text.callout, color: KARELA.color.textMuted, marginTop: 2, marginBottom: KARELA.space.lg },
  routeCard: { padding: KARELA.space.md },
  bigRow: { flexDirection: "row", alignItems: "baseline", gap: 6, marginTop: KARELA.space.xl },
  big: { ...KARELA.text.stat, fontSize: 64, lineHeight: 70, color: KARELA.color.textPrimary },
  bigUnit: { ...KARELA.text.title, color: KARELA.color.textSecondary },
  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: KARELA.space.md, marginTop: KARELA.space.lg },
  tile: { width: "48.5%" },
  tileValue: { ...KARELA.text.statSm, color: KARELA.color.textPrimary },
  tileLabel: { ...KARELA.text.caption, color: KARELA.color.textMuted, marginTop: 4 },
  xpRow: { flexDirection: "row", alignItems: "center" },
  paceNote: { ...KARELA.text.caption, color: KARELA.color.textMuted, marginTop: KARELA.space.sm },
  notKept: { marginTop: KARELA.space.lg, gap: KARELA.space.xs },
  notKeptTitle: { ...KARELA.text.headline, color: KARELA.color.textPrimary },
  notKeptText: { ...KARELA.text.callout, color: KARELA.color.textSecondary },
  footer: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: KARELA.space.xl,
    paddingTop: KARELA.space.md,
    gap: KARELA.space.sm,
  },
  missing: { justifyContent: "center", alignItems: "center", padding: KARELA.space.xl, gap: KARELA.space.lg },
  missingText: { ...KARELA.text.body, color: KARELA.color.textMuted, textAlign: "center" },
});
