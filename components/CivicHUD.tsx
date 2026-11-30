import { CIVIC_CATEGORIES, CivicCategory } from "@/services/engines/CivicEngine";
import { Glass } from "@/components/ui/Glass";
import { Skeleton } from "@/components/ui/kit";
import { PressableScale } from "@/components/ui/PressableScale";
import { Sheet } from "@/components/ui/Sheet";
import { KARELA } from "@/styles/designSystem";
import { ResonanceState } from "@/services/engines/ResonanceSystem";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import React, { useState } from "react";
import { Alert, Dimensions, Linking, StyleSheet, Text, View } from "react-native";

const { width } = Dimensions.get("window");

const C = {
  brand: KARELA.color.brand,
  civic: KARELA.color.civic,
  gold: KARELA.color.gold,
  bgSheet: KARELA.color.surface,
  surfaceAlt: KARELA.color.surfaceAlt,
  cancel: KARELA.color.surfaceSoft,
  border: KARELA.color.line,
  borderSoft: KARELA.color.lineSoft,
  textPrimary: KARELA.color.textPrimary,
  textSecondary: KARELA.color.textSecondary,
  textMuted: KARELA.color.textMuted,
  onBright: KARELA.color.onBright,
  civicTint: "rgba(255,159,28,0.14)", // civic orange at 14%
};
const SP = KARELA.space;
const FONT = KARELA.font;

interface CivicHUDProps {
  isRacing: boolean;
  resonance: ResonanceState | null;
  /** Nearby reports that need someone: pending (needs reports) or aging (needs a check). */
  needsCheckCount: number;
  onSubmitReport: (category: CivicCategory, photoUri: string) => Promise<void>;
}

const ROLE_CONFIG = {
  scout: {
    color: C.brand,
    label: "Scout",
    sub: "Spotting problems as you run",
    icon: "scan-outline" as const,
  },
  vanguard: {
    color: C.gold,
    label: "Vanguard",
    sub: "Civic tasks nearby",
    icon: "shield-checkmark-outline" as const,
  },
  suppressed: {
    color: C.textMuted,
    label: "Focus",
    sub: "Civic paused while you push",
    icon: "fitness-outline" as const,
  },
};

export const CivicHUD = ({
  isRacing,
  resonance,
  needsCheckCount,
  onSubmitReport,
}: CivicHUDProps) => {
  const [sheetOpen, setSheetOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Reporting works any time. Resonance (and its "focus" pause) only applies
  // during a run.
  const role = isRacing ? (resonance?.currentRole ?? "scout") : "scout";
  const config = ROLE_CONFIG[role];
  const stamina = resonance ? Math.round(resonance.staminaScore * 100) : 100;
  const suppressed = role === "suppressed";

  const handlePick = async (category: CivicCategory) => {
    // 1. Check existing permission status first to decide whether to show
    //    a "go to settings" alert instead of re-requesting (iOS blocks re-prompts
    //    after the user has previously denied).
    const { status: existing } = await ImagePicker.getCameraPermissionsAsync();

    if (existing === 'denied') {
      // Already denied — can't re-prompt, send to Settings
      Alert.alert(
        "Camera access needed",
        "A report needs a photo. Turn on the camera for Karela in Settings.",
        [
          { text: "Cancel", style: "cancel" },
          { text: "Open Settings", onPress: () => Linking.openSettings() },
        ]
      );
      return;
    }

    // 2. Request permission (first-time prompt or undetermined state)
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert(
        "Camera access needed",
        "A report needs a photo taken with your camera.",
        [
          { text: "Cancel", style: "cancel" },
          { text: "Open Settings", onPress: () => Linking.openSettings() },
        ]
      );
      return;
    }

    // 2. Open the in-app camera (gallery disabled — Proof of Impact requires live capture)
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ["images"],
      quality: 0.6,
      allowsEditing: false,
      exif: false,
    });

    if (result.canceled || !result.assets?.[0]?.uri) {
      return; // user backed out of the camera
    }

    // 3. Upload + submit
    setSubmitting(true);
    try {
      await onSubmitReport(category, result.assets[0].uri);
      setSheetOpen(false);
    } catch (e) {
      // Without this, a network failure leaves submitting=true forever and the
      // sheet becomes un-dismissable (backdrop/close are gated on !submitting).
      console.error("Civic report submit failed:", e);
      Alert.alert(
        "Report not sent",
        "Check your connection and try again.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      {/* Resonance pill (runs only): sentence case, no gradients */}
      {isRacing && (
        <View style={styles.resonanceWrap} pointerEvents="none">
          <Glass radius={KARELA.corner.pill} style={styles.resonancePill}>
            <View style={[styles.roleDot, { backgroundColor: config.color }]} />
            <View style={styles.roleTextGroup}>
              <Text style={[styles.roleLabel, { color: config.color }]}>{config.label}</Text>
              <Text style={styles.roleSub}>{config.sub}</Text>
            </View>
            <Text style={[styles.stamina, stamina < 60 && { color: C.textMuted }]}>
              {stamina}
              <Text style={styles.staminaPct}>%</Text>
            </Text>
          </Glass>
        </View>
      )}

      {/* Report button: an orange-tinted glass capsule. No looping pulse; the badge says when a report nearby needs someone. */}
      <View style={styles.fabWrap}>
        <PressableScale
          kind="button"
          feedback={suppressed ? "none" : "tap"}
          onPress={() => {
            if (suppressed) return;
            setSheetOpen(true);
          }}
          disabled={suppressed}
          accessibilityRole="button"
          accessibilityLabel={
            suppressed
              ? "Reporting is paused while you push hard"
              : needsCheckCount > 0
                ? `Report a problem. ${needsCheckCount} nearby ${needsCheckCount === 1 ? "report needs" : "reports need"} a check`
                : "Report a problem"
          }
        >
          <Glass live radius={KARELA.corner.pill} style={[styles.fab, !suppressed && styles.fabCivic]}>
            <Ionicons name={suppressed ? "lock-closed" : "camera"} size={18} color={suppressed ? C.textMuted : C.civic} />
            <Text style={[styles.fabText, suppressed && styles.fabTextMuted]}>{suppressed ? "Paused" : "Report"}</Text>
          </Glass>
        </PressableScale>

        {needsCheckCount > 0 && !suppressed && (
          <View style={styles.fabBadge} pointerEvents="none">
            <Text style={styles.fabBadgeText}>{needsCheckCount}</Text>
          </View>
        )}
      </View>

      {/* Report sheet: the native iOS page sheet (drag down to close) */}
      <Sheet visible={sheetOpen} title="Report a problem" onClose={() => !submitting && setSheetOpen(false)}>
        <Text style={styles.sheetSub}>
          {submitting
            ? "Sending your photo and location…"
            : "Pick what you see, then take a photo. Three neighbours confirming it verifies the report."}
        </Text>

        <View style={styles.grid}>
          {CIVIC_CATEGORIES.map((cat) => (
            <PressableScale
              key={cat.id}
              kind="card"
              disabled={submitting}
              onPress={() => handlePick(cat.id)}
              accessibilityRole="button"
              accessibilityLabel={`Report: ${cat.label}`}
              accessibilityState={{ disabled: submitting }}
              style={styles.tileWrap}
            >
              <Glass style={styles.tile}>
                <View style={styles.categoryIcon}>
                  <Ionicons name={cat.icon as any} size={22} color={C.civic} />
                </View>
                <Text style={styles.categoryLabel} numberOfLines={2}>
                  {cat.label}
                </Text>
              </Glass>
            </PressableScale>
          ))}
        </View>

        {submitting ? (
          <View style={styles.submittingRow}>
            <Skeleton height={6} width="60%" radius={3} />
            <Text style={styles.submittingText}>Sending report…</Text>
          </View>
        ) : null}
      </Sheet>
    </>
  );
};

