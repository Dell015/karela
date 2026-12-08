import { 
  MapCoordinate, 
  getMultiPointRoute, 
  snapToRoad 
} from "@/services/tracker/routingService";
import { useEffect, useRef, useState } from "react";
import MapView from "react-native-maps";

// --- PH GPS DRIFT OPTIMIZATION ---
// ~100 meters tolerance for shortcuts and drift
const OFF_TRACK_THRESHOLD = 0.001; 
// ~20-25 meters for "popping" a flag (Accounts for signal bouncing off buildings)
const CHECKPOINT_PROXIMITY = 0.00025;
const COMPLETION_THRESHOLD = 0.00015;

export interface Checkpoint extends MapCoordinate {
  id: string;
  isReached: boolean;
}

export const useRouteBuilder = (mapRef: React.RefObject<MapView | null>) => {
  const [checkpoints, setCheckpoints] = useState<Checkpoint[]>([]);
  const [questPath, setQuestPath] = useState<MapCoordinate[]>([]);
  const [plannedPath, setPlannedPath] = useState<MapCoordinate[]>([]);
  const routeStartRef = useRef<MapCoordinate | null>(null);
  const [questRewards, setQuestRewards] = useState<{ coins: number; xp: number } | null>(null);

  const [isDragging, setIsDragging] = useState(false);
  const [isOverTrash, setIsOverTrash] = useState(false);
  const [totalDistance, setTotalDistance] = useState<number>(0);

  // Live mirror of `checkpoints`, so async handlers can read the current value
  // instead of the one captured when they started.
  const checkpointsRef = useRef<Checkpoint[]>(checkpoints);
  useEffect(() => {
    checkpointsRef.current = checkpoints;
  }, [checkpoints]);

  // Monotonic token so a slow routing response cannot overwrite a newer one.
  const routeReqRef = useRef(0);

  /**
   * Real-time path & checkpoint logic
   * Triggered by MapScreen whenever currentLocation changes during a race.
   */
  const updateRemainingPath = (userLoc: MapCoordinate) => {
    // 1. UPDATE CHECKPOINTS (THE "POP" LOGIC)
    setCheckpoints((current) => {
      let hasChanged = false;
      const updated = current.map((cp) => {
        if (cp.isReached) return cp;

        const latDiff = Math.abs(cp.latitude - userLoc.latitude);
        const lonDiff = Math.abs(cp.longitude - userLoc.longitude);

        // Check if user is within the proximity of the flag
        if (latDiff < CHECKPOINT_PROXIMITY && lonDiff < CHECKPOINT_PROXIMITY) {
          hasChanged = true;
          console.log(`[QuestEngine] Popped Checkpoint: ${cp.id}`);
          return { ...cp, isReached: true };
        }
        return cp;
      });
      if (hasChanged) checkpointsRef.current = updated;
      return hasChanged ? updated : current;
    });

    // 2. UPDATE QUEST PATH (THE "EATING" LOGIC)
    setQuestPath((currentPath) => {
      if (currentPath.length === 0) return currentPath;

      let closestIndex = 0;
      let minDistance = Number.MAX_VALUE;

      // Find the segment of the gold line closest to the user
      currentPath.forEach((point, index) => {
        const dist = Math.sqrt(
          Math.pow(point.latitude - userLoc.latitude, 2) +
          Math.pow(point.longitude - userLoc.longitude, 2)
        );
        if (dist < minDistance) {
          minDistance = dist;
          closestIndex = index;
        }
      });

      // Finish Logic: If user is at the very end of the line
      if (currentPath.length <= 2 && minDistance < COMPLETION_THRESHOLD) {
        return []; 
      }

      // Off-track stretching: If user moves far away from the road, 
      // stretch the gold line to their current position.
      // When closestIndex === 0 the nearest point IS the anchor prepended on a
      // previous off-track tick, so drop it instead of stacking a new one —
      // otherwise stale anchors accumulate and the head never advances.
      if (minDistance > OFF_TRACK_THRESHOLD) {
        const tail = closestIndex === 0 ? currentPath.slice(1) : currentPath.slice(closestIndex);
        return [userLoc, ...tail];
      }

      // "Eat" the path: Remove the parts of the line the user has already passed
      return closestIndex > 0 ? currentPath.slice(closestIndex) : currentPath;
    });
  };

  /**
   * Re-calculates the route via the Routing Service
   */
  const refreshRoute = async (userLoc: MapCoordinate | null, points: Checkpoint[]) => {
    const reqId = ++routeReqRef.current;
    if (!userLoc || points.length === 0) {
      setQuestPath([]);
      setPlannedPath([]);
      setQuestRewards(null);
      setTotalDistance(0);
      return;
    }
    // The full plan has a stable start. The gold remaining line may be trimmed;
    // neither trimming nor editing changes the ghost's time/distance forecast.
    if (!routeStartRef.current) routeStartRef.current = userLoc;
    const data = await getMultiPointRoute([routeStartRef.current, ...points]);
    if (reqId !== routeReqRef.current || !data) return;
    setPlannedPath(data.coordinates);
    let nearest = 0, nearestDistance = Infinity;
    data.coordinates.forEach((p, i) => {
      const distance = Math.hypot(p.latitude - userLoc.latitude, p.longitude - userLoc.longitude);
      if (distance < nearestDistance) { nearestDistance = distance; nearest = i; }
    });
    setQuestPath(points.some(p => !p.isReached) ? data.coordinates.slice(nearest) : []);
    setQuestRewards(data.rewards);
    setTotalDistance(data.distanceMeters);
  };

  const startRouteAt = (userLoc: MapCoordinate | null) => {
    routeStartRef.current = userLoc;
    const points = checkpointsRef.current.map(p => ({ ...p, isReached: false }));
    checkpointsRef.current = points;
    setCheckpoints(points);
    void refreshRoute(userLoc, points);
  };

  const addCheckpoint = (coords: { latitude: number; longitude: number }, userLoc: MapCoordinate | null) => {
    const newPoint: Checkpoint = {
      ...coords,
      id: Math.random().toString(36).substring(7),
      isReached: false,
    };
    const updated = [...checkpointsRef.current, newPoint];
    checkpointsRef.current = updated;
    setCheckpoints(updated);
    refreshRoute(userLoc, updated);
  };

  const deleteCheckpoint = (index: number, userLoc: MapCoordinate | null) => {
    const updated = checkpointsRef.current.filter((_, i) => i !== index);
    checkpointsRef.current = updated;
    setCheckpoints(updated);
    refreshRoute(userLoc, updated);
  };

  const moveCheckpoint = async (index: number, newCoords: any, userLoc: any) => {
    const targetId = checkpointsRef.current[index]?.id;
    if (!targetId) return;
    // Snap to road ensures the flag isn't placed inside a building
    const snapped = await snapToRoad(newCoords.latitude, newCoords.longitude);
    // Read AFTER the await: using the `checkpoints` captured at call time would
    // revert any concurrent change, including isReached pops from
    // updateRemainingPath while the snap request was in flight.
    const current = checkpointsRef.current;
    const currentIndex = current.findIndex(p => p.id === targetId);
    if (currentIndex < 0) return;

    const updated = [...current];
    updated[currentIndex] = { ...updated[currentIndex], ...snapped };
    checkpointsRef.current = updated;
    setCheckpoints(updated);
    refreshRoute(userLoc, updated);
  };

  // Add 'location: any' to the parameters
  const changeCameraHeading = (direction: "N" | "S" | "E" | "W", location: any) => {
    if (!mapRef.current || !location) return;

    let heading = 0;
    if (direction === "E") heading = 90;
    if (direction === "S") heading = 180;
    if (direction === "W") heading = 270;

    mapRef.current.animateCamera({
      center: {
        latitude: location.latitude,
        longitude: location.longitude,
      },
      heading,
      pitch: 45,
      zoom: 17,
    }, { duration: 1000 });
  };

  return {
    checkpoints,
    questPath,
    plannedPath,
    startRouteAt,
    questRewards,
    totalDistance,
    isDragging,
    setIsDragging,
    isOverTrash,
    setIsOverTrash,
    addCheckpoint,
    deleteCheckpoint,
    moveCheckpoint,
    changeCameraHeading,
    updateRemainingPath,
  };
};