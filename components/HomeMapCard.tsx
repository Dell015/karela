import { Card, PressableScale } from "@/components/ui";
import { Glass } from "@/components/ui/Glass";
import { WeatherTier } from "@/services/weatherSafety";
import { KARELA } from "@/styles/designSystem";
import { ghostMapStyle } from "@/styles/ghostMapStyle";
import { Ionicons } from "@expo/vector-icons";
import React from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import MapView, { Marker } from "react-native-maps";

type IconName = keyof typeof Ionicons.glyphMap;

/** OpenWeatherMap icon code ("10d") to an Ionicons glyph. */
const weatherIcon = (code: string): IconName => {
  const night = code.endsWith("n");
  switch (code.slice(0, 2)) {
    case "01":
      return night ? "moon-outline" : "sunny-outline";
    case "02":
      return night ? "cloudy-night-outline" : "partly-sunny-outline";
    case "03":
    case "04":
      return "cloud-outline";
    case "09":
    case "10":
      return "rainy-outline";
    case "11":
      return "thunderstorm-outline";
    case "13":
      return "snow-outline";
    default:
      return "cloudy-outline";
  }
};

export interface HomeWeather {
  status: "loading" | "ok" | "unavailable";
  temp: string | number;
  desc: string;
  city: string;
  icon: string;
  tier: WeatherTier | null;
}

/**
 * Home's map: where you are right now, with the current weather there in a
 * glass chip. The map itself doesn't scroll (Home scrolls); tapping it opens
 * the full Run map. In bad weather the chip turns coral, matching the
 * Bayanihan tier, and never suggests running.
 */
export const HomeMapCard = ({
  location,
  weather,
  onPress,
}: {
  location: { latitude: number; longitude: number } | null;
  weather: HomeWeather;
  onPress: () => void;
}) => {
  const storm = weather.status === "ok" && weather.tier !== null && weather.tier >= 1;
  const desc = weather.desc ? weather.desc.charAt(0).toUpperCase() + weather.desc.slice(1) : "";
  const a11y =
    weather.status === "ok"
      ? `Map of where you are. ${desc}, ${weather.temp} degrees in ${weather.city}. Opens the run map.`
      : "Map of where you are. Opens the run map.";

  return (
    <PressableScale kind="card" onPress={onPress} accessibilityRole="button" accessibilityLabel={a11y}>
      <Card style={styles.card}>
        <View style={styles.mapWrap} pointerEvents="none">
          {location ? (
            <MapView
              // Apple Maps' own dark mode on iOS; Google + Karela's style on Android
              // (Google Maps needs extra native setup on iOS and is blank in Expo Go).
              provider={Platform.OS === "android" ? "google" : undefined}
              // Android: a still picture of the map, not a live one. Home only
              // shows where you are, and this is much lighter (QA M2).
              liteMode={Platform.OS === "android"}
              userInterfaceStyle="dark"
              customMapStyle={ghostMapStyle}
              style={StyleSheet.absoluteFill}
              // Lite mode can't draw the blue dot, so Android gets a marker.
              showsUserLocation={Platform.OS !== "android"}
              showsCompass={false}
              tintColor={KARELA.color.brand}
              scrollEnabled={false}
              zoomEnabled={false}
              rotateEnabled={false}
              pitchEnabled={false}
              toolbarEnabled={false}
              region={{
                latitude: location.latitude,
                longitude: location.longitude,
                latitudeDelta: 0.008,
                longitudeDelta: 0.008,
              }}
            >
              {Platform.OS === "android" && (
                <Marker coordinate={location} anchor={{ x: 0.5, y: 0.5 }} tracksViewChanges={false}>
                  <View style={styles.youDot} />
                </Marker>
              )}
            </MapView>
          ) : (
            <View style={styles.finding}>
              <Ionicons name="locate-outline" size={22} color={KARELA.color.textMuted} />
              <Text style={styles.findingText}>Finding where you are…</Text>
            </View>
          )}
        </View>

        {/* Weather chip over the map */}
        <View style={styles.chipWrap} pointerEvents="none">
          <Glass live radius={KARELA.corner.pill} style={[styles.chip, storm && styles.chipStorm]}>
            {weather.status === "ok" ? (
              <>
                <Ionicons name={weatherIcon(weather.icon)} size={18} color={storm ? KARELA.color.danger : KARELA.color.gold} />
                <Text style={styles.temp}>{weather.temp}°</Text>
                <Text style={styles.desc} numberOfLines={1}>
                  {desc}, {weather.city}
                </Text>
              </>
            ) : (
              <Text style={styles.desc}>{weather.status === "loading" ? "Checking the weather…" : "Weather unavailable"}</Text>
            )}
          </Glass>
        </View>
      </Card>
    </PressableScale>
  );
};

const MAP_H = 180;

const styles = StyleSheet.create({
  card: { padding: 0, marginBottom: KARELA.space.lg, overflow: "hidden" },
  mapWrap: {
    height: MAP_H,
    borderRadius: KARELA.corner.card,
    borderCurve: "continuous",
    overflow: "hidden",
    backgroundColor: KARELA.color.surface,
  },
  finding: { flex: 1, alignItems: "center", justifyContent: "center", gap: 6 },
  findingText: { ...KARELA.text.callout, color: KARELA.color.textMuted },
  chipWrap: { position: "absolute", left: 12, right: 12, top: 12, flexDirection: "row" },
  chip: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, height: 36, maxWidth: "100%" },
  chipStorm: { borderColor: "rgba(255,77,109,0.5)" },
  temp: { ...KARELA.text.headline, fontSize: 16, color: KARELA.color.textPrimary },
  desc: { ...KARELA.text.callout, fontSize: 13, color: KARELA.color.textSecondary, flexShrink: 1 },
  youDot: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: KARELA.color.brand,
    borderWidth: 3,
    borderColor: KARELA.color.textPrimary,
  },
});
