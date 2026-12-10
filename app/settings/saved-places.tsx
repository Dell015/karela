import { offerHomeZone } from "@/components/places/offerHomeZone";
import { Button, Chip, IconButton } from "@/components/ui/Button";
import { Screen } from "@/components/ui/Screen";
import { Field, sheet } from "@/components/ui/Sheet";
import { useAuth } from "@/context/AuthContext";
import { PermissionManager } from "@/services/PermissionsManager";
import {
  addSavedPlace,
  MAX_SAVED_PLACES,
  PLACE_ICON,
  PLACE_PRESETS,
  removeSavedPlace,
  renameSavedPlace,
  useSavedPlaces,
  type SavedPlace,
} from "@/services/savedPlaces";
import { KARELA } from "@/styles/designSystem";
import { Ionicons } from "@expo/vector-icons";
import * as Location from "expo-location";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import { Alert, ScrollView, StyleSheet, Text, View } from "react-native";

/** A fix worse than this could put the place on the wrong street. */
const MAX_ACCURACY_M = 50;

export default function SavedPlacesScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const places = useSavedPlaces(user?.uid);
  const full = places.length >= MAX_SAVED_PLACES;

  const [name, setName] = useState("");
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);

  const addHere = async () => {
    if (!user) return;
    if (!name.trim()) return setError("Give the place a name first, like Home.");
    setError(null);
    setAdding(true);
    try {
      const allowed = await PermissionManager.checkLocationStatus();
      if (!allowed) {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== "granted") {
          PermissionManager.showDeniedAlert();
          return;
        }
      }
      const fix = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      const acc = fix.coords.accuracy ?? Infinity;
      if (acc > MAX_ACCURACY_M) {
        setError(`Your location is only accurate to about ${Math.round(acc)} m right now. Step outside or wait a moment, then try again.`);
        return;
      }
      const place = await addSavedPlace(user.uid, name, fix.coords);
      setName("");
      await offerHomeZone(place);
    } catch (e: any) {
      setError(e?.message || "Couldn't get your location. Check that location is on, then try again.");
    } finally {
      setAdding(false);
    }
  };

  const saveRename = async () => {
    if (!user || !renaming) return;
    try {
      await renameSavedPlace(user.uid, renaming.id, renaming.name);
      setRenaming(null);
    } catch (e: any) {
      Alert.alert("Not renamed", e?.message || "Try again.");
    }
  };

  const remove = (p: SavedPlace) => {
    if (!user) return;
    Alert.alert(`Remove ${p.name}?`, "It won't show as a quick flag on the run screen any more.", [
      { text: "Cancel", style: "cancel" },
      { text: "Remove", style: "destructive", onPress: () => removeSavedPlace(user.uid, p.id) },
    ]);
  };

  return (
    <Screen variant="calm" glow={false}>
      <View style={styles.header}>
        <IconButton icon="chevron-back" label="Back" onPress={() => router.back()} />
        <Text style={styles.headerTitle}>Saved places</Text>
        <View style={{ width: KARELA.tap }} />
      </View>

      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <Text style={styles.lead}>
          Places you often run to or from. On the run screen, tap one to add it as a flag on your route.
        </Text>
        <Text style={styles.small}>Saved only on this phone. Karela&apos;s servers never learn where they are.</Text>

        <Text style={styles.sectionTitle} accessibilityRole="header">
          Your places ({places.length} of {MAX_SAVED_PLACES})
        </Text>
        {places.length === 0 ? (
          <Text style={styles.empty}>No places yet. Add one below, or save a spot while placing a flag on the run screen.</Text>
        ) : (
          <View style={styles.list}>
            {places.map((p, i) => (
              <View key={p.id} style={[styles.row, i === places.length - 1 && { borderBottomWidth: 0 }]}>
                <Ionicons name={PLACE_ICON[p.kind]} size={20} color={KARELA.color.gold} />
                {renaming?.id === p.id ? (
                  <Field
                    label="Name"
                    value={renaming.name}
                    onChangeText={(t) => setRenaming({ id: p.id, name: t })}
                    onSubmitEditing={saveRename}
                    autoFocus
                    maxLength={30}
                    wrapStyle={{ flex: 1, marginTop: 0 }}
                  />
                ) : (
                  <Text style={styles.name}>{p.name}</Text>
                )}
                {renaming?.id === p.id ? (
                  <IconButton icon="checkmark" label="Save name" tone="plain" onPress={saveRename} />
                ) : (
                  <IconButton icon="create-outline" label={`Rename ${p.name}`} tone="plain" onPress={() => setRenaming({ id: p.id, name: p.name })} />
                )}
                <IconButton
                  icon="trash-outline"
                  label={`Remove ${p.name}`}
                  tone="plain"
                  iconColor={KARELA.color.danger}
                  onPress={() => remove(p)}
                />
              </View>
            ))}
          </View>
        )}

        <Text style={styles.sectionTitle} accessibilityRole="header">
          Add where you are now
        </Text>
        {full ? (
          <Text style={styles.empty}>You have {MAX_SAVED_PLACES} places, the most Karela keeps. Remove one to add another.</Text>
        ) : (
          <>
            <Field label="Name" value={name} onChangeText={setName} placeholder="Home" maxLength={30} />
            <View style={styles.ideas}>
              {PLACE_PRESETS.map((n) => (
                <Chip key={n.name} label={n.name} selected={name === n.name} onPress={() => setName(n.name)} />
              ))}
            </View>
            {error && (
              <Text style={sheet.error} accessibilityLiveRegion="polite">
                {error}
              </Text>
            )}
            <Button
              label="Save my current location"
              icon="locate-outline"
              onPress={addHere}
              loading={adding}
              block
              style={{ marginTop: KARELA.space.xl }}
            />
          </>
        )}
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
  lead: { color: KARELA.color.textPrimary, fontSize: KARELA.size.body, fontFamily: KARELA.font.medium, lineHeight: 22 },
  small: {
    color: KARELA.color.textMuted,
    fontSize: KARELA.size.label,
    fontFamily: KARELA.font.regular,
    lineHeight: 18,
    marginTop: KARELA.space.sm,
  },
  sectionTitle: {
    color: KARELA.color.textMuted,
    fontSize: KARELA.size.label,
    fontFamily: KARELA.font.bold,
    marginTop: KARELA.space.xxl,
    marginBottom: KARELA.space.sm,
  },
  empty: { color: KARELA.color.textSecondary, fontSize: KARELA.size.body, fontFamily: KARELA.font.regular, lineHeight: 22 },
  list: {
    backgroundColor: KARELA.glass.fill,
    borderRadius: KARELA.corner.card,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: KARELA.glass.edge,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: KARELA.space.sm,
    paddingLeft: KARELA.space.lg,
    paddingRight: KARELA.space.xs,
    minHeight: 56,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: KARELA.glass.edge,
  },
  name: { flex: 1, color: KARELA.color.textPrimary, fontSize: KARELA.size.body, fontFamily: KARELA.font.bold },
  ideas: { flexDirection: "row", flexWrap: "wrap", gap: KARELA.space.sm, marginTop: KARELA.space.md },
});
