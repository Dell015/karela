import {
  getLocalSettings,
  MAX_PRIVACY_ZONES,
  PRIVACY_ZONE_RADIUS_M,
  updateLocalSettings,
} from "@/services/localSettings";
import { isInPrivacyZone } from "@/services/privacyZones";
import type { SavedPlace } from "@/services/savedPlaces";
import { Alert } from "react-native";

/**
 * After saving Home: offer, once, to also make it a Privacy Zone, so runs that
 * start at your door don't save the route there. Never adds one without a yes.
 */
export const offerHomeZone = async (place: SavedPlace) => {
  if (place.kind !== "home") return;
  const { privacyZones } = await getLocalSettings();
  if (isInPrivacyZone(place, privacyZones) || privacyZones.length >= MAX_PRIVACY_ZONES) return;
  Alert.alert(
    "Hide your route near Home?",
    `A Privacy Zone keeps your route from being saved within ${PRIVACY_ZONE_RADIUS_M} m of Home, even on this phone. Your distance and XP still count.`,
    [
      { text: "Not now", style: "cancel" },
      {
        text: "Add Privacy Zone",
        onPress: () =>
          updateLocalSettings({
            privacyZones: [
              ...privacyZones,
              { id: `${Date.now()}`, name: place.name, latitude: place.latitude, longitude: place.longitude },
            ],
          }).catch(() => Alert.alert("Zone not added", "Try again from Settings, Privacy Zones.")),
      },
    ],
  );
};
