import { Block, confirm, g, useAction } from "@/components/guild/shared";
import { Button, Chip } from "@/components/ui/Button";
import { Field } from "@/components/ui/Sheet";
import { EmptyState, Skeleton } from "@/components/ui/kit";
import {
  cancelCleanup,
  Cleanup,
  formatMeetAt,
  hourLabel,
  joinCleanup,
  listCleanups,
  MEET_HOURS,
  meetAt,
  nextDays,
  planCleanup,
} from "@/services/cleanups";
import { CivicNode, getCategoryLabel, getNearbyNodes } from "@/services/engines/CivicEngine";
import { errorMessage } from "@/services/rpc";
import { SquadState } from "@/services/squads";
import { KARELA } from "@/styles/designSystem";
import * as Location from "expo-location";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Linking, StyleSheet, Text, View } from "react-native";

/** Verified hazards this close can be picked for a cleanup. */
const PLAN_RADIUS_M = 3000;
const DAYS_AHEAD = 7;

type Spot = { latitude: number; longitude: number };

/** Last known fix first (instant, no GPS warm-up), then a fresh one. */
const whereAmI = async (): Promise<Spot | null> => {
  const { status } = await Location.requestForegroundPermissionsAsync();
  if (status !== "granted") return null;
  const last = await Location.getLastKnownPositionAsync({ maxAge: 30 * 60 * 1000 }).catch(() => null);
  const fix = last ?? (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }).catch(() => null));
  return fix ? { latitude: fix.coords.latitude, longitude: fix.coords.longitude } : null;
};

