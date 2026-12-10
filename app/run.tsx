import { KarelaIcon } from "@/components/icons/KarelaIcon";
import { KARELA } from "@/styles/designSystem";
import { Ionicons } from "@expo/vector-icons";
import { Stack, useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  AppState,
  Keyboard,
  Platform,
  ScrollView,
  Text,
  View,
} from "react-native";
import MapView, { Circle, Marker, Polyline, Region } from "react-native-maps";

// Hooks & Services
import { CivicHUD } from "@/components/CivicHUD";
import { GPS_COLOR, GPS_LABEL, gpsQuality, RunHUD } from "@/components/run/RunHUD";
import { UserMarker } from "@/components/run/UserMarker";
import { GhostMarker } from "@/components/run/GhostMarker";
import { FlagReached } from "@/components/run/FlagReached";
import { ghostSecondsToCover, ghostTargetDistanceAt, metersBetween, type GhostMapContext } from "@/services/tracker/GhostEngine";
import { clockText, kmText, MIN_SAVE_M, paceFor, pathDistance } from "@/services/runMath";
import { Button, Chip, IconButton } from "@/components/ui/Button";
import { Field } from "@/components/ui/Sheet";
import { offerHomeZone } from "@/components/places/offerHomeZone";
import { addSavedPlace, PLACE_ICON, PLACE_PRESETS, useSavedPlaces, type SavedPlace } from "@/services/savedPlaces";
import { Glass } from "@/components/ui/Glass";
import { Screen } from "@/components/ui/Screen";
import { HoldButton } from "@/components/motion/HoldButton";
import { Countdown } from "@/components/run/Countdown";
import { NodeDetailModal } from "@/components/NodeDetailModal";
import { saveRunSteps } from "@/services/runSteps";
import { CivicQuestCard } from "@/components/run/CivicQuestCard";
import { nextQuestOffer, passingQuest } from "@/services/civicQuests";
import { useAuth } from "@/context/AuthContext";
import { useLocationEngine } from "@/hooks/useLocationEngine";
import { OFF_TRACK_M, useRouteBuilder } from "@/hooks/useRouteBuilder";
import { CoordEaser } from "@/services/tracker/coordEaser";
import { useReducedMotion } from "react-native-reanimated";
import { ROUTE_ATTRIBUTION } from "@/services/tracker/routingService";
import {
  CivicCategory,
  CivicNode,
  describeConsensus,
  getNearbyNodes,
  getNodeReportCount,
  reconfirmMessage,
  reconfirmNode,
  type SubmitReportResult,
} from "@/services/engines/CivicEngine";
import { saveReport, sendReport } from "@/services/civicOutbox";
import { getGhost, loadModel, type GhostResult } from "@/services/engines/GhostModelManager";
import {
  getResonanceState,
  ResonanceState,
  RunContext,
} from "@/services/engines/ResonanceSystem";
import { getLocalSettings, useLocalSettings } from "@/services/localSettings";
import { PermissionManager } from "@/services/PermissionsManager";
import { isAndroidExpoGo } from "@/services/motionPermissions";
import { fetchRunWeather, isUnsafeToRun, type RunWeather } from "@/services/weatherSafety";
import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import { bayanihanMapStyle, ghostMapStyle } from "@/styles/ghostMapStyle";
import { civicXpMultiplier, useBuffs } from "@/services/buffs";
import { guildColor } from "@/services/guilds";
import { getTerritories, HOLDER_REASON, LandmarkState } from "@/services/territory";
import { styles } from "@/styles/mapStyles";
import { clearBackgroundPoints, stopBackgroundTracking } from "@/services/backgroundRun";
import { crossSectors } from "@/services/gemSystem";
import {
  discardRun,
  endInterruptedRun,
  endRun,
  getRun,
  getUnsavedRun,
  recordGhostTrace,
  recordSectorsWon,
  saveRunProgress,
  setRunGhost,
  startRun,
} from "@/services/runOutbox";

/**
 * strokeColors only exists to stop Google Maps (Android) drawing lines in
 * its default blue. On iPhone (Apple Maps) any strokeColors array switches
 * the line to react-native-maps' custom gradient renderer instead of Apple's
 * own; adding a flag (gold geodesic route) crashed there. iPhone uses plain
 * strokeColor and Apple's built-in renderer.
 */
const androidStrokeColors = (points: number, color: string) =>
  Platform.OS === "android" ? Array.from({ length: points }, () => color) : undefined;

/** The drawn trail skips points closer than this to the last drawn one (QA M2). */
const TRAIL_STEP_M = 4;
/** Flat-earth distance: exact enough at a few metres, and cheap per GPS fix. */
const roughMeters = (p: { latitude: number; longitude: number }, q: { latitude: number; longitude: number }) => {
  const dy = (q.latitude - p.latitude) * 111195;
  const dx = (q.longitude - p.longitude) * 111195 * Math.cos((p.latitude * Math.PI) / 180);
  return Math.sqrt(dx * dx + dy * dy);
};

/** Civic nodes are refetched after this much movement or time (QA M-4). */
const NODE_REFETCH_M = 200;
/** Follow-camera update interval and how much of the remaining turn it makes each time. */
const CAMERA_TICK_MS = 200;
/** How often the ghost result is sampled for the summary chart. */
const GHOST_TRACE_EVERY_S = 5;
const CAMERA_TURN_EASE = 0.3;
const NODE_REFETCH_MS = 60_000;

