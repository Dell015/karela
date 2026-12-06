import AniView from "@/components/AniModel";
import { DOCK_SPACE } from "@/components/DynamicDock";
import { PlayerCard } from "@/components/PlayerCard";
import { HomeMapCard } from "@/components/HomeMapCard";
import { TodayCard } from "@/components/TodayCard";
import {
  Button,
  Card,
  EmptyState,
  ListGroup,
  ListRow,
  PressableScale,
  ProgressBar,
  Screen,
  SectionHeader,
  Tag,
} from "@/components/ui";
import { Avatar } from "@/components/ui/Avatar";
import { useAuth } from "@/context/AuthContext";
import { useApproxLocation } from "@/hooks/useApproxLocation";
import { useBuffs } from "@/services/buffs";
import { dayKey } from "@/services/calendarData";
import { subscribeToMissions } from "@/services/database/supabase/missions";
import { getNearbyNodes } from "@/services/engines/CivicEngine";
import { QuestEngine } from "@/services/engines/QuestEngine";
import { getEffectiveStreak, isStreakAtRisk } from "@/services/streakService";
import { getWeatherLine, getWeatherTier, heatIndexC, WeatherTier } from "@/services/weatherSafety";
import { KARELA } from "@/styles/designSystem";
import { router, useIsFocused } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StatusBar, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

