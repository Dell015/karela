/**
 * Civic Quests (the paper): verified hazards along the user's route, offered
 * as checkpoints the user can accept or decline, and a one-tap "Still there?"
 * when a runner passes one. Pure functions; the run screen keeps the state.
 * Tested in tests/run/civicQuests.test.ts.
 */
import { distanceToPath, metersBetween, type Coordinate } from "@/services/tracker/GhostEngine";

/** A hazard that can be a Civic Quest: verified, or verified and getting old. */
export type QuestNode = Coordinate & { id: string; status: string; category: string };

/** How far from the planned flag path a hazard counts as "along the route". */
export const QUEST_ROUTE_M = 150;
/** With no flags, how far from the runner a hazard is offered. */
export const QUEST_NEARBY_M = 300;
/** Close enough to ask "Still there?" (the consensus radius). */
export const PASS_RADIUS_M = 25;

export const isQuestNode = (n: { status: string }) => n.status === "verified" || n.status === "aging";

/**
 * The next hazard to offer as a Civic Quest, or null: the nearest verified
 * hazard along the planned route (or near the runner when there are no
 * flags) that the user hasn't accepted or declined yet.
 */
export const nextQuestOffer = <N extends QuestNode>(
  nodes: readonly N[],
  user: Coordinate | null,
  plannedPath: readonly Coordinate[],
  decided: ReadonlySet<string>,
): (N & { meters: number }) | null => {
  if (!user) return null;
  const onRoute = plannedPath.length > 1;
  let best: (N & { meters: number }) | null = null;
  for (const n of nodes) {
    if (!isQuestNode(n) || decided.has(n.id)) continue;
    const near = onRoute ? distanceToPath(n, plannedPath) <= QUEST_ROUTE_M : metersBetween(user, n) <= QUEST_NEARBY_M;
    if (!near) continue;
    const meters = metersBetween(user, n);
    if (meters <= PASS_RADIUS_M) continue; // already there: "Still there?" handles it
    if (!best || meters < best.meters) best = { ...n, meters };
  }
  return best;
};

/** The verified hazard the runner is passing right now, if not answered yet. */
export const passingQuest = <N extends QuestNode>(
  nodes: readonly N[],
  user: Coordinate | null,
  answered: ReadonlySet<string>,
): (N & { meters: number }) | null => {
  if (!user) return null;
  let best: (N & { meters: number }) | null = null;
  for (const n of nodes) {
    if (!isQuestNode(n) || answered.has(n.id)) continue;
    const meters = metersBetween(user, n);
    if (meters <= PASS_RADIUS_M && (!best || meters < best.meters)) best = { ...n, meters };
  }
  return best;
};
