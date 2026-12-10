import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useState } from "react";

/**
 * Saved places (Home, Gym, School, ...) the user can drop on a route as flags.
 *
 * Stored ONLY on this phone, per account, like Privacy Zones: where someone
 * lives or studies is personal location data (RA 10173), so it never goes
 * to Karela's servers. Deleting the account clears it (services/account.ts).
 */

export type PlaceKind = "home" | "gym" | "school" | "work" | "other";

export interface SavedPlace {
  id: string;
  name: string;
  kind: PlaceKind;
  latitude: number;
  longitude: number;
}

export const MAX_SAVED_PLACES = 10;

/** Quick names offered when saving, with their kind. */
export const PLACE_PRESETS: { name: string; kind: PlaceKind }[] = [
  { name: "Home", kind: "home" },
  { name: "Gym", kind: "gym" },
  { name: "School", kind: "school" },
  { name: "Work", kind: "work" },
];

/** Ionicons name for each kind. */
export const PLACE_ICON: Record<PlaceKind, "home" | "barbell" | "school" | "briefcase" | "location"> = {
  home: "home",
  gym: "barbell",
  school: "school",
  work: "briefcase",
  other: "location",
};

/** A name typed as "home", "Gym ", ... gets that kind; anything else is "other". */
export const kindForName = (name: string): PlaceKind =>
  PLACE_PRESETS.find((p) => p.name.toLowerCase() === name.trim().toLowerCase())?.kind ?? "other";

const KEY = "karela.savedPlaces.v1";
type Store = Record<string, SavedPlace[]>;

let cache: Store | null = null;
const listeners = new Set<() => void>();

const valid = (p: unknown): p is SavedPlace => {
  const x = p as SavedPlace;
  return (
    !!x &&
    typeof x.id === "string" &&
    typeof x.name === "string" &&
    Number.isFinite(x.latitude) &&
    Number.isFinite(x.longitude) &&
    Math.abs(x.latitude) <= 90 &&
    Math.abs(x.longitude) <= 180
  );
};

const load = async (): Promise<Store> => {
  if (cache) return cache;
  try {
    const raw = await AsyncStorage.getItem(KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    const store: Store = {};
    if (parsed && typeof parsed === "object") {
      for (const [uid, list] of Object.entries(parsed)) {
        if (Array.isArray(list)) {
          store[uid] = list.filter(valid).map((p) => ({ ...p, kind: p.kind ?? kindForName(p.name) }));
        }
      }
    }
    cache = store;
  } catch (e) {
    console.warn("Saved places read failed:", e);
    cache = {};
  }
  return cache;
};

const save = async (store: Store) => {
  cache = store;
  listeners.forEach((l) => l());
  await AsyncStorage.setItem(KEY, JSON.stringify(store));
};

export const getSavedPlaces = async (uid: string): Promise<SavedPlace[]> => (await load())[uid] ?? [];

/** Adds a place. Throws an Error with a message safe to show. */
export const addSavedPlace = async (
  uid: string,
  name: string,
  at: { latitude: number; longitude: number },
): Promise<SavedPlace> => {
  const label = name.trim().slice(0, 30);
  if (!label) throw new Error("Give the place a name, like Home.");
  const store = { ...(await load()) };
  const list = store[uid] ?? [];
  if (list.length >= MAX_SAVED_PLACES) {
    throw new Error(`You have ${MAX_SAVED_PLACES} saved places, the most Karela keeps. Remove one first.`);
  }
  const place: SavedPlace = {
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: label,
    kind: kindForName(label),
    latitude: at.latitude,
    longitude: at.longitude,
  };
  store[uid] = [...list, place];
  await save(store);
  return place;
};

export const renameSavedPlace = async (uid: string, id: string, name: string) => {
  const label = name.trim().slice(0, 30);
  if (!label) throw new Error("A place needs a name.");
  const store = { ...(await load()) };
  store[uid] = (store[uid] ?? []).map((p) => (p.id === id ? { ...p, name: label, kind: kindForName(label) } : p));
  await save(store);
};

export const removeSavedPlace = async (uid: string, id: string) => {
  const store = { ...(await load()) };
  store[uid] = (store[uid] ?? []).filter((p) => p.id !== id);
  await save(store);
};

/** Forget this account's places (account deletion). */
export const clearSavedPlaces = async (uid: string) => {
  const store = { ...(await load()) };
  delete store[uid];
  await save(store);
};

/** Live list for one account; empty until loaded. */
export const useSavedPlaces = (uid: string | undefined): SavedPlace[] => {
  const [places, setPlaces] = useState<SavedPlace[]>(() => (uid && cache ? cache[uid] ?? [] : []));
  useEffect(() => {
    if (!uid) return;
    let alive = true;
    const refresh = () => {
      getSavedPlaces(uid).then((p) => alive && setPlaces(p));
    };
    listeners.add(refresh);
    refresh();
    return () => {
      alive = false;
      listeners.delete(refresh);
    };
  }, [uid]);
  return uid ? places : [];
};