const styles = StyleSheet.create({
  /* ---------- Resonance pill ---------- */
  resonanceWrap: {
    position: "absolute",
    // Below the run panel (components/run/RunHUD.tsx), which is up to ~220 tall.
    top: 236,
    alignSelf: "center",
    zIndex: 50,
  },
  resonancePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: SP.md,
    paddingLeft: SP.md,
    paddingRight: SP.lg,
    paddingVertical: SP.sm,
  },
  roleDot: { width: 10, height: 10, borderRadius: 5 },
  roleTextGroup: { justifyContent: "center" },
  roleLabel: { ...KARELA.text.callout, fontFamily: FONT.bold },
  roleSub: { ...KARELA.text.caption, color: C.textSecondary, marginTop: 1 },
  stamina: { ...KARELA.text.statSm, fontSize: 18, color: C.textPrimary },
  staminaPct: { ...KARELA.text.caption, color: C.textMuted },

  /* ---------- Report button ---------- */
  fabWrap: {
    position: "absolute",
    left: SP.lg,
    bottom: 150,
    zIndex: 50,
    overflow: "visible",
  },
  fab: {
    flexDirection: "row",
    alignItems: "center",
    gap: SP.sm,
    height: 48,
    paddingHorizontal: SP.lg,
  },
  fabCivic: { borderColor: "rgba(255,159,28,0.45)" },
  fabText: { ...KARELA.text.headline, fontSize: 16, color: C.civic },
  fabTextMuted: { color: C.textMuted },
  fabBadge: {
    position: "absolute",
    top: -6,
    right: -6,
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 6,
    backgroundColor: C.civic,
    borderWidth: 2,
    borderColor: KARELA.color.bg,
  },
  fabBadgeText: {
    color: C.onBright,
    fontSize: KARELA.size.caption,
    lineHeight: 14,
    fontFamily: FONT.black,
    includeFontPadding: false, // Android adds padding that pushed the digit out
    textAlignVertical: "center",
  },

  /* ---------- Sheet ---------- */
  sheetSub: { ...KARELA.text.body, fontSize: 14, lineHeight: 19, color: C.textSecondary, marginBottom: SP.lg },
  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: SP.md },
  tileWrap: { width: (width - SP.xl * 2 - SP.md) / 2 },
  tile: { padding: SP.lg, alignItems: "flex-start", gap: SP.md, minHeight: 112 },
  categoryIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderCurve: "continuous",
    backgroundColor: C.civicTint,
    justifyContent: "center",
    alignItems: "center",
  },
  categoryLabel: { ...KARELA.text.callout, fontSize: 14, color: C.textPrimary },
  submittingRow: { marginTop: SP.xl, alignItems: "center", gap: SP.sm },
  submittingText: { ...KARELA.text.callout, color: C.textSecondary },
});
