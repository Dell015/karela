import { 
  MapCoordinate, 
  getMultiPointRoute, 
  snapToRoad 
} from "@/services/tracker/routingService";
import { metersBetween, projectOntoPath } from "@/services/tracker/GhostEngine";
import { useEffect, useRef, useState } from "react";
import MapView from "react-native-maps";

// --- DISTANCES IN METRES (were lat/lon degrees, which aren't the same size) ---
// Test these on a phone in Tuguegarao; GPS bounces off buildings.
/** A flag counts as reached within this distance. */
export const FLAG_REACHED_M = 15;
/** Farther than this from the gold line counts as off the route. */
export const OFF_TRACK_M = 25;
/** The route is finished when this little of it is left. */
const ROUTE_DONE_M = 12;
/** How far ahead of the line's head to look for the user (keeps loops on the right leg). */
const LOOK_AHEAD_M = 250;

/** Any point with a position. */
type LatLng = { latitude: number; longitude: number };

export interface Checkpoint extends MapCoordinate {
  id: string;
  isReached: boolean;
}

/**
 * The part of the gold line still ahead of the user.
 * It starts at the user's projected point on the line. When the user is off
 * the line (more than OFF_TRACK_M), the run screen draws a short connector
 * from them to this start, so they can see the way back.
 * Nearly at the end: empty (the route is done).
 * `fresh` searches the whole line (a new route); otherwise only near its head.
 */
export const trimPathAt = (path: LatLng[], user: LatLng, fresh = false): LatLng[] => {
  if (path.length < 2) return path;
  const p = projectOntoPath(user, path, fresh ? null : 0, 0, LOOK_AHEAD_M);
  if (!p) return path;
  const tail = path.slice(p.index);
  const remaining = metersBetween(p.point, path[p.index]) + tail.reduce(
    (sum, pt, i) => (i === 0 ? sum : sum + metersBetween(tail[i - 1], pt)), 0);
  if (remaining <= ROUTE_DONE_M && p.offset <= OFF_TRACK_M) return [];
  return [p.point, ...tail];
};

export const useRouteBuilder = (mapRef: React.RefObject<MapView | null>) => {
  const [checkpoints, setCheckpoints] = useState<Checkpoint[]>([]);
  const [questPath, setQuestPath] = useState<LatLng[]>([]);
  const [plannedPath, setPlannedPath] = useState<MapCoordinate[]>([]);
  const routeStartRef = useRef<LatLng | null>(null);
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
  const updateRemainingPath = (userLoc: LatLng) => {
    // 1. FLAGS: reached when the user is within FLAG_REACHED_M of one.
    setCheckpoints((current) => {
      let hasChanged = false;
      const updated = current.map((cp) => {
        if (cp.isReached) return cp;
        if (metersBetween(cp, userLoc) <= FLAG_REACHED_M) {
          hasChanged = true;
          return { ...cp, isReached: true };
        }
        return cp;
      });
      if (hasChanged) checkpointsRef.current = updated;
      return hasChanged ? updated : current;
    });

    // 2. GOLD LINE: trim it at the user's projected point on the line.
    // Projecting onto the nearest SEGMENT makes the head slide along the road.
    // The old nearest-VERTEX match flipped between points on corners, so the
    // line from the user swung back and forth.
    setQuestPath((currentPath) => trimPathAt(currentPath, userLoc));
  };

  /**
   * Re-calculates the route via the Routing Service
   */
  const refreshRoute = async (userLoc: LatLng | null, points: Checkpoint[]) => {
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
    setQuestPath(points.some(p => !p.isReached) ? trimPathAt(data.coordinates, userLoc, true) : []);
    setQuestRewards(data.rewards);
    setTotalDistance(data.distanceMeters);
  };

  const startRouteAt = (userLoc: LatLng | null) => {
    routeStartRef.current = userLoc;
    const points = checkpointsRef.current.map(p => ({ ...p, isReached: false }));
    checkpointsRef.current = points;
    setCheckpoints(points);
    void refreshRoute(userLoc, points);
  };

  const addCheckpoint = (coords: { latitude: number; longitude: number }, userLoc: LatLng | null) => {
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

  const deleteCheckpoint = (index: number, userLoc: LatLng | null) => {
    const updated = checkpointsRef.current.filter((_, i) => i !== index);
    checkpointsRef.current = updated;
    setCheckpoints(updated);
    refreshRoute(userLoc, updated);
  };

  const moveCheckpoint = async (index: number, newCoords: LatLng, userLoc: LatLng | null) => {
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

  const changeCameraHeading = (direction: "N" | "S" | "E" | "W", location: LatLng | null) => {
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