import { Button, Chip, IconButton } from "@/components/ui/Button";
import { Screen } from "@/components/ui/Screen";
import { SettingsRow } from "@/components/ui/SettingsRow";
import { useAuth } from "@/context/AuthContext";
import { messageOf } from "@/services/errorInfo";
import {
  clearHealthLimits,
  DIFFICULTIES,
  getHealthLimits,
  HealthLimits,
  LIMITS,
  NO_LIMITS,
  QuestDifficulty,
  saveHealthLimits,
  setDifficulty,
} from "@/services/questPrefs";
import { KARELA } from "@/styles/designSystem";
import { useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { Alert, ScrollView, StyleSheet, Text, View } from "react-native";

/**
 * Quests and health (docs/MISSION_DESIGN.md, sections 3 and 4).
 * Difficulty changes how big quests are; limits always win over it.
 * Limits are health data: only this account can read them, and they can be
 * cleared here any time.
 */
export default function QuestSettingsScreen() {
  const router = useRouter();
  const { profile, reloadProfile } = useAuth();
  const uid = profile?.uid;
  const current = (profile?.settings as { quest_difficulty?: QuestDifficulty } | undefined)?.quest_difficulty ?? "normal";

  const [limits, setLimits] = useState<HealthLimits | null>(null);
  const [saved, setSaved] = useState<HealthLimits | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (!uid) return;
    getHealthLimits(uid)
      .then((l) => {
        setLimits(l ?? NO_LIMITS);
        setSaved(l);
      })
      .catch(() => setLimits(NO_LIMITS));
  }, [uid]);

  const pick = async (d: QuestDifficulty) => {
    if (!uid || !profile || d === current) return;
    setBusy("difficulty");
    try {
      await setDifficulty(uid, profile.settings as Record<string, unknown>, d);
      await reloadProfile();
    } catch (e) {
      Alert.alert("Not saved", messageOf(e) || "Check your connection and try again.");
    } finally {
      setBusy(null);
    }
  };

  const toggle = (key: keyof HealthLimits, on: boolean) => setLimits((l) => ({ ...(l ?? NO_LIMITS), [key]: on }));

  const save = async () => {
    if (!uid || !limits) return;
    setBusy("limits");
    try {
      await saveHealthLimits(uid, limits);
      setSaved(limits);
      Alert.alert(
        "Saved",
        limits.see_doctor
          ? "Quests will start gently. Please check with a doctor before doing more."
          : "New quests will follow these from now on.",
      );
    } catch (e) {
      Alert.alert("Not saved", messageOf(e) || "Check your connection and try again.");
    } finally {
      setBusy(null);
    }
  };

  const clear = () =>
    Alert.alert("Clear your health limits?", "They're deleted from your account. Quests go back to your difficulty setting.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Clear",
        style: "destructive",
        onPress: async () => {
          if (!uid) return;
          try {
            await clearHealthLimits(uid);
            setLimits(NO_LIMITS);
            setSaved(null);
          } catch (e) {
            Alert.alert("Not cleared", messageOf(e) || "Check your connection and try again.");
          }
        },
      },
    ]);

  const changed = JSON.stringify(limits) !== JSON.stringify(saved ?? NO_LIMITS);
  const hint = DIFFICULTIES.find((d) => d.id === current)?.hint;

  return (
    <Screen variant="calm" glow={false}>
      <View style={styles.header}>
        <IconButton icon="chevron-back" label="Back" onPress={() => router.back()} />
        <Text style={styles.headerTitle}>Quests and health</Text>
        <View style={{ width: KARELA.tap }} />
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Text style={styles.sectionTitle} accessibilityRole="header">
          Quest difficulty
        </Text>
        <View style={styles.chips}>
          {DIFFICULTIES.map((d) => (
            <Chip key={d.id} label={d.label} selected={current === d.id} disabled={busy === "difficulty"} onPress={() => pick(d.id)} />
          ))}
        </View>
        {hint ? <Text style={styles.small}>{hint} New quests use it from the next day, week or month.</Text> : null}

        <Text style={styles.sectionTitle} accessibilityRole="header">
          Before you push yourself
        </Text>
        <Text style={styles.lead}>
          Has a doctor ever told you to limit physical activity, or do you get chest pain, faintness or dizziness when
          you&apos;re active?
        </Text>
        <View style={styles.chips}>
          <Chip label="No" selected={!!limits && !limits.see_doctor} onPress={() => toggle("see_doctor", false)} />
          <Chip label="Yes" selected={!!limits?.see_doctor} onPress={() => toggle("see_doctor", true)} />
        </View>
        {limits?.see_doctor ? (
          <Text style={styles.note}>
            Quests will start gently: walking-sized goals, Easy at most. Please talk to a doctor before doing more. Karela
            is not medical advice.
          </Text>
        ) : null}

        <Text style={styles.sectionTitle} accessibilityRole="header">
          Your limits (optional)
        </Text>
        <Text style={styles.small}>
          Pick any that apply. Quests follow them even on Hard. Only you can see these, and you can clear them any time.
        </Text>
        <View style={styles.list}>
          {LIMITS.map((l, i) => (
            <SettingsRow
              key={l.key}
              icon={l.key === "heat_sensitive" ? "sunny-outline" : l.key === "doctor_limit" ? "medkit-outline" : "walk-outline"}
              label={l.label}
              sublabel={l.hint}
              toggle={{ value: !!limits?.[l.key], onChange: (v) => toggle(l.key, v), disabled: !limits }}
              last={i === LIMITS.length - 1}
            />
          ))}
        </View>

        <Button label="Save" block loading={busy === "limits"} disabled={!changed || !limits} onPress={save} style={{ marginTop: KARELA.space.xl }} />
        {saved ? <Button label="Clear my health limits" variant="link" onPress={clear} style={{ marginTop: KARELA.space.sm, alignSelf: "center" }} /> : null}
        <Text style={styles.small}>Every quest can be skipped. Skipping never costs you your streak.</Text>
      </ScrollView>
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
  sectionTitle: {
    color: KARELA.color.textMuted,
    fontSize: KARELA.size.label,
    fontFamily: KARELA.font.bold,
    marginTop: KARELA.space.xxl,
    marginBottom: KARELA.space.sm,
  },
  lead: { color: KARELA.color.textPrimary, fontSize: KARELA.size.body, fontFamily: KARELA.font.medium, lineHeight: 22 },
  small: { color: KARELA.color.textMuted, fontSize: KARELA.size.label, fontFamily: KARELA.font.regular, lineHeight: 18, marginTop: KARELA.space.sm },
  note: { color: KARELA.color.civic, fontSize: KARELA.size.label, fontFamily: KARELA.font.medium, lineHeight: 18, marginTop: KARELA.space.sm },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: KARELA.space.sm, marginTop: KARELA.space.sm },
  list: { marginTop: KARELA.space.md },
});