export default function MapScreen() {
  const router = useRouter();
  const { user, reloadProfile } = useAuth();
  const mapRef = useRef<MapView>(null);
  const [hasZoomed, setHasZoomed] = useState(false);
  const [mapHeading, setMapHeading] = useState(0);
  // Time comes from the clock (Date.now), never from counting ticks, so it
  // stays right if the phone is slow or the app was in the background.
  const [elapsedTime, setElapsedTime] = useState(0);
  const startedAtRef = useRef<number | null>(null);
  const pausedMsRef = useRef(0); // total paused time before the current pause
  const pauseStartRef = useRef<number | null>(null);
  const [isPaused, setIsPaused] = useState(false);
  // Path segments recorded while paused don't count: [from, to] segment indexes.
  const [pauseRanges, setPauseRanges] = useState<{ from: number; to: number | null }[]>([]);
  // The run's id in the outbox (services/runOutbox.ts), from Start to End.
  const runIdRef = useRef<string | null>(null);
  const lastInteractionTime = useRef<number>(0);
  const SNAP_BACK_DELAY = 15000; // 15 seconds in milliseconds

  // --- GHOST STATE ---
  const [isGhostEnabled, setIsGhostEnabled] = useState(false);
  const [activeGhost, setActiveGhost] = useState<GhostResult | null>(null);
  const [availableGhost, setAvailableGhost] = useState<GhostResult | null>(null);
  // When the runner last dragged the map during a run (shows "Recenter").
  const [movedMapAt, setMovedMapAt] = useState<number | null>(null);

  // --- CIVIC STATE ---
  const [nearbyNodes, setNearbyNodes] = useState<CivicNode[]>([]);
  const [resonance, setResonance] = useState<ResonanceState | null>(null);
  const [selectedNode, setSelectedNode] = useState<CivicNode | null>(null);
  // Civic Quests: hazards offered and accepted or declined (any time), and
  // "Still there?" answered (this run).
  const [questDecided, setQuestDecided] = useState<Set<string>>(() => new Set());
  const [questAnswered, setQuestAnswered] = useState<Set<string>>(() => new Set());

  // --- HOOKS ---
  const {
    path,
    ghostPosition,
    ghostDistance,
    isRacing,
    runSteps,
    currentLocation,
    currentSpeed,
    compassHeading,
    gpsAccuracy,
    setIsRacing,
    setPath,
    headingRef,
  } = useLocationEngine(activeGhost, currentElapsedMs, getGhostContext);

  const {
    checkpoints,
    questPath,
    plannedPath,
    startRouteAt,
    addCheckpoint,
    deleteCheckpoint,
    moveCheckpoint,
    changeCameraHeading,
    updateRemainingPath,
  } = useRouteBuilder(mapRef);

  // --- DISTANCE: one sum over the whole path (services/runMath.ts) ---
  // The same rule the summary and the saved run use, so they always agree.
  const physicalMeters = useMemo(
    () =>
      pathDistance(path, (i) =>
        pauseRanges.some((r) => i > r.from && (r.to === null || i <= r.to)),
      ),
    [path, pauseRanges],
  );
  const lastPoint = path[path.length - 1];
  const inVehicle = !!lastPoint?.isVehicle && !isPaused;
  const noSteps = !!lastPoint?.noSteps && !isPaused;
  const avgPaceS = paceFor(physicalMeters, elapsedTime);

  // Positive means the ghost is ahead. Use exactly the HUD's filtered distance.
  const ghostGapM = isGhostEnabled && isRacing ? ghostDistance - physicalMeters : null;

  // --- SECTORS (QA H4): 5 Gems per 500 m line crossed ahead of the ghost ---
  const sectorsCrossedRef = useRef(0);
  const sectorsWonRef = useRef(0);
  useEffect(() => {
    const id = runIdRef.current;
    if (!isRacing || !id) return;
    const { crossed, won } = crossSectors(sectorsCrossedRef.current, physicalMeters, ghostGapM);
    sectorsCrossedRef.current = crossed;
    if (won <= 0) return;
    sectorsWonRef.current += won;
    try {
      recordSectorsWon(id, sectorsWonRef.current);
    } catch (e) {
      console.warn("Sector not saved on the phone:", e);
    }
  }, [isRacing, physicalMeters, ghostGapM]);
  // --- YOU VS YOUR GHOST over the run (summary card, services/runOutbox.ts) ---
  // A sample about every 5 moving seconds: [seconds, your lead in metres].
  const ghostTraceRef = useRef<[number, number][]>([]);
  useEffect(() => {
    const id = runIdRef.current;
    if (!isRacing || !id || ghostGapM === null || isPaused) return;
    const samples = ghostTraceRef.current;
    const lastAt = samples.length ? samples[samples.length - 1][0] : -Infinity;
    if (elapsedTime - lastAt < GHOST_TRACE_EVERY_S) return;
    samples.push([elapsedTime, Math.round(-ghostGapM)]);
    try {
      recordGhostTrace(id, { samples, finalLead: Math.round(-ghostGapM), ghostSeconds: null });
    } catch (e) {
      console.warn("Ghost trace not saved on the phone:", e);
    }
  }, [elapsedTime, isRacing, isPaused, ghostGapM]);

  // Where you were along the flag path last tick (GhostEngine.ghostMapPosition).
  const ghostAlongRef = useRef<number | null>(null);
  function getGhostContext(): GhostMapContext {
    return {
      lastAlong: ghostAlongRef,
      plannedPath: checkpoints.length ? plannedPath : [],
      userLocation: currentLocation,
      userTrail: path,
      userDistance: physicalMeters,
      skipSegment: i => pauseRanges.some(r => i > r.from && (r.to === null || i <= r.to)),
      paused: isPaused,
    };
  }

  // --- SHOP AND GUILD: trail colour, map theme, landmark zones ---
  const buffs = useBuffs();
  const trailColors = useMemo(
    () => (buffs.trail?.length ? buffs.trail : [KARELA.color.brand]),
    [buffs.trail]
  );
  // Group the trail into stretches of one colour, so a long run draws a few
  // lines instead of one native Polyline per GPS point (QA M-5). Points
  // closer than TRAIL_STEP_M to the last drawn one are skipped (QA M2): an
  // hour's run is ~3,600 fixes but looks the same with a few hundred. Only
  // the drawing is thinned; the saved run keeps every fix.
  const trailSegments = useMemo(() => {
    const segs: { start: number; color: string; coords: { latitude: number; longitude: number }[] }[] = [];
    let prev: (typeof path)[number] | undefined;
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1];
      const b = path[i];
      if (!a || !b) continue;
      const color = b.isVehicle || b.noSteps
        ? KARELA.color.danger
        : trailColors[Math.min(trailColors.length - 1, Math.floor((i * trailColors.length) / path.length))];
      const last = segs[segs.length - 1];
      if (last && last.color === color && prev === a) {
        const tail = last.coords[last.coords.length - 1];
        const isEnd = i === path.length - 1;
        if (isEnd || roughMeters(tail, b) >= TRAIL_STEP_M) last.coords.push(b);
      } else {
        segs.push({ start: i, color, coords: [a, b] });
      }
      prev = b;
    }
    return segs;
  }, [path, trailColors]);
  const [landmarks, setLandmarks] = useState<LandmarkState[]>([]);
  useEffect(() => {
    let alive = true;
    getTerritories()
      .then((t) => alive && setLandmarks(t.landmarks))
      .catch(() => {}); // not set up yet or offline: the map just has no zones
    return () => {
      alive = false;
    };
  }, []);

  // --- KEEP SCREEN ON (Settings > Keep screen on during runs) ---
  const localSettings = useLocalSettings();
  const keepScreenOn = !!localSettings?.keepScreenOn;
  useEffect(() => {
    if (!isRacing || !keepScreenOn) return;
    const tag = "karela-run";
    activateKeepAwakeAsync(tag).catch(() => {});
    return () => {
      deactivateKeepAwake(tag).catch(() => {});
    };
  }, [isRacing, keepScreenOn]);

  // --- SYNC ENGINE ---
  // Paused: flags and the gold line wait, so a flag isn't "reached" while
  // you stand still with the clock stopped.
  useEffect(() => {
    if (isRacing && !isPaused && currentLocation) {
      updateRemainingPath(currentLocation);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentLocation, isRacing, isPaused]);

  // --- FLAG REACHED MOMENT (components/run/FlagReached.tsx) ---
  // Shown once per flag. Flags reset when a run starts, so this list does too.
  const celebratedFlagsRef = useRef<Set<string>>(new Set());
  const [flagMoment, setFlagMoment] = useState<{ id: string; reached: number; total: number } | null>(null);
  useEffect(() => {
    if (!isRacing) {
      celebratedFlagsRef.current = new Set();
      return;
    }
    const fresh = checkpoints.find((c) => c.isReached && !celebratedFlagsRef.current.has(c.id));
    if (!fresh) return;
    checkpoints.forEach((c) => c.isReached && celebratedFlagsRef.current.add(c.id));
    setFlagMoment({ id: fresh.id, reached: checkpoints.filter((c) => c.isReached).length, total: checkpoints.length });
  }, [checkpoints, isRacing]);

  // --- RACE CONTROLS ---
  const resetRunClock = () => {
    startedAtRef.current = null;
    pausedMsRef.current = 0;
    pauseStartRef.current = null;
    setIsPaused(false);
    setPauseRanges([]);
    setElapsedTime(0);
  };

  const unsafeReason = (w: RunWeather) =>
    w.tier === 1
      ? `${w.desc ? w.desc.charAt(0).toUpperCase() + w.desc.slice(1) + ": s" : "S"}trong wind, heavy rain or lightning near you. An indoor workout is safer today.`
      : `It feels like ${Math.round(w.heatIndex ?? 0)}°C, PAGASA's danger level for heat. Try an indoor workout, or wait until it's cooler.`;

  // During a run, check the weather again every 15 minutes and warn once
  // if it turns unsafe (QA M-1). It never stops the run by itself.
  const locRef = useRef(currentLocation);
  useEffect(() => {
    locRef.current = currentLocation;
  });
  useEffect(() => {
    if (!isRacing) return;
    let warned = false;
    const id = setInterval(async () => {
      const here = locRef.current;
      if (warned || !here) return;
      const w = await fetchRunWeather(here.latitude, here.longitude);
      if (w && isUnsafeToRun(w.tier, w.heatIndex)) {
        warned = true;
        Alert.alert("The weather turned", `${unsafeReason(w)} Consider heading back now.`);
      }
    }, 15 * 60 * 1000);
    return () => clearInterval(id);
  }, [isRacing]);

  // Start: ask for location first, then the 3-2-1 countdown, then the clock starts.
  const [counting, setCounting] = useState(false);
  const handleStartRace = async () => {
    if (!user) return;
    if (isGhostEnabled) setActiveGhost(availableGhost ?? getGhost({ studyGroup: localSettings?.studyGroup }));
    const locationAllowed = await PermissionManager.requestLocation();
    if (!locationAllowed) return;
    // Background location: asked once, here, with an explanation (QA M-2).
    await PermissionManager.requestBackgroundForRun();
    // Check the weather where the runner is before the countdown (QA M-1).
    // No answer (no key, no signal) doesn't block the run: we can't know.
    if (currentLocation) {
      const w = await fetchRunWeather(currentLocation.latitude, currentLocation.longitude);
      if (w && isUnsafeToRun(w.tier, w.heatIndex)) {
        Alert.alert("Not safe to run outside right now", unsafeReason(w), [
          { text: "Indoor workout", onPress: () => router.push("/indoor") },
          { text: "Not now", style: "cancel" },
          { text: "Run anyway", style: "destructive", onPress: () => setCounting(true) },
        ]);
        return;
      }
    }
    setCounting(true);
  };
  const beginRun = () => {
    setCounting(false);
    if (!user) return;
    resetRunClock();
    ghostAlongRef.current = null;
    ghostTraceRef.current = [];
    startRouteAt(currentLocation);
    runIdRef.current = startRun(user.uid);
    // Study log: which Ghost this run is against, and the AEDFM model in use
    // (for the predicted pace of each minute). Never blocks the run.
    try {
      const ghost = isGhostEnabled ? activeGhost : null;
      setRunGhost(runIdRef.current, ghost?.type ?? null, ghost?.type === "adaptive" ? ghost.model : loadModel());
    } catch (e) {
      console.warn("Study log: Ghost not recorded for this run:", e);
    }
    sectorsCrossedRef.current = 0;
    sectorsWonRef.current = 0;
    setQuestAnswered(new Set());
    startedAtRef.current = Date.now();
    setPath([]);
    setIsRacing(true);
  };

  const togglePause = () => {
    const now = Date.now();
    if (!isPaused) {
      pauseStartRef.current = now;
      setPauseRanges((r) => [...r, { from: path.length - 1, to: null }]);
      setIsPaused(true);
    } else {
      if (pauseStartRef.current) pausedMsRef.current += now - pauseStartRef.current;
      pauseStartRef.current = null;
      // The next point recorded bridges the pause; it doesn't count either.
      setPauseRanges((r) => r.map((x) => (x.to === null ? { ...x, to: path.length } : x)));
      setIsPaused(false);
    }
    tickClock();
  };

  const finishRun = async () => {
    const id = runIdRef.current;
    const seconds = currentElapsed();
    const meters = Math.floor(physicalMeters);
    setIsRacing(false);
    resetRunClock();
    runIdRef.current = null;
    if (!id) return;
    // The phone's step count for this run, if the counter was on throughout (QA M6).
    const steps = runSteps();
    if (steps !== null) saveRunSteps(id, steps);
    // The ghost's final numbers, for the summary card.
    if (isGhostEnabled && activeGhost) {
      try {
        const finalLead = Math.round(meters - ghostTargetDistanceAt(seconds, activeGhost));
        const samples = [...ghostTraceRef.current, [seconds, finalLead] as [number, number]];
        recordGhostTrace(id, { samples, finalLead, ghostSeconds: ghostSecondsToCover(meters, activeGhost) });
      } catch (e) {
        console.warn("Ghost result not saved on the phone:", e);
      }
    }
    try {
      await endRun(id, meters, seconds, path);
    } catch (e) {
      console.error("Run not saved on the phone:", e);
      Alert.alert("Run not saved", "This run couldn't be saved on your phone. Free up some space and try again next run.");
      return;
    }
    // The summary reads the run from the phone by id, never numbers from the link.
    router.push({ pathname: "/summary", params: { id } });
  };

  const handleStopRace = () => {
    if (physicalMeters < MIN_SAVE_M) {
      Alert.alert(
        "End this run?",
        `You've covered less than ${MIN_SAVE_M} m, so there's nothing to save yet.`,
        [
          { text: "Keep going", style: "cancel" },
          {
            text: "Discard run",
            style: "destructive",
            onPress: () => {
              if (runIdRef.current) discardRun(runIdRef.current);
              runIdRef.current = null;
              setIsRacing(false);
              resetRunClock();
              setPath([]);
            },
          },
        ],
      );
      return;
    }
    // Holding the Finish button was the confirmation.
    finishRun();
  };

  // Read the study arm on focus, including after returning from Settings.
  useFocusEffect(useCallback(() => {
    if (isRacing) return;
    let active = true;
    void getLocalSettings().then(settings => {
      if (active) setAvailableGhost(getGhost({ studyGroup: settings.studyGroup }));
    }).catch(error => console.warn("Ghost preview unavailable:", error));
    return () => { active = false; };
  }, [isRacing]));
  const ghostLabel = { adaptive: "Adaptive ghost", personal_best: "Your best run", ani_pacer: "Ani Pacer" }[
    (isRacing ? activeGhost?.type : availableGhost?.type) ?? "ani_pacer"
  ];
  const toggleGhost = () => {
    if (isGhostEnabled) { setIsGhostEnabled(false); setActiveGhost(null); return; }
    try {
      const target = availableGhost ?? getGhost({ studyGroup: localSettings?.studyGroup });
      setAvailableGhost(target);
      setActiveGhost(target);
      setIsGhostEnabled(true);
    } catch (error) {
      console.warn("Ghost selection failed:", error);
      Alert.alert("Couldn't load your ghost", "Try again, or run without a ghost.");
    }
  };

  // --- FLAG PLACEMENT MODE ---
  // Tap the flag button (or "Move" on a flag): a marker sits fixed in the
  // centre of the screen, the user drags the map under it, then confirms.
  // The centre is tracked from onRegionChangeComplete, so we never ask the
  // native map for its camera (that call was a crash suspect on iPhone).
  const [placing, setPlacing] = useState<null | { mode: "add" } | { mode: "move"; index: number }>(null);
  const mapCenter = useRef<{ latitude: number; longitude: number } | null>(null);

  const handleSpawnFlag = () => setPlacing({ mode: "add" });

  const handleRegionChange = (region: Region, details?: { isGesture?: boolean }) => {
    mapCenter.current = { latitude: region.latitude, longitude: region.longitude };
    // iPhone (Apple Maps) can't rotate markers with the map, so the arrow
    // needs the map's rotation. Android markers turn with the map by themselves.
    if (Platform.OS === "ios" && mapRef.current && (details?.isGesture || !isRacing)) {
      mapRef.current
        .getCamera()
        .then((c) => setMapHeading((prev) => (Math.abs((c.heading ?? 0) - prev) >= 1 ? c.heading ?? 0 : prev)))
        .catch(() => {});
    }
    // The user moved the map by hand: pause auto-follow for a while.
    // Runs on a map event, never during render (the purity rule cannot tell).
    if (details?.isGesture) {
      // eslint-disable-next-line react-hooks/purity
      const now = Date.now();
      lastInteractionTime.current = now;
      if (isRacing) setMovedMapAt(now);
    }
  };

  // "Recenter" shows after you drag the map mid-run and hides once the
  // camera would snap back to you by itself anyway.
  useEffect(() => {
    if (movedMapAt === null) return;
    const t = setTimeout(() => setMovedMapAt(null), Math.max(0, SNAP_BACK_DELAY - (Date.now() - movedMapAt)));
    return () => clearTimeout(t);
  }, [movedMapAt]);

  const recenter = () => {
    lastInteractionTime.current = 0;
    setMovedMapAt(null);
    if (currentLocation && mapRef.current) {
      mapRef.current.animateCamera(
        {
          center: { latitude: currentLocation.latitude, longitude: currentLocation.longitude },
          heading: compassHeading,
          pitch: 55,
          zoom: 20,
        },
        { duration: 600 },
      );
    }
  };

  // --- SAVED PLACES (services/savedPlaces.ts, phone only) ---
  // While placing a flag: tap a saved place to drop the flag there, or save
  // the spot under the crosshair as a new place.
  const savedPlaces = useSavedPlaces(user?.uid);
  const [saveName, setSaveName] = useState<string | null>(null);
  // iPhone: lift the bar above the keyboard while naming a place (Android
  // resizes the window by itself).
  const [keyboardH, setKeyboardH] = useState(0);
  useEffect(() => {
    if (Platform.OS !== "ios") return;
    const show = Keyboard.addListener("keyboardWillShow", (e) => setKeyboardH(e.endCoordinates.height));
    const hide = Keyboard.addListener("keyboardWillHide", () => setKeyboardH(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  const addPlaceFlag = (p: SavedPlace) => {
    addCheckpoint({ latitude: p.latitude, longitude: p.longitude }, currentLocation);
    setSaveName(null);
    setPlacing(null);
  };
  const saveSpot = async () => {
    const center = mapCenter.current ?? currentLocation;
    if (!user || !center || saveName === null) return;
    try {
      const place = await addSavedPlace(user.uid, saveName, center);
      setSaveName(null);
      await offerHomeZone(place);
    } catch (e: any) {
      Alert.alert("Place not saved", e?.message || "Try again.");
    }
  };

  const confirmPlacement = () => {
    const center = mapCenter.current ?? currentLocation;
    if (center && placing) {
      const point = { latitude: center.latitude, longitude: center.longitude };
      if (placing.mode === "add") addCheckpoint(point, currentLocation);
      else moveCheckpoint(placing.index, point, currentLocation);
    }
    setPlacing(null);
    setSaveName(null);
  };

  // --- RUN CLOCK ---
  // Seconds since Start, minus paused time, read from the clock.
  function currentElapsed() {
    if (!startedAtRef.current) return 0;
    const now = Date.now();
    const pausedNow = pauseStartRef.current ? now - pauseStartRef.current : 0;
    return Math.max(0, Math.floor((now - startedAtRef.current - pausedMsRef.current - pausedNow) / 1000));
  }
  /** Race time in ms without pauses, for the ghost. */
  function currentElapsedMs() {
    if (!startedAtRef.current) return 0;
    const now = Date.now();
    const pausedNow = pauseStartRef.current ? now - pauseStartRef.current : 0;
    return Math.max(0, now - startedAtRef.current - pausedMsRef.current - pausedNow);
  }
  function tickClock() {
    setElapsedTime(currentElapsed());
  }

  // --- SAVE PROGRESS (every 20 s), so a killed app doesn't lose the run ---
  const liveRef = useRef({ path, meters: physicalMeters });
  useEffect(() => {
    liveRef.current = { path, meters: physicalMeters };
  }, [path, physicalMeters]);
  useEffect(() => {
    if (!isRacing) return;
    const save = () => {
      const id = runIdRef.current;
      if (!id) return;
      saveRunProgress(id, liveRef.current.meters, currentElapsed(), liveRef.current.path).catch((e) =>
        console.warn("Run progress not saved:", e),
      );
    };
    const interval = setInterval(save, 20_000);
    // Leaving the app is when it's most likely to be killed: save now.
    const sub = AppState.addEventListener("change", (st) => {
      if (st !== "active") save();
    });
    return () => {
      clearInterval(interval);
      sub.remove();
    };
  }, [isRacing]);

  // --- A RUN THAT WAS CUT OFF (app killed) or never saved ---
  // Checked when the screen opens, not when a run ends here.
  const racingRef = useRef(isRacing);
  useEffect(() => {
    racingRef.current = isRacing;
  }, [isRacing]);
  useFocusEffect(
    useCallback(() => {
      if (!user || racingRef.current) return;
      let run = getUnsavedRun(user.uid);
      if (!run) return;
      if (run.state === "active") {
        // Cut off by a force-close: stop any GPS still running for it, and
        // end it with what was recorded, screen-locked points included.
        void stopBackgroundTracking();
        endInterruptedRun(run.id);
        run = getRun(run.id);
        if (!run) return;
      }
      const runId = run.id;
      const openSummary = () => router.push({ pathname: "/summary", params: { id: runId } });
      if (run.meters < MIN_SAVE_M) {
        discardRun(run.id); // too short to be worth asking about
        clearBackgroundPoints();
        return;
      }
      const when = new Date(run.startedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
      Alert.alert(
        "You have an unsaved run",
        `${kmText(run.meters)} km in ${clockText(run.seconds)}, started at ${when}. Save it, or discard it?`,
        [
          {
            text: "Discard",
            style: "destructive",
            onPress: () => {
              discardRun(run.id);
              clearBackgroundPoints();
            },
          },
          { text: "Review and save", onPress: openSummary },
        ],
        { cancelable: false },
      );
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [user?.uid]),
  );

  useEffect(() => {
    if (!isRacing) return;
    tickClock();
    const interval = setInterval(tickClock, 1000);
    // Coming back from the background: show the right time straight away.
    const sub = AppState.addEventListener("change", (st) => {
      if (st === "active") tickClock();
    });
    return () => {
      clearInterval(interval);
      sub.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRacing]);

  // --- RESONANCE SYSTEM (computed on start, then every 5 seconds) ---
  // Live values go through a ref so the timer is not torn down and rebuilt
  // every second (QA M-4).
  const resonanceInputRef = useRef({ elapsedTime, physicalMeters, currentSpeed, nodeCount: nearbyNodes.length, ghostGapM });
  useEffect(() => {
    resonanceInputRef.current = { elapsedTime, physicalMeters, currentSpeed, nodeCount: nearbyNodes.length, ghostGapM };
  }, [elapsedTime, physicalMeters, currentSpeed, nearbyNodes.length, ghostGapM]);

  useEffect(() => {
    if (!isRacing) {
      setResonance(null);
      return;
    }

    const computeResonance = () => {
      const v = resonanceInputRef.current;
      const avgSpeed = v.elapsedTime > 0 ? v.physicalMeters / v.elapsedTime : 0;
      const runContext: RunContext = {
        elapsedTimeS: v.elapsedTime,
        currentSpeedMps: (v.currentSpeed || 0) / 3.6, // km/h → m/s
        averageSpeedMps: avgSpeed,
        totalDistanceM: v.physicalMeters,
        isGhostAhead: v.ghostGapM !== null && v.ghostGapM > 0,
      };
      setResonance(getResonanceState(runContext, null, v.nodeCount));
    };

    computeResonance(); // immediate
    const interval = setInterval(computeResonance, 5000); // every 5s
    return () => clearInterval(interval);
  }, [isRacing]);

  // --- CIVIC NODES (fetch nearby nodes) ---
  // Fetch once, then again only after moving 200 m from the last fetch point
  // or after 60 s, so a run doesn't call the server on every GPS fix (QA M-4).
  const nodeFetchRef = useRef<{ lat: number; lon: number; at: number } | null>(null);
  const nodeFetchingRef = useRef(false);
  const nodeLocRef = useRef(currentLocation);
  useEffect(() => {
    nodeLocRef.current = currentLocation;
  }, [currentLocation]);

  const fetchNodesIfDue = useCallback(async (force = false) => {
    const loc = nodeLocRef.current;
    if (!loc || nodeFetchingRef.current) return;
    const last = nodeFetchRef.current;
    const now = Date.now();
    if (!force && last) {
      const moved = metersBetween({ latitude: last.lat, longitude: last.lon }, loc);
      if (moved < NODE_REFETCH_M && now - last.at < NODE_REFETCH_MS) return;
    }
    nodeFetchingRef.current = true;
    nodeFetchRef.current = { lat: loc.latitude, lon: loc.longitude, at: now };
    try {
      const nodes = await getNearbyNodes(loc.latitude, loc.longitude, 500); // 500 m radius
      setNearbyNodes(nodes);
    } finally {
      nodeFetchingRef.current = false;
    }
  }, []);

  useEffect(() => {
    fetchNodesIfDue();
  }, [currentLocation?.latitude, currentLocation?.longitude, fetchNodesIfDue]);

  useEffect(() => {
    const interval = setInterval(() => fetchNodesIfDue(), NODE_REFETCH_MS);
    return () => clearInterval(interval);
  }, [fetchNodesIfDue]);

  // --- CIVIC REPORT HANDLER ---
  // Every report is saved on the phone first, then sent (services/civicOutbox.ts).
  // Offline, it waits and goes later with the time the photo was taken.
  const handleCivicReport = async (category: CivicCategory, photoUri: string) => {
    if (!user || !currentLocation) return;
    const saved = await saveReport(user.uid, {
      latitude: currentLocation.latitude,
      longitude: currentLocation.longitude,
      category,
      heading: compassHeading,
      photoUri,
    });
    const outcome = await sendReport(saved);
    if (outcome.status === "waiting") {
      Alert.alert(
        "Report saved on your phone",
        "There's no connection right now. Karela will send it, with the time you took the photo, the next time you're online. Send it within 3 days so it still counts.",
      );
      return;
    }
    if (outcome.status === "refused") {
      Alert.alert("Report not sent", outcome.message);
      return;
    }
    await showReportResult(outcome.result, category);
  };

  const showReportResult = async (result: SubmitReportResult, category: CivicCategory) => {
    if (result.success && result.reward?.note) {
      // supabase/18_civic_anti_farming.sql: the server pays only once a
      // report is verified by independent people, and never for trash.
      const r = result.reward;
      const count = result.node_id ? await getNodeReportCount(result.node_id) : null;
      const progress = count != null ? describeConsensus(count) : "It stays pending until 3 people nearby report it.";
      if (r.xp > 0) await reloadProfile();
      const boost = civicXpMultiplier(buffs) > 1 && r.xp > 0 ? "\nBayanihan Boost: +25% XP" : "";
      const verified = !!result.consensus_reached;
      const title = verified ? "Report verified" : "Report sent";
      const body =
        category === "trash"
          ? "Trash reports don't earn XP or Gems, so nobody gains from littering. Thanks for keeping the street clean."
          : r.note === "paid"
            ? `Neighbours confirmed this issue.\n+${r.xp} XP, +${r.gems} Gems${boost}`
            : r.note === "not_independent"
              ? "Reports from the same squad or guild, or sent close together, count as one. This one doesn't add to the count."
              : r.note === "daily_limit"
                ? "You've had 3 paid reports today. This one still helps verify the issue."
                : verified
                  ? "Neighbours confirmed this issue."
                  : `${progress}\nYou'll earn XP and Gems once 2 other runners confirm it.`;
      Alert.alert(title, body);
    } else if (result.success) {
      // The server has already paid (15_server_rewards.sql); the phone
      // only shows it. The app can't add XP or Gems itself.
      const boost = civicXpMultiplier(buffs);
      const boostLine = boost > 1 ? "\nBayanihan Boost: +25% XP" : "";
      const pay = async () => {
        await reloadProfile();
        return result.reward ?? { xp: 0, gems: 0 };
      };
      if (result.consensus_reached) {
        // Node verified — full reward
        const paid = await pay();
        Alert.alert(
          "Report verified",
          `Neighbours confirmed this issue.\n+${paid.xp} XP, +${paid.gems} Gems${boostLine}`,
        );
      } else {
        // Report submitted — small reward
        const paid = await pay();
        const count = result.node_id ? await getNodeReportCount(result.node_id) : null;
        const progress =
          count != null
            ? describeConsensus(count)
            : "It stays pending until 3 people nearby report it.";
        Alert.alert("Report sent", `${progress}\n+${paid.xp} XP, +${paid.gems} Gems${boostLine}`);
      }
    } else {
      Alert.alert("Report not sent", result.message || "Check your connection and try again.");
    }
  };

  // --- NODE RECONFIRMATION ---
  // --- CIVIC QUESTS (services/civicQuests.ts) ---
  // Verified hazards along the route are offered as checkpoints; passing one
  // asks "Still there?". Both are one small card with Skip, never a pop-up.
  const questOffer = useMemo(
    () => (placing ? null : nextQuestOffer(nearbyNodes, currentLocation, checkpoints.length ? plannedPath : [], questDecided)),
    [placing, nearbyNodes, currentLocation, checkpoints.length, plannedPath, questDecided],
  );
  const questCheck = useMemo(
    () => (isRacing && !placing ? passingQuest(nearbyNodes, currentLocation, questAnswered) : null),
    [isRacing, placing, nearbyNodes, currentLocation, questAnswered],
  );
  const decideQuest = (id: string) => setQuestDecided((s) => new Set(s).add(id));
  const answerQuest = (id: string) => setQuestAnswered((s) => new Set(s).add(id));
  const acceptQuest = (node: { id: string; latitude: number; longitude: number }) => {
    decideQuest(node.id);
    addCheckpoint({ latitude: node.latitude, longitude: node.longitude }, currentLocation);
  };
  const confirmPassing = (nodeId: string) => {
    answerQuest(nodeId);
    if (user) {
      reconfirmNode(nodeId, user.uid, currentLocation).catch(() => {});
    }
  };

  const handleReconfirm = async (nodeId: string) => {
    if (!user) return;
    const result = await reconfirmNode(nodeId, user.uid, currentLocation);
    const problem = reconfirmMessage(result);
    if (problem) Alert.alert("Not confirmed", problem);
    else Alert.alert("Thanks for checking", "You confirmed it's still there, so it stays on the map longer.");
  };

  // --- CAMERA AUTO-FOLLOW ---
  // One steady loop instead of one camera move per GPS fix. The old way moved
  // the camera at most once a second and only after a 3° compass change, so
  // turns stepped. Now, about 5 times a second:
  // - the centre glides between fixes with the same maths as your dot
  //   (CoordEaser), so the dot stays put in the middle of the screen;
  // - the heading eases toward the live compass/GPS heading, the short way
  //   round (359° to 1° turns 2°, not 358°).
  // It reads refs only, so the run screen doesn't re-render for it.
  const cameraEaser = useRef(new CoordEaser());
  const cameraHeadingRef = useRef<number | null>(null);
  const reduceMotion = useReducedMotion();
  useEffect(() => {
    if (currentLocation) cameraEaser.current.setTarget(currentLocation, Date.now(), reduceMotion);
    // Only when the fix moves.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentLocation?.latitude, currentLocation?.longitude]);

  useEffect(() => {
    if (!isRacing || placing) return;
    const id = setInterval(() => {
      const map = mapRef.current;
      if (!map) return;
      const now = Date.now();
      // You moved the map by hand: leave it alone for SNAP_BACK_DELAY.
      if (now - lastInteractionTime.current < SNAP_BACK_DELAY) {
        cameraHeadingRef.current = null;
        return;
      }
      const center = cameraEaser.current.valueAt(now);
      if (!center) return;
      const target = headingRef.current;
      const shown = cameraHeadingRef.current ?? target;
      const turnBy = ((target - shown + 540) % 360) - 180;
      const heading = reduceMotion || Math.abs(turnBy) < 0.5 ? target : (shown + turnBy * CAMERA_TURN_EASE + 360) % 360;
      cameraHeadingRef.current = heading;
      map.animateCamera({ center, heading, pitch: 55, zoom: 20 }, { duration: CAMERA_TICK_MS + 50 });
      // iPhone markers can't turn with the map, so the arrow needs its heading.
      if (Platform.OS === "ios") setMapHeading((prev) => (Math.abs(((heading - prev + 540) % 360) - 180) >= 2 ? heading : prev));
    }, CAMERA_TICK_MS);
    return () => clearInterval(id);
    // headingRef and mapRef are refs; the loop reads their latest values.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRacing, placing, reduceMotion]);

  // Initial Zoom
  useEffect(() => {
    if (currentLocation && !hasZoomed && mapRef.current) {
      setTimeout(() => {
        mapRef.current?.animateToRegion(
          {
            latitude: currentLocation.latitude,
            longitude: currentLocation.longitude,
            latitudeDelta: 0.005,
            longitudeDelta: 0.005,
          },
          2500,
        );
        setHasZoomed(true);
      }, 500);
    }
  }, [currentLocation, hasZoomed]);

  if (!currentLocation) {
    return (
      <Screen>
        <View style={{ flex: 1, justifyContent: "center", alignItems: "center", gap: KARELA.space.md, padding: KARELA.space.xl }}>
          <Ionicons name="locate-outline" size={32} color={KARELA.color.brand} />
          <Text style={{ ...KARELA.text.headline, color: KARELA.color.textPrimary }}>Finding your location</Text>
          <Text style={{ ...KARELA.text.body, color: KARELA.color.textMuted, textAlign: "center" }}>
            Step outside or near a window for a quicker GPS fix.
          </Text>
          <Button label="Close" variant="link" onPress={() => router.back()} />
        </View>
      </Screen>
    );
  }

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ headerShown: false }} />

      <MapView
        ref={mapRef}
        style={styles.map}
        // Google + ghostMapStyle on Android; Apple Maps' own dark mode on iOS
        // (Google Maps needs extra native setup on iOS and is blank in Expo Go).
        provider={Platform.OS === "android" ? "google" : undefined}
        userInterfaceStyle="dark"
        //googleRenderer="LATEST"
        onRegionChangeComplete={handleRegionChange}
        customMapStyle={buffs.guild_map_theme ? bayanihanMapStyle : ghostMapStyle}
        showsUserLocation={false}
        // The app has its own north button; hide Apple's and Google's compass,
        // which appeared under the top-right buttons when the map rotated.
        showsCompass={false}
        showsMyLocationButton={false}
        initialRegion={{
          latitude: currentLocation.latitude,
          longitude: currentLocation.longitude,
          latitudeDelta: 0.05,
          longitudeDelta: 0.05,
        }}
      >
        {/* --- LANDMARK TERRITORY (guilds) --- */}
        {landmarks.map((l) => {
          const color = l.holder.guild_id ? guildColor(l.holder.color) : KARELA.color.textMuted;
          return (
            <React.Fragment key={`landmark_${l.id}`}>
              <Circle
                center={{ latitude: l.latitude, longitude: l.longitude }}
                radius={l.radius_m}
                strokeColor={color}
                strokeWidth={2}
                fillColor={l.holder.guild_id ? `${color}22` : "rgba(147,158,143,0.08)"}
                zIndex={50}
              />
              <Marker
                coordinate={{ latitude: l.latitude, longitude: l.longitude }}
                title={l.name}
                description={l.holder.guild_id ? `${l.holder.name}: ${HOLDER_REASON[l.holder.reason].toLowerCase()}` : "Unclaimed. Guilds win it by running here."}
                tracksViewChanges={false}
                anchor={{ x: 0.5, y: 1 }}
              >
                <KarelaIcon name="territory" size={24} color={color} />
              </Marker>
            </React.Fragment>
          );
        })}

        {/* The ghost is projected only onto today's plan or today's trail. */}
        {isGhostEnabled && ghostPosition && <GhostMarker coordinate={ghostPosition} />}

        {/* QUEST ROUTE (gold line). It starts at your projected point on the
            route (useRouteBuilder trimPathAt), so its head slides along the
            road instead of swinging to the nearest corner. */}
        {questPath.length > 1 && (
          <Polyline
            coordinates={questPath}
            strokeColor={KARELA.color.gold}
            strokeColors={androidStrokeColors(questPath.length, KARELA.color.gold)}
            strokeWidth={6}
            lineCap="round"
            lineJoin="round"
            miterLimit={10}
            zIndex={700} // High Z-Index to stay above user path
            geodesic={true}
          />
        )}
        {/* Off the route: a dashed line back to where you left it. */}
        {questPath.length > 1 && currentLocation && metersBetween(currentLocation, questPath[0]) > OFF_TRACK_M && (
          <Polyline
            coordinates={[currentLocation, questPath[0]]}
            strokeColor={KARELA.color.gold}
            strokeWidth={3}
            lineDashPattern={[6, 6]}
            zIndex={699}
          />
        )}

        {/* USER TRAIL: one line per stretch of the same colour (QA M-5).
            Coral always means "vehicle"; otherwise the Shop trail colours,
            shifting along the run. */}
        {trailSegments.map((seg) => (
          <Polyline
            key={`trail_${seg.start}_${seg.color}`}
            coordinates={seg.coords}
            strokeColor={seg.color}
            strokeColors={androidStrokeColors(seg.coords.length, seg.color)}
            strokeWidth={8}
            lineCap="round"
            lineJoin="round"
            zIndex={800 + seg.start}
            geodesic={true}
          />
        ))}

        {/* You: dot plus an arrow for the way you're facing */}
        {currentLocation && <UserMarker coordinate={currentLocation} mapHeading={mapHeading} />}

        {/* FLAGS (Checkpoints)
            Kept as simple as the report pins below, which work on both
            platforms. A Callout tooltip on these pins crashed the app on
            iPhone (Apple Maps, new architecture) the moment a flag was added,
            so management happens in a plain Alert instead. Dragging stays on
            Android; on iPhone "Move here" moves the flag to the map centre. */}
        {checkpoints.map((point, index) => {
          if (point.isReached) {
            // Done: a small check where the flag was, so you can see your progress.
            return (
              <Marker
                key={`${point.id}_done`}
                tracksViewChanges={false}
                coordinate={{ latitude: point.latitude, longitude: point.longitude }}
                anchor={{ x: 0.5, y: 0.5 }}
                zIndex={650}
                accessibilityLabel={`Checkpoint ${index + 1}, reached`}
              >
                <View style={styles.flagDone}>
                  <Ionicons name="checkmark" size={16} color={KARELA.color.onBright} />
                </View>
              </Marker>
            );
          }

          return (
            <Marker
              key={point.id}
              // Static picture: don't redraw it every frame (QA M2).
              tracksViewChanges={false}
              draggable={Platform.OS === "android"}
              coordinate={{ latitude: point.latitude, longitude: point.longitude }}
              // Bottom of the pin = the spot (matches the placement indicator).
              anchor={{ x: 0.5, y: 1 }}
              centerOffset={{ x: 0, y: -29 }}
              onDragEnd={(e) => {
                moveCheckpoint(index, e.nativeEvent.coordinate, currentLocation);
              }}
              onPress={() => {
                Alert.alert(`Checkpoint ${index + 1}`, "Move it to a new spot or delete it.", [
                  { text: "Cancel", style: "cancel" },
                  {
                    text: "Move",
                    onPress: () => {
                      // Centre the map on this flag, then let the user drag.
                      mapRef.current?.animateCamera(
                        { center: { latitude: point.latitude, longitude: point.longitude } },
                        { duration: 300 },
                      );
                      mapCenter.current = { latitude: point.latitude, longitude: point.longitude };
                      setPlacing({ mode: "move", index });
                    },
                  },
                  {
                    text: "Delete flag",
                    style: "destructive",
                    onPress: () => deleteCheckpoint(index, currentLocation),
                  },
                ]);
              }}
              accessibilityLabel={`Checkpoint ${index + 1}`}
            >
              <View style={{ alignItems: "center" }}>
                <View style={styles.checkpointLabel}>
                  <Text style={styles.checkpointText}>{index + 1}</Text>
                </View>
                <Ionicons name="flag" size={36} color={KARELA.color.gold} />
              </View>
            </Marker>
          );
        })}

        {/* CIVIC NODE MARKERS */}
        {nearbyNodes.map((node) => (
          <Marker
            // Keyed by status too, so a changed badge is drawn once more (QA M2).
            key={`${node.id}_${node.status}`}
            tracksViewChanges={false}
            coordinate={{ latitude: node.latitude, longitude: node.longitude }}
            anchor={{ x: 0.5, y: 0.5 }}
            zIndex={400}
            onPress={() => setSelectedNode(node)}
          >
            {/* Status is shown by the badge shape as well as the colour (check = verified,
                clock = aging, dots = pending), so it doesn't depend on telling colours apart. */}
            <View style={{ width: 38, height: 38, justifyContent: "center", alignItems: "center" }}>
              <View style={{
                width: 28,
                height: 28,
                borderRadius: 14,
                backgroundColor: node.status === "verified" ? KARELA.color.brand : node.status === "aging" ? KARELA.color.civic : KARELA.color.textMuted,
                borderWidth: 2,
                borderColor: KARELA.color.textPrimary,
                justifyContent: "center",
                alignItems: "center",
              }}>
                <Ionicons
                  name={
                    node.category === "trash" ? "trash" :
                    node.category === "flooding" ? "water" :
                    node.category === "damaged_infrastructure" ? "construct" :
                    node.category === "unsafe_area" ? "alert-circle" : "warning"
                  }
                  size={14}
                  color={KARELA.color.onBright}
                />
              </View>
              <View style={{
                position: "absolute",
                top: 0,
                right: 0,
                width: 16,
                height: 16,
                borderRadius: 8,
                backgroundColor: KARELA.color.bg,
                borderWidth: 1,
                borderColor: KARELA.color.textPrimary,
                justifyContent: "center",
                alignItems: "center",
              }}>
                <Ionicons
                  name={node.status === "verified" ? "checkmark" : node.status === "aging" ? "time" : "ellipsis-horizontal"}
                  size={10}
                  color={KARELA.color.textPrimary}
                />
              </View>
            </View>
          </Marker>
        ))}
      </MapView>

      {/* Credit for the walking route (QA M-15, FOSSGIS usage rules) */}
      {questPath.length > 1 && (
        <Text style={styles.routeCredit} pointerEvents="none">
          {ROUTE_ATTRIBUTION}
        </Text>
      )}

      {/* HUD */}
      {isRacing && (
        <RunHUD
          meters={physicalMeters}
          seconds={elapsedTime}
          avgPaceS={avgPaceS}
          speedKmh={currentSpeed ?? 0}
          gps={gpsQuality(gpsAccuracy, !!currentLocation)}
          paused={isPaused}
          inVehicle={inVehicle}
          noSteps={noSteps}
          ghostGapM={ghostGapM}
          resonance={resonance ? { role: resonance.currentRole, stamina: resonance.staminaScore } : undefined}
          flags={
            checkpoints.length > 0
              ? { reached: checkpoints.filter((f) => f.isReached).length, total: checkpoints.length }
              : undefined
          }
        />
      )}

      {/* Route editing remains available during a run. */}
      {!placing && (
        <>
          {!isRacing && (<>
          <IconButton
            icon="chevron-down"
            label="Close"
            onPress={() => router.back()}
            style={styles.backButton}
          />

          <IconButton
            icon="compass-outline"
            label="Point the map north"
            onPress={() => changeCameraHeading("N", currentLocation)}
            style={[styles.rightButtonBase, styles.compassButton]}
          />

          <IconButton
            icon="flash"
            label={isGhostEnabled ? `Hide ${ghostLabel}` : `Race ${ghostLabel}`}
            iconColor={isGhostEnabled ? KARELA.color.aqua : undefined}
            onPress={toggleGhost}
            style={[styles.rightButtonBase, styles.ghostButton]}
            accessibilityState={{ selected: isGhostEnabled }}
          />

          </>)}
          <View style={[styles.rightButtonBase, styles.flagSpawner, isRacing && { top: undefined, bottom: KARELA.space.xxxl + KARELA.tap * 4 }]}>
            <IconButton icon="flag-outline" label="Add a checkpoint" onPress={handleSpawnFlag} />
            {checkpoints.length > 0 && (
              <View style={styles.flagCountBadge} pointerEvents="none">
                <Text style={styles.flagCountText}>{checkpoints.length}</Text>
              </View>
            )}
          </View>
        </>      )}

      {/* CIVIC HUD — Resonance indicator + Report FAB + Report sheet */}
      {!placing && (
      <CivicHUD
        isRacing={isRacing}
        resonance={resonance}
        // Reports nearby that need someone: pending ones need more reports,
        // aging ones need a "still there?" check.
        needsCheckCount={
          nearbyNodes.filter((n) => n.status === "pending" || n.status === "aging").length
        }
        onSubmitReport={handleCivicReport}
      />
      )}

      {/* RECENTER: back to you after looking around the map mid-run */}
      {isRacing && movedMapAt !== null && !placing && (
        <View style={styles.recenterWrap}>
          <IconButton icon="locate" label="Back to my location" tone="brand" size={52} onPress={recenter} />
        </View>
      )}

      {/* CIVIC QUEST CARD: "Still there?" while passing one, else an offer */}
      {!selectedNode && (questCheck || questOffer) && (
        <CivicQuestCard
          key={(questCheck ?? questOffer)!.id + (questCheck ? "-check" : "-offer")}
          kind={questCheck ? "check" : "offer"}
          category={(questCheck ?? questOffer)!.category}
          meters={(questCheck ?? questOffer)!.meters}
          bottom={isRacing ? 230 : 330}
          onYes={() => (questCheck ? confirmPassing(questCheck.id) : acceptQuest(questOffer!))}
          onSkip={() => (questCheck ? answerQuest(questCheck.id) : decideQuest(questOffer!.id))}
        />
      )}

      {/* NODE DETAIL MODAL */}
      <NodeDetailModal
        visible={!!selectedNode}
        node={selectedNode}
        onClose={() => setSelectedNode(null)}
        onReconfirm={handleReconfirm}
        onAddToRoute={(n) => acceptQuest(n)}
      />

      {/* PLACEMENT INDICATOR: the flag's pole tip marks the exact spot */}
      {placing && (
        <View style={styles.placeOverlay} pointerEvents="none">
          <View style={styles.placePin}>
            <Ionicons name="flag" size={40} color={KARELA.color.gold} />
          </View>
          <View style={styles.placeDot} />
        </View>
      )}

      {/* ACTION BUTTON (box-none: drags on either side reach the map) */}
      <View style={[styles.buttonContainer, keyboardH > 0 && { bottom: keyboardH + KARELA.space.md }]} pointerEvents="box-none">
        {placing ? (
          <View style={styles.placeBar}>
            <Text style={styles.placeTitle}>
              {placing.mode === "add" ? "Place a checkpoint" : `Move checkpoint ${placing.index + 1}`}
            </Text>
            <Text style={styles.placeHint}>Drag the map to put the flag where you want it.</Text>
            {placing.mode === "add" && saveName === null && savedPlaces.length > 0 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.placeChipsRow}
                keyboardShouldPersistTaps="handled"
              >
                {savedPlaces.map((p) => (
                  <Chip
                    key={p.id}
                    label={p.name}
                    icon={PLACE_ICON[p.kind]}
                    accessibilityLabel={`Add a flag at ${p.name}`}
                    onPress={() => addPlaceFlag(p)}
                  />
                ))}
              </ScrollView>
            )}
            {saveName !== null ? (
              <View style={styles.saveSpot}>
                <Field label="Save this spot as" value={saveName} onChangeText={setSaveName} placeholder="Home" maxLength={30} />
                <View style={styles.placeChips}>
                  {PLACE_PRESETS.map((n) => (
                    <Chip key={n.name} label={n.name} selected={saveName === n.name} onPress={() => setSaveName(n.name)} />
                  ))}
                </View>
                <View style={styles.placeActions}>
                  <Button label="Back" variant="secondary" size="sm" onPress={() => setSaveName(null)} style={{ flex: 1 }} block />
                  <Button label="Save place" icon="bookmark" size="sm" onPress={saveSpot} style={{ flex: 1.4 }} block disabled={!saveName.trim()} />
                </View>
              </View>
            ) : (
              <>
            {placing.mode === "add" && (
              <Button
                label="Save this spot as a place"
                icon="bookmark-outline"
                variant="link"
                size="sm"
                onPress={() => setSaveName("")}
                style={styles.saveSpotLink}
              />
            )}
            <View style={styles.placeActions}>
              <Button label="Cancel" variant="secondary" size="sm" onPress={() => { setPlacing(null); setSaveName(null); }} style={{ flex: 1 }} block />
              <Button
                label={placing.mode === "add" ? "Place flag here" : "Move flag here"}
                icon="flag"
                size="sm"
                onPress={confirmPlacement}
                style={{ flex: 1.4 }}
                block
              />
            </View>
              </>
            )}
          </View>
        ) : (
          isRacing ? (
            isPaused ? (
              <View style={styles.pausedControls}>
                <Button label="Resume" icon="play" size="lg" onPress={togglePause} style={{ flex: 1 }} block />
                <HoldButton label="Hold to finish" icon="stop" size={60} onComplete={handleStopRace} />
              </View>
            ) : (
              <IconButton icon="pause" label="Pause" size={76} onPress={togglePause} />
            )
          ) : (
            <Glass live radius={KARELA.corner.hero} style={styles.readySheet}>
              <View style={styles.readyRow}>
                <Ionicons name="navigate" size={14} color={GPS_COLOR[gpsQuality(gpsAccuracy, !!currentLocation)]} />
                <Text style={styles.readyText}>{GPS_LABEL[gpsQuality(gpsAccuracy, !!currentLocation)]}</Text>
              </View>
              <Button
                label={availableGhost ? ghostLabel + (isGhostEnabled ? ": on" : ": off") : "Loading ghost"}
                variant="secondary" size="sm" block icon="flash"
                disabled={!availableGhost}
                accessibilityRole="switch"
                accessibilityState={{ checked: isGhostEnabled }}
                onPress={toggleGhost}
                style={{ marginTop: KARELA.space.md }}
              />
              {isAndroidExpoGo() && (
                <Text style={{ ...KARELA.text.callout, color: KARELA.color.textSecondary, marginTop: KARELA.space.sm }}>
                  Expo Go: GPS tracking only. Keep Karela on screen; step tracking is unavailable.
                </Text>
              )}
              <Button label="Start run" icon="play" size="lg" block onPress={handleStartRace} style={{ marginTop: KARELA.space.md }} />
            </Glass>
          )
        )}
      </View>

      {flagMoment && (
        <FlagReached
          key={flagMoment.id}
          reached={flagMoment.reached}
          total={flagMoment.total}
          onDone={() => setFlagMoment(null)}
        />
      )}

      {counting && <Countdown onDone={beginRun} />}
    </View>
  );
}