export default function Dashboard() {
  const { profile, loading } = useAuth();
  const buffs = useBuffs();

  const insets = useSafeAreaInsets();
  // Location only for counting nearby reports that need a check.

  const currentXP = Number(profile?.stats?.xp || 0);
  const currentLevel = Number(profile?.stats?.level || 1);
  const currentStreak = getEffectiveStreak(profile?.stats);
  const lastActive = profile?.stats?.last_active_date;
  const ranToday = !!lastActive && dayKey(new Date(lastActive)) === dayKey(new Date());
  const [currentAniAction, setCurrentAniAction] = useState(
    "Female_rig|female_IDLE",
  );
  const [activeMissions, setActiveMissions] = useState<any[]>([]);

  const isFocused = useIsFocused();
  // A single balanced reading, not navigation-grade GPS (QA M-3).
  const currentLocation = useApproxLocation(isFocused);

  // Nearby reports that need someone, for the Today card. Fetched once per
  // visit to this screen, not on every GPS fix (prepaid data).
  const [needsCheckCount, setNeedsCheckCount] = useState(0);
  const nodesFetched = useRef(false);
  useEffect(() => {
    if (!isFocused) {
      nodesFetched.current = false;
      return;
    }
    if (nodesFetched.current || !currentLocation?.latitude) return;
    nodesFetched.current = true;
    getNearbyNodes(currentLocation.latitude, currentLocation.longitude, 500).then((nodes) =>
      setNeedsCheckCount(nodes.filter((n) => n.status === "pending" || n.status === "aging").length),
    );
  }, [isFocused, currentLocation?.latitude, currentLocation?.longitude]);


  const [weather, setWeather] = useState<{
    temp: string | number;
    desc: string;
    city: string;
    icon: string;
    tier: WeatherTier | null; // null until real weather has loaded
    /** PAGASA heat index (°C), from temperature and humidity. */
    heat?: number | null;
    status: "loading" | "ok" | "unavailable";
  }>({
    temp: "--",
    desc: "Loading...",
    city: "Unknown",
    icon: "01d",
    tier: null,
    // Without a key there is nothing to load, so say so instead of "Checking..." forever.
    status: process.env.EXPO_PUBLIC_WEATHER_API_KEY ? "loading" : "unavailable",
  });

  // Weather where the user is. Until GPS answers, Tuguegarao (the pilot city).
  // Coordinates are rounded to 2 decimals (about 1 km) before they leave the
  // phone: enough for weather, not enough to pinpoint a home.
  const TUGUEGARAO = { lat: 17.6132, lon: 121.727 };
  const weatherAt = useRef(0);
  const weatherFromGps = useRef(false);
  const fetchWeather = async (where: { lat: number; lon: number }, fromGps: boolean) => {
    const API_KEY = process.env.EXPO_PUBLIC_WEATHER_API_KEY;
    if (!API_KEY) {
      console.warn("Weather: EXPO_PUBLIC_WEATHER_API_KEY is not set");
      setWeather((prev) => ({ ...prev, status: "unavailable" }));
      return;
    }
    try {
      const lat = where.lat.toFixed(2);
      const lon = where.lon.toFixed(2);
      const url = `https://api.openweathermap.org/data/2.5/weather?lat=${lat}&lon=${lon}&units=metric&appid=${API_KEY}`;
      const response = await fetch(url);
      const data = await response.json();
      if (Number(data.cod) === 200 && data.main) {
        weatherAt.current = Date.now();
        weatherFromGps.current = fromGps;
        setWeather({
          temp: Math.round(data.main.temp),
          desc: data.weather[0].description,
          city: data.name || (fromGps ? "your area" : "Tuguegarao"),
          icon: data.weather[0].icon,
          tier: getWeatherTier(data),
          heat: heatIndexC(data.main.temp, data.main.humidity, data.main.feels_like),
          status: "ok",
        });
      } else {
        // 401 means the key is wrong or not active yet (new keys take a while).
        console.warn("Weather:", data.cod, data.message);
        setWeather((prev) => ({ ...prev, status: "unavailable" }));
      }
    } catch (error) {
      console.warn("Weather fetch failed:", error);
      setWeather((prev) => ({ ...prev, status: "unavailable" }));
    }
  };

  // Load when Home is shown, again when GPS first answers, and again if the
  // last reading is over 30 minutes old.
  const hasFix = !!currentLocation?.latitude;
  useEffect(() => {
    if (!isFocused) return;
    const stale = Date.now() - weatherAt.current > 30 * 60 * 1000;
    const upgrade = hasFix && !weatherFromGps.current;
    if (!stale && !upgrade) return;
    if (hasFix) fetchWeather({ lat: currentLocation!.latitude, lon: currentLocation!.longitude }, true);
    else fetchWeather(TUGUEGARAO, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFocused, hasFix]);

  useEffect(() => {
    if (!profile?.uid) return;

    // Realtime subscription to active daily solo missions
    const unsubscribe = subscribeToMissions(
      profile.uid,
      { status: "active", category: "solo", frequency: "daily" },
      (rows) => {
        const fetchedMissions = rows.slice(0, 5).map((data) => {
          const prog =
            data.target_value > 0 ? data.current_value / data.target_value : 0;
          return {
            id: data.id,
            mission: data.title || "Quest",
            progress: Math.min(prog, 1.0),
            xp: data.xp_reward || 0,
            frequency: data.frequency,
          };
        });
        setActiveMissions(fetchedMissions);
      },
    );

    return () => unsubscribe();
  }, [profile?.uid]);

  // Track whether we've already attempted quest gen this session to avoid retry loops
  const questGenAttempted = useRef(false);

  useEffect(() => {
    const triggerDailyReset = async () => {
      // 1. Guard: Don't run if still loading or data is missing
      if (loading || !profile?.uid || !profile?.stats) return;

      // Same local-day key QuestEngine saves in last_daily_reset (not the UTC date,
      // which is still "yesterday" in the Philippines until 8 AM).
      const today = dayKey(new Date());
      const lastDaily = profile.stats.last_daily_reset;

      // Already done today OR already attempted this session — skip entirely
      if (lastDaily === today || questGenAttempted.current) return;

      questGenAttempted.current = true; // Mark as attempted (even if it fails)
      console.log("Dashboard: New day detected. Initializing Quest Engine...");

      try {
        const result = await QuestEngine.generateQuests({
          userId: profile.uid,
          stats: profile.stats,
          decayModel: null, // TODO: Load from GhostModelManager when available
          runHistory: [],
        });

        if (result.errors.length > 0) {
          console.warn("Quest Engine errors:", result.errors);
        }
        if (result.generated.length > 0) {
          console.log("Quest Engine generated:", result.generated);
        }
      } catch (error) {
        console.error("Quest Engine Error:", error);
      }
    };

    if (isFocused && !loading) {
      triggerDailyReset();
    }
  }, [isFocused, profile, loading]); // Added profile and loading for better sync

  const firstName = (profile?.displayName || "Strider").split(" ")[0];
  const today = new Date().toLocaleDateString("en-PH", { weekday: "long", month: "long", day: "numeric" });
  const shown = activeMissions.slice(0, 3);

  return (
    <Screen>
      <StatusBar barStyle="light-content" />
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.content, { paddingTop: insets.top + KARELA.space.md }]}
      >
        {/* Header: date, greeting, avatar (opens You) */}
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <Text style={styles.date}>{today}</Text>
            <Text style={styles.hello} accessibilityRole="header" numberOfLines={1}>
              Hi, {firstName}
            </Text>
          </View>
          <PressableScale
            kind="icon"
            onPress={() => router.push("/drawer/profile")}
            accessibilityRole="button"
            accessibilityLabel="You"
          >
            <Avatar uri={profile?.profilePicture} name={profile?.displayName} size={44} frame={buffs.frame} />
          </PressableScale>
        </View>

        <PlayerCard
          level={currentLevel}
          xp={currentXP}
          streak={currentStreak}
          streakAtRisk={isStreakAtRisk(profile?.stats)}
          gems={Number(profile?.stats?.gems || 0)}
          freezes={Number(profile?.stats?.streak_freeze_count || 0)}
          onPress={() => router.push("/progress")}
          onGemsPress={() => router.push("/shop")}
        />

        <HomeMapCard
          location={hasFix ? { latitude: currentLocation!.latitude, longitude: currentLocation!.longitude } : null}
          weather={weather}
          onPress={() => router.push("/run")}
        />

        <TodayCard
          streak={currentStreak}
          ranToday={ranToday}
          weatherTier={weather.status === "ok" ? weather.tier : null}
          city={weather.city}
          needsCheckCount={needsCheckCount}
          onStartRun={() => router.push("/run")}
          onOpenCalendar={() => router.push("/calendar")}
          onOpenMap={() => router.push("/run")}
        />

        {/* Ani: tap her to wave; the weather line is her advice for today */}
        <Card style={styles.aniCard}>
          <View style={styles.aniRow}>
            <Pressable
              style={styles.aniStage}
              onPress={() => setCurrentAniAction("Female_rig|female_WAVE")}
              accessibilityRole="button"
              accessibilityLabel="Ani. Tap to make her wave."
            >
              <AniView action={currentAniAction} active={isFocused} />
            </Pressable>
            <View style={styles.aniText}>
              <Text style={styles.aniName}>Ani</Text>
              <Text style={styles.aniLine}>{getWeatherLine(weather)}</Text>
              <View style={styles.aniButtons}>
                <Button label="Chat with Ani" variant="secondary" size="sm" onPress={() => router.push("/ai_coach")} />
                <Button label="Customize" variant="link" size="sm" onPress={() => router.push("/homepage/CustomizeAni")} />
              </View>
            </View>
          </View>
        </Card>

        {/* Today's quests: up to three, the rest live in Quests */}
        <SectionHeader
          title="Today's quests"
          action={<Button label="See all" variant="link" size="sm" onPress={() => router.push("/drawer/quests")} />}
          style={styles.section}
        />
        {shown.length > 0 ? (
          <Card style={styles.questCard}>
            {shown.map((q, i) => {
              const done = q.progress >= 1;
              return (
                <PressableScale
                  key={q.id}
                  kind="card"
                  onPress={() => router.push("/drawer/quests")}
                  accessibilityRole="button"
                  accessibilityLabel={`${q.mission}. ${done ? "Ready to claim" : `${Math.round(q.progress * 100)} percent`}. ${q.xp} XP.`}
                  style={[styles.questRow, i > 0 && styles.questRowSep]}
                >
                  <View style={styles.questTop}>
                    <Text style={styles.questTitle} numberOfLines={2}>
                      {q.mission}
                    </Text>
                    <Tag label={done ? "Claim" : `+${q.xp} XP`} tone={done ? "brand" : "reward"} />
                  </View>
                  <ProgressBar value={q.progress} height={6} style={{ marginTop: 10 }} />
                </PressableScale>
              );
            })}
          </Card>
        ) : (
          <Card>
            <EmptyState
              icon="trophy-outline"
              title="No quests yet"
              body="New quests arrive each day. Check Quests for the week's."
              action="Open Quests"
              onAction={() => router.push("/drawer/quests")}
              style={{ paddingVertical: KARELA.space.lg }}
            />
          </Card>
        )}

        {/* Indoor workout: gym, treadmill, home (app/indoor.tsx) */}
        <View style={styles.section}>
          <ListGroup>
            <ListRow icon="barbell-outline" tint={KARELA.color.aqua} label="Indoor workout" onPress={() => router.push("/indoor")} />
          </ListGroup>
        </View>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: KARELA.space.xl, paddingBottom: DOCK_SPACE },
  header: { flexDirection: "row", alignItems: "center", gap: KARELA.space.md, marginBottom: KARELA.space.lg },
  date: { ...KARELA.text.callout, color: KARELA.color.textMuted },
  hello: { ...KARELA.text.largeTitle, color: KARELA.color.textPrimary, marginTop: 2 },
  aniCard: { padding: 14 },
  aniRow: { flexDirection: "row", gap: KARELA.space.md, alignItems: "center" },
  aniStage: { width: 104, height: 140, borderRadius: KARELA.corner.control, overflow: "hidden" },
  aniText: { flex: 1 },
  aniName: { ...KARELA.text.headline, color: KARELA.color.textPrimary },
  aniLine: { ...KARELA.text.body, fontSize: 14, lineHeight: 19, color: KARELA.color.textSecondary, marginTop: 4 },
  aniButtons: { flexDirection: "row", alignItems: "center", gap: KARELA.space.md, marginTop: KARELA.space.md, flexWrap: "wrap" },
  section: { marginTop: KARELA.space.xl },
  questCard: { paddingVertical: 4, paddingHorizontal: 0 },
  questRow: { paddingVertical: 14, paddingHorizontal: 18 },
  questRowSep: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: KARELA.glass.edge },
  questTop: { flexDirection: "row", alignItems: "flex-start", gap: KARELA.space.md },
  questTitle: { ...KARELA.text.headline, fontSize: 16, color: KARELA.color.textPrimary, flex: 1 },
});
