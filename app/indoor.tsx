import { Button, Chip, IconButton } from "@/components/ui/Button";
import { Screen } from "@/components/ui/Screen";
import { useAuth } from "@/context/AuthContext";
import {
  discardIndoorSession,
  elapsedSeconds,
  durationText,
  formatClock,
  MIN_INDOOR_SECONDS,
  getOpenIndoorSession,
  INDOOR_REWARDS,
  INDOOR_TYPES,
  type IndoorSession,
  type IndoorType,
  listIndoorSessions,
  pauseIndoorSession,
  resumeIndoorSession,
  saveIndoorDetails,
  startIndoorSession,
  stopIndoorSession,
  syncIndoorSessions,
  typeLabel,
} from "@/services/indoorSession";
import { toNumber } from "@/services/signupValidation";
import { KARELA } from "@/styles/designSystem";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useCallback, useEffect, useState } from "react";
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";

/**
 * Indoor workouts: pick a type, time it (with pause), say how hard it felt,
 * and see past sessions. Stored on the phone only (services/indoorSession.ts)
 * and pays no XP or Gems yet, because rewards are paid by the server.
 * The screen says so, so nobody expects a payout.
 */

const EFFORT_WORDS = ["Easy", "Light", "Steady", "Hard", "All out"];

type Mode = "pick" | "timing" | "summary";

