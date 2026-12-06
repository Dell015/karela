import * as Location from "expo-location";
import { useEffect, useState } from "react";

/**
 * Where the user roughly is, for Home's map, weather and nearby reports
 * (QA M-3). One reading, not a live GPS stream: the last known position
 * straight away, then one "balanced" fix (Wi-Fi and cell, little battery).
 * Read again when the screen comes back into focus, at most every 2 minutes.
 * It never asks for permission; onboarding and the run screen do that.
 */
export const useApproxLocation = (active: boolean) => {
  const [location, setLocation] = useState<{ latitude: number; longitude: number } | null>(null);
  const [readAt, setReadAt] = useState(0);

  useEffect(() => {
    if (!active || Date.now() - readAt < 2 * 60 * 1000) return;
    let cancelled = false;
    (async () => {
      try {
        if ((await Location.getForegroundPermissionsAsync()).status !== "granted") return;
        const last = await Location.getLastKnownPositionAsync({ maxAge: 10 * 60 * 1000 });
        if (last && !cancelled) setLocation({ latitude: last.coords.latitude, longitude: last.coords.longitude });
        const now = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        if (!cancelled) {
          setLocation({ latitude: now.coords.latitude, longitude: now.coords.longitude });
          setReadAt(Date.now());
        }
      } catch (e) {
        console.warn("Approximate location unavailable:", e);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [active, readAt]);

  return location;
};
