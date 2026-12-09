import { CleanupsTab } from "@/components/guild/CleanupsTab";
import { GuildTab } from "@/components/guild/GuildTab";
import { g } from "@/components/guild/shared";
import { SquadTab } from "@/components/guild/SquadTab";
import { TerritoryTab } from "@/components/guild/TerritoryTab";
import { DOCK_SPACE } from "@/components/DynamicDock";
import { Button, Card, Screen, Segmented, Skeleton } from "@/components/ui";
import { useAuth } from "@/context/AuthContext";
import { refreshBuffs } from "@/services/buffs";
import { getMyGuild, GuildState } from "@/services/guilds";
import { errorMessage } from "@/services/rpc";
import { getMySquad, SquadState } from "@/services/squads";
import { getTerritories, TerritoryState } from "@/services/territory";
import { KARELA } from "@/styles/designSystem";
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { RefreshControl, ScrollView, StatusBar, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

type Tab = "squad" | "guild" | "territory" | "cleanups";
const TABS: { key: Tab; label: string }[] = [
  { key: "squad", label: "Squad" },
  { key: "guild", label: "Guild" },
  { key: "territory", label: "Territory" },
  { key: "cleanups", label: "Cleanups" },
];

/**
 * Squads, guilds and landmark territory (aboutkarela.md "Squads", "Guilds",
 * "Territory Quest Specification"). All rules run on the server
 * (supabase/11_squads.sql to 13_territory.sql).
 */
export default function GuildsScreen() {
  const { reloadProfile } = useAuth();
  const [tab, setTab] = useState<Tab>("squad");
  const [squad, setSquad] = useState<SquadState | null>(null);
  const [guild, setGuild] = useState<GuildState | null>(null);
  const [territory, setTerritory] = useState<TerritoryState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const insets = useSafeAreaInsets();

  const load = useCallback(async () => {
    try {
      const [s, gu, t] = await Promise.all([getMySquad(), getMyGuild(), getTerritories()]);
      setSquad(s);
      setGuild(gu);
      setTerritory(t);
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([load(), reloadProfile()]);
    setRefreshing(false);
  };

  // A squad change can change the guild too (and the reverse), so reload both.
  const onSquadChange = (s: SquadState) => {
    setSquad(s);
    getMyGuild().then(setGuild).catch(() => {});
    refreshBuffs();
    reloadProfile();
  };
  const onGuildChange = (gu: GuildState) => {
    setGuild(gu);
    getMySquad().then(setSquad).catch(() => {});
    getTerritories().then(setTerritory).catch(() => {});
    refreshBuffs();
  };

  const ready = squad && guild && territory;

  return (
    <Screen>
      <StatusBar barStyle="light-content" />
      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingTop: insets.top + KARELA.space.md }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={KARELA.color.brand} />}
      >
        <Text style={styles.title} accessibilityRole="header">
          Squad
        </Text>
        <Segmented options={TABS} value={tab} onChange={setTab} />

        <View style={{ height: KARELA.space.lg }} />
        {error && (
          <Card style={{ gap: KARELA.space.md, alignItems: "flex-start" }}>
            <Text style={g.body}>{error}</Text>
            <Button label="Try again" variant="secondary" size="sm" onPress={load} />
          </Card>
        )}
        {!ready && !error && (
          <View style={{ gap: KARELA.space.md }}>
            <Skeleton height={140} radius={KARELA.corner.hero} />
            <Skeleton height={64} radius={KARELA.corner.card} />
            <Skeleton height={180} radius={KARELA.corner.card} />
          </View>
        )}
        {ready && tab === "squad" && <SquadTab state={squad} onChange={onSquadChange} />}
        {ready && tab === "guild" && <GuildTab state={guild} onChange={onGuildChange} goToSquad={() => setTab("squad")} />}
        {ready && tab === "territory" && <TerritoryTab state={territory} />}
        {ready && tab === "cleanups" && <CleanupsTab squad={squad} />}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { ...KARELA.text.largeTitle, color: KARELA.color.textPrimary, marginBottom: KARELA.space.lg },
  scroll: { paddingHorizontal: KARELA.space.xl, paddingBottom: DOCK_SPACE },
});