export default function IndoorScreen() {
  const router = useRouter();
  const { user, reloadProfile } = useAuth();
  const userId = user?.uid ?? "";

  // A session left open (app closed mid-workout) is picked up on first render.
  const [session, setSession] = useState<IndoorSession | null>(() => (userId ? getOpenIndoorSession(userId) : null));
  const [mode, setMode] = useState<Mode>(session ? "timing" : "pick");
  const [type, setType] = useState<IndoorType>(session?.type ?? "strength");
  const [seconds, setSeconds] = useState(session ? elapsedSeconds(session) : 0);
  const [effort, setEffort] = useState<number | null>(null);
  const [distance, setDistance] = useState("");
  const [distanceError, setDistanceError] = useState("");
  const [earned, setEarned] = useState<number | null>(null);
  const [history, setHistory] = useState<IndoorSession[]>(() => (userId ? listIndoorSessions(userId) : []));

  const refreshHistory = useCallback(() => {
    if (userId) setHistory(listIndoorSessions(userId));
  }, [userId]);

  // Send anything that was waiting (offline last time), then show it in the list.
  useEffect(() => {
    if (!INDOOR_REWARDS || !userId) return;
    let alive = true;
    syncIndoorSessions(userId).then((xp) => {
      if (!alive) return;
      refreshHistory();
      if (xp > 0) reloadProfile();
    });
    return () => {
      alive = false;
    };
  }, [userId, refreshHistory, reloadProfile]);

  // The clock reads timestamps, so this only repaints; it never counts.
  useEffect(() => {
    if (mode !== "timing" || !session) return;
    const tick = () => setSeconds(elapsedSeconds(session));
    tick();
    if (session.state !== "active") return;
    const id = setInterval(tick, 500);
    return () => clearInterval(id);
  }, [mode, session]);

  const reload = (id: string) => {
    const open = getOpenIndoorSession(userId);
    if (open && open.id === id) setSession(open);
  };

  const start = () => {
    if (!userId) return;
    const s = startIndoorSession(userId, type);
    setSession(s);
    setSeconds(0);
    setEffort(null);
    setDistance("");
    setDistanceError("");
    setMode("timing");
  };

  const togglePause = () => {
    if (!session) return;
    if (session.state === "active") pauseIndoorSession(session.id);
    else resumeIndoorSession(session.id);
    reload(session.id);
  };

  const finish = () => {
    if (!session) return;
    if (elapsedSeconds(session) < MIN_INDOOR_SECONDS) {
      Alert.alert("Too short to save", "Workouts under a minute aren't saved.", [
        { text: "Keep going", style: "cancel" },
        {
          text: "Discard",
          style: "destructive",
          onPress: () => {
            discardIndoorSession(session.id);
            setSession(null);
            setMode("pick");
          },
        },
      ]);
      return;
    }
    stopIndoorSession(session.id);
    setMode("summary");
  };

  const cancel = () => {
    if (!session) return;
    Alert.alert("Throw this workout away?", "It won't be saved.", [
      { text: "Keep going", style: "cancel" },
      {
        text: "Discard",
        style: "destructive",
        onPress: () => {
          discardIndoorSession(session.id);
          setSession(null);
          setMode("pick");
        },
      },
    ]);
  };

  const save = () => {
    if (!session) return;
    let km: number | null = null;
    if (type === "treadmill" && distance.trim()) {
      const n = toNumber(distance);
      if (n == null || n <= 0 || n > 100) {
        setDistanceError("Enter the distance in km, between 0.1 and 100.");
        return;
      }
      km = n;
    }
    saveIndoorDetails(session.id, effort, km);
    setSession(null);
    refreshHistory();
    setMode("pick");
    if (INDOOR_REWARDS) {
      syncIndoorSessions(userId).then((xp) => {
        refreshHistory();
        if (xp > 0) {
          setEarned(xp);
          reloadProfile();
        }
      });
    }
  };

  return (
    <Screen variant="calm" glow={false}>
      <View style={styles.header}>
        <IconButton icon="chevron-back" label="Back" onPress={() => router.back()} />
        <Text style={styles.headerTitle} accessibilityRole="header">
          Indoor workout
        </Text>
        <View style={{ width: KARELA.tap }} />
      </View>

      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {mode === "pick" && (
            <>
              <Text style={styles.lead}>Gym day, rainy day, or treadmill. Pick what you&apos;re doing and start the timer.</Text>
              <View style={styles.typeGrid}>
                {INDOOR_TYPES.map((t) => (
                  <Chip key={t.key} label={t.label} icon={t.icon} selected={type === t.key} onPress={() => setType(t.key)} />
                ))}
              </View>
              <Button label="Start workout" icon="play" block onPress={start} style={{ marginTop: KARELA.space.xl }} />
              {earned != null && (
                <Text style={styles.earned} accessibilityLiveRegion="polite">
                  +{earned} XP from your last workout
                </Text>
              )}
              <Text style={styles.note}>
                {INDOOR_REWARDS
                  ? "Indoor workouts earn XP, up to 200 a day. They don't earn Gems or count toward your streak."
                  : "Indoor workouts are saved on this phone. They don't earn XP or Gems yet. Your runs still do."}
              </Text>

              <Text style={styles.sectionTitle} accessibilityRole="header">
                Recent workouts
              </Text>
              {history.length === 0 ? (
                <Text style={styles.empty}>Nothing here yet. Your first workout will show up here.</Text>
              ) : (
                history.map((h) => {
                  const when = new Date(h.startedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" });
                  const dur = durationText(Math.floor(h.bankedMs / 1000));
                  const extra = [
                    h.effort ? `effort ${h.effort} of 5` : null,
                    h.distanceM ? `${(h.distanceM / 1000).toFixed(1)} km entered by you` : null,
                    INDOOR_REWARDS ? (h.synced ? `${h.xp ?? 0} XP` : "waiting to sync") : null,
                  ]
                    .filter(Boolean)
                    .join(", ");
                  return (
                    <View
                      key={h.id}
                      style={styles.row}
                      accessible
                      accessibilityLabel={`${typeLabel(h.type)}, ${when}, ${dur}${extra ? ", " + extra : ""}`}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={styles.rowTitle}>{typeLabel(h.type)}</Text>
                        <Text style={styles.rowSub}>{[when, extra].filter(Boolean).join(" · ")}</Text>
                      </View>
                      <Text style={styles.rowTime}>{dur}</Text>
                    </View>
                  );
                })
              )}
            </>
          )}

          {mode === "timing" && session && (
            <View style={styles.center}>
              <Text style={styles.typeLabel}>{typeLabel(session.type)}</Text>
              <Text
                style={styles.clock}
                accessibilityRole="timer"
                accessibilityLabel={`${Math.floor(seconds / 60)} minutes ${seconds % 60} seconds`}
              >
                {formatClock(seconds)}
              </Text>
              <Text style={styles.state}>{session.state === "paused" ? "Paused" : "Counting"}</Text>
              <Button
                label={session.state === "paused" ? "Resume" : "Pause"}
                icon={session.state === "paused" ? "play" : "pause"}
                variant="secondary"
                block
                onPress={togglePause}
                style={{ marginTop: KARELA.space.xxl }}
              />
              <Button label="Finish" icon="checkmark" block onPress={finish} style={{ marginTop: KARELA.space.md }} />
              <Button label="Discard" variant="link" onPress={cancel} style={{ marginTop: KARELA.space.md }} />
            </View>
          )}

          {mode === "summary" && session && (
            <View>
              <Text style={styles.typeLabel}>{typeLabel(type)} done</Text>
              <Text style={styles.clock} accessibilityLabel={`Time ${formatClock(seconds)}`}>
                {formatClock(seconds)}
              </Text>

              <Text style={styles.sectionTitle} accessibilityRole="header">
                How hard did it feel?
              </Text>
              <View style={styles.effortRow}>
                {[1, 2, 3, 4, 5].map((n) => {
                  const on = effort === n;
                  return (
                    <Pressable
                      key={n}
                      onPress={() => setEffort(n)}
                      accessibilityRole="button"
                      accessibilityLabel={`Effort ${n} of 5, ${EFFORT_WORDS[n - 1]}`}
                      accessibilityState={{ selected: on }}
                      style={[styles.effortDot, on && styles.effortDotOn]}
                    >
                      <Text style={[styles.effortNum, on && { color: KARELA.color.onBright }]}>{n}</Text>
                    </Pressable>
                  );
                })}
              </View>
              <Text style={styles.effortWord}>{effort ? EFFORT_WORDS[effort - 1] : "Optional"}</Text>

              {type === "treadmill" && (
                <View style={{ marginTop: KARELA.space.xl }}>
                  <Text style={styles.sectionTitle}>Distance on the treadmill</Text>
                  <TextInput
                    value={distance}
                    onChangeText={(v) => {
                      setDistance(v);
                      setDistanceError("");
                    }}
                    placeholder="km, from the treadmill display"
                    placeholderTextColor={KARELA.color.textMuted}
                    keyboardType="decimal-pad"
                    accessibilityLabel="Treadmill distance in kilometres"
                    style={styles.input}
                  />
                  {distanceError ? (
                    <View style={styles.errorRow}>
                      <Ionicons name="alert-circle" size={16} color={KARELA.color.danger} />
                      <Text style={styles.errorText}>{distanceError}</Text>
                    </View>
                  ) : (
                    <Text style={styles.note}>Karela can&apos;t measure this, so it&apos;s saved as entered by you.</Text>
                  )}
                </View>
              )}

              <Button label="Save workout" icon="checkmark" block onPress={save} style={{ marginTop: KARELA.space.xxl }} />
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: KARELA.space.xl,
    paddingTop: 60,
    paddingBottom: KARELA.space.lg,
  },
  headerTitle: { color: KARELA.color.textPrimary, fontSize: KARELA.size.h2, fontFamily: KARELA.font.black },
  content: { paddingHorizontal: KARELA.space.xl, paddingBottom: KARELA.space.xxxl },
  lead: { color: KARELA.color.textSecondary, fontSize: KARELA.size.body, fontFamily: KARELA.font.regular, lineHeight: 22 },
  typeGrid: { flexDirection: "row", flexWrap: "wrap", gap: KARELA.space.sm, marginTop: KARELA.space.lg },
  earned: {
    color: KARELA.color.brand,
    fontSize: KARELA.size.body,
    fontFamily: KARELA.font.bold,
    marginTop: KARELA.space.lg,
  },
  note: {
    color: KARELA.color.textMuted,
    fontSize: KARELA.size.label,
    fontFamily: KARELA.font.regular,
    lineHeight: 18,
    marginTop: KARELA.space.md,
  },
  sectionTitle: {
    color: KARELA.color.textPrimary,
    fontSize: KARELA.size.h2,
    fontFamily: KARELA.font.bold,
    marginTop: KARELA.space.xxl,
    marginBottom: KARELA.space.sm,
  },
  empty: { color: KARELA.color.textMuted, fontSize: KARELA.size.body, fontFamily: KARELA.font.regular },
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: KARELA.space.md,
    borderTopWidth: 1,
    borderTopColor: KARELA.color.lineSoft,
  },
  rowTitle: { color: KARELA.color.textPrimary, fontSize: KARELA.size.body, fontFamily: KARELA.font.bold },
  rowSub: { color: KARELA.color.textMuted, fontSize: KARELA.size.label, fontFamily: KARELA.font.regular, marginTop: 2 },
  rowTime: { color: KARELA.color.textSecondary, fontSize: KARELA.size.body, fontFamily: KARELA.font.medium },
  center: { alignItems: "stretch", paddingTop: KARELA.space.xl },
  typeLabel: {
    color: KARELA.color.textSecondary,
    fontSize: KARELA.size.h2,
    fontFamily: KARELA.font.medium,
    textAlign: "center",
  },
  clock: {
    color: KARELA.color.brand,
    fontSize: 64,
    fontFamily: KARELA.font.black,
    textAlign: "center",
    marginTop: KARELA.space.md,
  },
  state: { color: KARELA.color.textMuted, fontSize: KARELA.size.body, fontFamily: KARELA.font.regular, textAlign: "center" },
  effortRow: { flexDirection: "row", justifyContent: "space-between", marginTop: KARELA.space.sm },
  effortDot: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: KARELA.glass.fill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: KARELA.glass.edge,
    alignItems: "center",
    justifyContent: "center",
  },
  effortDotOn: { backgroundColor: KARELA.color.brand, borderColor: KARELA.color.brand },
  effortNum: { color: KARELA.color.textPrimary, fontSize: KARELA.size.h2, fontFamily: KARELA.font.bold },
  effortWord: { color: KARELA.color.textMuted, fontSize: KARELA.size.label, fontFamily: KARELA.font.regular, marginTop: KARELA.space.sm },
  input: {
    minHeight: KARELA.tap,
    backgroundColor: KARELA.glass.fill,
    borderRadius: KARELA.radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: KARELA.glass.edge,
    paddingHorizontal: KARELA.space.lg,
    color: KARELA.color.textPrimary,
    fontSize: KARELA.size.body,
    fontFamily: KARELA.font.regular,
  },
  errorRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: KARELA.space.sm },
  errorText: { color: KARELA.color.danger, fontSize: KARELA.size.label, fontFamily: KARELA.font.medium, flex: 1 },
});
