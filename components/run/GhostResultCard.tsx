import { Card } from "@/components/ui";
import { gapText, summarizeGhost } from "@/services/ghostSummary";
import type { GhostTrace, GhostType } from "@/services/runOutbox";
import { clockText } from "@/services/runMath";
import { KARELA } from "@/styles/designSystem";
import React, { useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import Svg, { ClipPath, Defs, Line, Path, Rect } from "react-native-svg";

const CHART_H = 96;
const MAX_POINTS = 120;

/**
 * "You vs your ghost" on the summary screen: a plain headline, two numbers,
 * and a chart of your lead over the run. Above the middle line (lime) you
 * were ahead; below it (aqua, the ghost's colour) the ghost was.
 */
export const GhostResultCard = ({
  trace,
  type,
  meters,
  seconds,
}: {
  trace: GhostTrace;
  type: GhostType | null;
  meters: number;
  seconds: number;
}) => {
  const sum = useMemo(() => summarizeGhost(trace, type), [trace, type]);
  const [width, setWidth] = useState(0);

  const chart = useMemo(() => {
    const raw = trace.samples;
    if (width <= 0 || raw.length < 2) return null;
    // Thin to at most MAX_POINTS so a long run stays light to draw.
    const step = Math.max(1, Math.ceil(raw.length / MAX_POINTS));
    const pts = raw.filter((_, i) => i % step === 0 || i === raw.length - 1);
    const t0 = pts[0][0];
    const t1 = pts[pts.length - 1][0];
    const span = Math.max(1, t1 - t0);
    const top = Math.max(5, ...pts.map((p) => Math.abs(p[1])));
    const x = (t: number) => ((t - t0) / span) * width;
    const y = (lead: number) => CHART_H / 2 - (lead / top) * (CHART_H / 2 - 4);
    const line = pts.map((p, i) => `${i ? "L" : "M"}${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join(" ");
    const area = `${line} L${x(t1).toFixed(1)},${CHART_H / 2} L0,${CHART_H / 2} Z`;
    return { line, area, top };
  }, [trace.samples, width]);

  const yourTime = clockText(seconds);
  const ghostTime = trace.ghostSeconds != null ? clockText(trace.ghostSeconds) : null;

  return (
    <Card style={s.card}>
      <Text style={s.kicker}>You vs your ghost</Text>
      <Text style={[s.headline, sum.result === "won" && s.won]} accessibilityRole="header">
        {sum.headline}
      </Text>

      {chart && (
        <View
          accessible
          accessibilityLabel={`Chart of your lead over the run. You were ahead for ${sum.aheadPct}% of it.`}
        >
          <Svg width={width} height={CHART_H}>
            <Defs>
              <ClipPath id="ahead">
                <Rect x={0} y={0} width={width} height={CHART_H / 2} />
              </ClipPath>
              <ClipPath id="behind">
                <Rect x={0} y={CHART_H / 2} width={width} height={CHART_H / 2} />
              </ClipPath>
            </Defs>
            <Path d={chart.area} fill={KARELA.color.brand} fillOpacity={0.22} clipPath="url(#ahead)" />
            <Path d={chart.area} fill={KARELA.color.aqua} fillOpacity={0.22} clipPath="url(#behind)" />
            <Line x1={0} x2={width} y1={CHART_H / 2} y2={CHART_H / 2} stroke={KARELA.color.textMuted} strokeWidth={1} strokeDasharray="3 4" />
            <Path d={chart.line} stroke={KARELA.color.brand} strokeWidth={2.5} fill="none" strokeLinejoin="round" clipPath="url(#ahead)" />
            <Path d={chart.line} stroke={KARELA.color.aqua} strokeWidth={2.5} fill="none" strokeLinejoin="round" clipPath="url(#behind)" />
          </Svg>
          <View style={s.axis}>
            <Text style={s.axisText}>You ahead</Text>
            <Text style={s.axisText}>±{gapText(chart.top)}</Text>
          </View>
        </View>
      )}
      {/* Measured once, then the chart fills the card's width. */}
      <View style={s.measure} onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))} />

      <View style={s.row}>
        <View style={s.stat}>
          <Text style={s.statValue}>{sum.aheadPct}%</Text>
          <Text style={s.statLabel}>of the run ahead of {sum.ghostName}</Text>
        </View>
        <View style={s.stat}>
          <Text style={s.statValue}>{ghostTime ?? "--"}</Text>
          <Text style={s.statLabel}>
            {ghostTime
              ? `the ghost's time for your ${(meters / 1000).toFixed(2)} km (you: ${yourTime})`
              : "the ghost's best run was shorter than this one"}
          </Text>
        </View>
      </View>
    </Card>
  );
};

const s = StyleSheet.create({
  card: { marginTop: KARELA.space.lg, gap: KARELA.space.md },
  kicker: { ...KARELA.text.callout, color: KARELA.color.textMuted },
  headline: { ...KARELA.text.headline, color: KARELA.color.textPrimary },
  won: { color: KARELA.color.brand },
  measure: { height: 0, alignSelf: "stretch" },
  axis: { flexDirection: "row", justifyContent: "space-between", marginTop: 2 },
  axisText: { ...KARELA.text.caption, color: KARELA.color.textMuted },
  row: { flexDirection: "row", gap: KARELA.space.lg },
  stat: { flex: 1 },
  statValue: { ...KARELA.text.statSm, color: KARELA.color.textPrimary },
  statLabel: { ...KARELA.text.caption, color: KARELA.color.textMuted, marginTop: 2 },
});
