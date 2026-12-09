import { callRpc } from "@/services/rpc";

/**
 * Community cleanups (supabase/26_groups_and_cleanups.sql). A squad leader
 * or co-leader plans one at a verified hazard; anyone nearby can say they're
 * going. Only the number going is shared, never who.
 */
export interface Cleanup {
  id: string;
  category: string;
  latitude: number;
  longitude: number;
  meet_at: string;
  note: string | null;
  /** the squad hosting it */
  host: string;
  going: number;
  i_am_going: boolean;
  can_cancel: boolean;
}

export const listCleanups = (latitude: number, longitude: number) =>
  callRpc<Cleanup[]>("list_cleanups", { p_latitude: latitude, p_longitude: longitude });
export const planCleanup = (nodeId: string, meetAt: Date, note: string) =>
  callRpc<Cleanup>("plan_cleanup", { p_node: nodeId, p_meet_at: meetAt.toISOString(), p_note: note.trim() || null });
export const joinCleanup = (id: string, going: boolean) =>
  callRpc<Cleanup>("join_cleanup", { p_cleanup: id, p_going: going });
export const cancelCleanup = (id: string) => callRpc<Cleanup>("cancel_cleanup", { p_cleanup: id });

export { formatMeetAt, hourLabel, MEET_HOURS, meetAt, nextDays } from "@/services/cleanupTimes";
