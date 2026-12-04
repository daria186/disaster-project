import { test } from "node:test";
import assert from "node:assert/strict";
import {
  allFilters,
  barWidths,
  clusterLabel,
  formatStepMeta,
  segmentsAt,
  stepById,
  stepTimeLabel,
  timelineItems,
  TIMELINES,
  type SegmentCollection,
  type SegmentProps,
} from "./model.ts";

const seg = (id: string, p: Partial<SegmentProps>) => ({
  type: "Feature" as const,
  id,
  properties: {
    id, name: id, route: "R", roadType: "local", severity: "clear", damageTypes: ["flooding"], reports: 1,
    reportedAt: "2026-11-04T11:00:00-05:00", forecast: false, ...p,
  } as SegmentProps,
  geometry: { type: "LineString" as const, coordinates: [[0, 0], [1, 1]] as [number, number][] },
});
const stateOf = (fc: SegmentCollection, step: string, id: string) =>
  segmentsAt(fc, allFilters(), step).find((s) => s.properties.id === id)?.properties.state;

test("complete version: 20 assessments from Nov 3 to the final one on Nov 12, 6 PM", () => {
  const steps = TIMELINES.complete;
  assert.equal(steps.length, 20);
  assert.deepEqual(steps.slice(0, 3).map((s) => s.kind), ["before", "disaster", "after"]);
  assert.ok(steps.slice(3).every((s) => s.kind === "hourly"));
  assert.equal(steps.at(-1)!.time, "2026-11-12T18:00:00-05:00");
  assert.equal(formatStepMeta(steps.at(-1)!.id), "UPDATED NOV 12, 6:00 PM");
});

test("forecast version: before, disaster, post-event, then forecast points to 8 AM", () => {
  const steps = TIMELINES.forecast;
  assert.deepEqual(steps.map((s) => s.kind), ["before", "disaster", "after", ...Array(7).fill("forecast")]);
  assert.equal(stepById("f08").time, "2026-11-05T08:00:00-05:00");
});

test("a segment's history changes its state at each later assessment", () => {
  const fc: SegmentCollection = {
    type: "FeatureCollection",
    features: [
      seg("a", { severity: "critical", history: [{ at: "2026-11-05T03:00:00-05:00", severity: "high" }, { at: "2026-11-12T18:00:00-05:00", severity: "clear" }] }),
    ],
  };
  assert.equal(stateOf(fc, "after", "a"), "critical");
  assert.equal(stateOf(fc, "h0502", "a"), "critical");
  assert.equal(stateOf(fc, "h0503", "a"), "high");
  assert.equal(stateOf(fc, "h0517", "a"), "high");
  assert.equal(stateOf(fc, "h1218", "a"), "clear");
});

test("forecast points show the post-event state plus predicted damage, never later history", () => {
  const fc: SegmentCollection = {
    type: "FeatureCollection",
    features: [
      seg("a", { severity: "critical", history: [{ at: "2026-11-05T02:00:00-05:00", severity: "clear" }] }),
      seg("p", { severity: "high", forecast: true, reportedAt: "2026-11-05T03:00:00-05:00" }),
    ],
  };
  assert.equal(stateOf(fc, "f04", "a"), "critical");
  assert.equal(stateOf(fc, "f02", "p"), "clear");
  assert.equal(stateOf(fc, "f04", "p"), "high");
  assert.equal(stateOf(fc, "h0504", "p"), "clear", "predictions never show in the complete version");
});

test("runs of hourly assessments with no change collapse into one cluster", () => {
  const fc: SegmentCollection = {
    type: "FeatureCollection",
    features: [
      seg("a", {
        severity: "critical",
        history: [
          { at: "2026-11-05T02:00:00-05:00", severity: "high" },
          { at: "2026-11-05T03:00:00-05:00", severity: "moderate" },
          { at: "2026-11-05T04:00:00-05:00", severity: "critical" },
          ...[12, 13, 14, 15, 16, 17].map((h, i) => ({ at: `2026-11-05T${h}:00:00-05:00`, severity: (["high", "moderate"] as const)[i % 2] })),
          { at: "2026-11-12T18:00:00-05:00", severity: "clear" },
        ],
      }),
    ],
  };
  const items = timelineItems(fc, TIMELINES.complete);
  const clusters = items.filter((i) => i.kind === "cluster");
  assert.equal(clusters.length, 1);
  assert.deepEqual(clusters[0].steps.map((s) => s.id), ["h0505", "h0506", "h0507", "h0508", "h0509", "h0510", "h0511"]);
  assert.equal(items.length, 14);
  assert.equal(clusterLabel(clusters[0].steps), "05:00 - 11:00 AM");
});

test("before, disaster and post-event never cluster, and a single unchanged hour stays a point", () => {
  const fc: SegmentCollection = { type: "FeatureCollection", features: [seg("a", {})] };
  const items = timelineItems(fc, TIMELINES.forecast);
  assert.ok(items.every((i) => i.kind === "point"));
});

test("time labels follow the design: AM hours padded, PM hours not", () => {
  const at = (iso: string) => stepTimeLabel({ id: "x", kind: "hourly", time: iso });
  assert.equal(at("2026-11-05T02:00:00-05:00"), "02:00 AM");
  assert.equal(at("2026-11-05T01:00:00-05:00"), "01:00 AM");
  assert.equal(at("2026-11-04T11:00:00-05:00"), "11:00 AM");
  assert.equal(at("2026-11-05T12:00:00-05:00"), "12:00 PM");
  assert.equal(at("2026-11-05T13:00:00-05:00"), "1:00 PM");
  assert.equal(at("2026-11-03T21:00:00-05:00"), "9:00 PM");
});

test("mini bars scale with how many roads are damaged, 2px minimum", () => {
  assert.deepEqual(barWidths({ critical: 3, high: 6, moderate: 9 }, 18), [3, 6, 9]);
  assert.deepEqual(barWidths({ critical: 0, high: 0, moderate: 1 }, 100), [0, 0, 2]);
  assert.deepEqual(barWidths({ critical: 0, high: 0, moderate: 0 }, 100), [0, 0, 0]);
});