const openInMaps = (c: Spot) =>
  Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${c.latitude},${c.longitude}`).catch(() => {});

/**
 * Community cleanups (the paper's "Discover a Group ... join community
 * cleanup activities"). Anyone can see cleanups within 10 km and say they're
 * going. Squad leaders and co-leaders can plan one at a verified hazard.
 * Nothing here pays XP: joining is the user's own choice.
 */
export const CleanupsTab = ({ squad }: { squad: SquadState }) => {
  const { busy, run } = useAction();
  const [spot, setSpot] = useState<Spot | null>(null);
  const [cleanups, setCleanups] = useState<Cleanup[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const officer = !!squad.squad && (squad.my_role === "leader" || squad.my_role === "co_leader");

  const load = useCallback(async () => {
    setError(null);
    try {
      const here = await whereAmI();
      if (!here) {
        setError("Turn on location to see cleanups near you.");
        setCleanups([]);
        return;
      }
      setSpot(here);
      setCleanups(await listCleanups(here.latitude, here.longitude));
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Swap in one updated cleanup (or drop it when cancelled).
  const put = (next: Cleanup | null, id: string) =>
    setCleanups((list) => (list ?? []).flatMap((c) => (c.id !== id ? [c] : next ? [next] : [])));

  return (
    <>
      <Text style={[g.body, { marginTop: KARELA.space.xl }]}>
        Neighbours clearing a hazard together. You see how many are going, never who.
      </Text>

      <Block icon="civic" title="Cleanups near you">
        {cleanups === null && !error && <Skeleton height={64} radius={KARELA.corner.card} />}
        {error && (
          <View style={{ gap: KARELA.space.sm, alignItems: "flex-start" }}>
            <Text style={g.body}>{error}</Text>
            <Button label="Try again" variant="secondary" size="sm" onPress={load} />
          </View>
        )}
        {cleanups?.length === 0 && !error && (
          <EmptyState icon="leaf-outline" title="No cleanups planned nearby"
            body={officer ? "Plan one below at a hazard your neighbours verified." : "A squad leader can plan one at a verified hazard."} />
        )}
        {cleanups?.map((c, i) => (
          <View key={c.id} style={[s.row, i > 0 && s.rule]}>
            <Text style={[g.body, g.strong]}>{getCategoryLabel(c.category)} cleanup</Text>
            <Text style={g.muted}>{formatMeetAt(c.meet_at)} · hosted by {c.host}</Text>
            {c.note ? <Text style={[g.body, { marginTop: 4 }]}>{c.note}</Text> : null}
            <Text style={[g.muted, { marginTop: 4 }]}>
              {c.going} going{c.i_am_going ? ", including you" : ""}
            </Text>
            <View style={g.rowButtons}>
              {c.i_am_going ? (
                <Button label="I can't go" size="sm" variant="secondary" loading={busy === `go-${c.id}`}
                  onPress={async () => put(await run(`go-${c.id}`, () => joinCleanup(c.id, false)), c.id)} />
              ) : (
                <Button label="I'm going" size="sm" variant="civic" loading={busy === `go-${c.id}`}
                  onPress={async () => put(await run(`go-${c.id}`, () => joinCleanup(c.id, true)), c.id)} />
              )}
              <Button label="Map" size="sm" variant="secondary" onPress={() => openInMaps(c)} />
              {c.can_cancel && (
                <Button label="Cancel cleanup" size="sm" variant="link" loading={busy === `x-${c.id}`}
                  onPress={() => confirm("Cancel this cleanup?", "Everyone going will see it's off.", "Cancel cleanup",
                    async () => { if (await run(`x-${c.id}`, () => cancelCleanup(c.id))) put(null, c.id); })} />
              )}
            </View>
          </View>
        ))}
      </Block>

      {officer && spot && (
        <PlanCleanup spot={spot} onPlanned={(c) => setCleanups((list) => [...(list ?? []), c].sort((a, b) => a.meet_at.localeCompare(b.meet_at)))} />
      )}
    </>
  );
};

/** Squad leader or co-leader: pick a verified hazard, a day and a time. */
const PlanCleanup = ({ spot, onPlanned }: { spot: Spot; onPlanned: (c: Cleanup) => void }) => {
  const { busy, run } = useAction();
  const [nodes, setNodes] = useState<CivicNode[] | null>(null);
  const [nodeId, setNodeId] = useState<string | null>(null);
  const days = useMemo(() => nextDays(DAYS_AHEAD), []);
  const [day, setDay] = useState(0);
  const [hour, setHour] = useState(MEET_HOURS[0]);
  const [note, setNote] = useState("");

  useEffect(() => {
    getNearbyNodes(spot.latitude, spot.longitude, PLAN_RADIUS_M)
      .then((all) => setNodes(all.filter((n) => n.status === "verified" || n.status === "aging").slice(0, 8)))
      .catch(() => setNodes([]));
  }, [spot.latitude, spot.longitude]);

  const plan = async () => {
    if (!nodeId) return;
    const made = await run("plan", () => planCleanup(nodeId, meetAt(days[day], hour), note), "Cleanup not planned");
    if (made) {
      onPlanned(made);
      setNodeId(null);
      setNote("");
    }
  };

  return (
    <Block icon="squad" title="Plan a cleanup">
      <Text style={g.muted}>Where</Text>
      {nodes === null && <Skeleton height={36} radius={18} style={{ marginTop: KARELA.space.sm }} />}
      {nodes?.length === 0 && <Text style={g.empty}>No verified hazards within 3 km yet.</Text>}
      <View style={s.chips}>
        {nodes?.map((n) => (
          <Chip key={n.id} selected={nodeId === n.id} onPress={() => setNodeId(n.id)}
            label={`${getCategoryLabel(n.category)}${n.zone_name ? `, ${n.zone_name}` : ""}`} />
        ))}
      </View>

      <Text style={[g.muted, { marginTop: KARELA.space.md }]}>Day</Text>
      <View style={s.chips}>
        {days.map((d, i) => (
          <Chip key={i} selected={day === i} onPress={() => setDay(i)}
            label={i === 0 ? "Tomorrow" : d.toLocaleDateString(undefined, { weekday: "short", day: "numeric" })} />
        ))}
      </View>

      <Text style={[g.muted, { marginTop: KARELA.space.md }]}>Time</Text>
      <View style={s.chips}>
        {MEET_HOURS.map((h) => (
          <Chip key={h} selected={hour === h} onPress={() => setHour(h)} label={hourLabel(h)} />
        ))}
      </View>

      <Field label="Note (optional)" value={note} onChangeText={setNote} maxLength={280} multiline
        placeholder="For example: Bring gloves and a sack" wrapStyle={{ marginTop: KARELA.space.md }} />
      <Button label="Plan cleanup" size="sm" variant="civic" style={{ marginTop: KARELA.space.md }}
        loading={busy === "plan"} disabled={!nodeId} onPress={plan} />
    </Block>
  );
};

const s = StyleSheet.create({
  row: { paddingVertical: KARELA.space.md },
  rule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: KARELA.glass.edge },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: KARELA.space.sm, marginTop: KARELA.space.sm },
});
