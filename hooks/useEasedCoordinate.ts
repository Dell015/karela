import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "react-native-reanimated";
import { CoordEaser, type LatLng } from "@/services/tracker/coordEaser";

export { CoordEaser };

const FRAME_MS = 33; // about 30 updates a second: smooth, and light on low-end phones

/**
 * The shown position for a marker. Only the component that calls this
 * re-renders while it glides, never the whole run screen. With Reduce
 * Motion on, it jumps straight to each new position.
 */
export function useEasedCoordinate(target: LatLng | null): LatLng | null {
  const reduceMotion = useReducedMotion();
  const easer = useRef(new CoordEaser());
  const [shown, setShown] = useState<LatLng | null>(target);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const lat = target?.latitude;
  const lon = target?.longitude;
  useEffect(() => {
    if (lat == null || lon == null) return;
    const now = Date.now();
    easer.current.setTarget({ latitude: lat, longitude: lon }, now, reduceMotion);
    if (reduceMotion) return; // shown below without easing
    if (timer.current) return; // already gliding: it picks up the new target
    timer.current = setInterval(() => {
      const t = Date.now();
      const v = easer.current.valueAt(t);
      if (v) setShown(v);
      if (!easer.current.moving(t) && timer.current) {
        clearInterval(timer.current);
        timer.current = null;
      }
    }, FRAME_MS);
  }, [lat, lon, reduceMotion]);

  useEffect(
    () => () => {
      if (timer.current) clearInterval(timer.current);
    },
    [],
  );

  if (!target) return null;
  if (reduceMotion) return target;
  return shown ?? target;
}
