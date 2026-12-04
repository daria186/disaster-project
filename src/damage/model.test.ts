import { test } from "node:test";
import assert from "node:assert/strict";
import {
  allFilters,
  formatStepMeta,
  paginate,
  pinsFrom,
  segmentsAt,
  summarize,
  toCSV,
  zipStore,
  crc32,
  ROAD_TYPES,
  DAMAGE_TYPES,
  damageTypeCounts,
  type SegmentCollection,
  type SegmentProps,
} from "./model.ts";

const seg = (id: string, p: Partial<SegmentProps>) => ({
  type: "Feature" as const,
  id,
  properties: {
    id,
    name: `Near ${id}`,
    route: "SR-115 / Arlington Expressway",
    roadType: "local",
    severity: "clear",
    damageTypes: [],
    reports: 0,
    reportedAt: "2026-11-04T11:00:00-05:00",
    forecast: false,
    ...p,
  } as SegmentProps,
  geometry: { type: "LineString" as const, coordinates: [[-81.6, 30.3], [-81.59, 30.31], [-81.58, 30.32]] as [number, number][] },
});

const fx: SegmentCollection = {
  type: "FeatureCollection",
  features: [
    seg("a", { severity: "critical", damageTypes: ["flooding"], reports: 3, reportedAt: "2026-11-04T14:00:00-05:00" }),
    seg("b", { severity: "high", damageTypes: ["debris", "tree_falls"], reports: 5, reportedAt: "2026-11-04T20:00:00-05:00", roadType: "highway" }),
    seg("c", { severity: "moderate", damageTypes: ["washout"], reports: 1, reportedAt: "2026-11-05T01:00:00-05:00" }),
    seg("d", { severity: "moderate", damageTypes: ["flooding"], reports: 2, reportedAt: "2026-11-05T04:00:00-05:00", forecast: true }),
    seg("e", {}),
  ],
};

const stateOf = (segs: ReturnType<typeof segmentsAt>, id: string) => segs.find((s) => s.properties.id === id)?.properties.state;

test("before shows all clear", () => {
  const segs = segmentsAt(fx, allFilters(), "before");
  assert.equal(segs.length, 5);
  assert.ok(segs.every((s) => s.properties.state === "clear"));
});

test("after counts", () => {
  const s = summarize(segmentsAt(fx, allFilters(), "after"));
  assert.equal(s.total, 3);
  assert.equal(s.bySeverity.critical.length, 1);
  assert.equal(s.bySeverity.high.length, 1);
  assert.equal(s.bySeverity.moderate.length, 1);
  assert.equal(s.clear, 2);
});

test("disaster step only shows damage reported by then", () => {
  const segs = segmentsAt(fx, allFilters(), "disaster");
  assert.ok(segs.every((s) => s.properties.state === "clear"));
});

test("forecast toggles", () => {
  assert.equal(stateOf(segmentsAt(fx, allFilters(), "after"), "d"), "clear");
  assert.equal(stateOf(segmentsAt(fx, allFilters(), "f04"), "d"), "moderate");
  assert.equal(stateOf(segmentsAt(fx, allFilters(), "f03"), "d"), "clear");
  assert.equal(summarize(segmentsAt(fx, allFilters(), "f04")).total, 4);
});

test("road filter", () => {
  const f = allFilters();
  f.roadTypes.delete("highway");
  assert.equal(stateOf(segmentsAt(fx, f, "after"), "b"), undefined);
});

test("damage filter keeps clear", () => {
  const f = allFilters();
  f.damageTypes.clear();
  const segs = segmentsAt(fx, f, "after");
  assert.equal(summarize(segs).total, 0);
  assert.equal(segs.length, 2);
  assert.ok(segs.every((s) => s.properties.state === "clear"));
});

test("damage filter keeps segments with any checked type", () => {
  const f = allFilters();
  f.damageTypes.delete("debris");
  assert.equal(stateOf(segmentsAt(fx, f, "after"), "b"), "high");
  f.damageTypes.delete("tree_falls");
  assert.equal(stateOf(segmentsAt(fx, f, "after"), "b"), undefined);
});

test("empty filters", () => {
  const f = allFilters();
  f.roadTypes.clear();
  const segs = segmentsAt(fx, f, "after");
  assert.deepEqual(segs, []);
  assert.equal(summarize(segs).total, 0);
});

test("groups sorted by reports, most first", () => {
  const s = summarize(segmentsAt(fx, allFilters(), "f04"));
  assert.deepEqual(s.bySeverity.moderate.map((x) => x.properties.id), ["d", "c"]);
});

test("paginate", () => {
  assert.deepEqual(
    (({ shown, total, pages, page }) => ({ shown, total, pages, page }))(paginate([1, 2, 3], 1)),
    { shown: 3, total: 3, pages: 1, page: 1 },
  );
  const p = paginate(Array.from({ length: 12 }, (_, i) => i), 99);
  assert.equal(p.page, 3);
  assert.equal(p.items.length, 2);
  assert.equal(p.shown, 12);
  assert.equal(paginate([], 1).pages, 1);
  assert.equal(paginate(Array.from({ length: 12 }, (_, i) => i), 2).shown, 10);
});

test("pins only for damaged segments, at a vertex on the line", () => {
  const pins = pinsFrom(segmentsAt(fx, allFilters(), "after"));
  assert.equal(pins.features.length, 3);
  assert.deepEqual(pins.features[0].geometry.coordinates, [-81.59, 30.31]);
  assert.equal(pins.features[0].properties.damageType, "flooding");
});

test("csv header", () => {
  const csv = toCSV(segmentsAt(fx, allFilters(), "after"));
  const lines = csv.split("\n");
  assert.equal(lines[0], "id,name,route,roadType,severity,forecast,damageTypes,reports,reportedAt");
  assert.equal(lines.length, 4); // header + 3 damaged
  assert.match(lines[2], /"debris;tree_falls"/);
});

test("meta", () => {
  assert.equal(formatStepMeta("after"), "UPDATED NOV 5, 1:00 AM");
  assert.equal(formatStepMeta("f04"), "FORECAST FOR NOV 5, 4:00 AM");
  assert.equal(formatStepMeta("before"), "UPDATED NOV 3, 9:00 PM");
});

test("csv marks forecast rows", () => {
  const rows = toCSV(segmentsAt(fx, allFilters(), "f04")).split("\n").slice(1);
  assert.ok(rows.some((r) => r.includes(",true,")), "a forecast row is flagged true");
  assert.ok(rows.some((r) => r.includes(",false,")), "a reported row is flagged false");
});

test("crc32 known value", () => {
  assert.equal(crc32(new TextEncoder().encode("hello")), 0x3610a686);
});

test("zipStore builds a valid stored zip", () => {
  const zip = zipStore([{ name: "a.txt", data: "hello" }, { name: "b.csv", data: "x,y" }]);
  const dv = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  assert.equal(dv.getUint32(0, true), 0x04034b50);
  const eocd = zip.length - 22;
  assert.equal(dv.getUint32(eocd, true), 0x06054b50);
  assert.equal(dv.getUint16(eocd + 10, true), 2); // two entries
  const cdOffset = dv.getUint32(eocd + 16, true);
  assert.equal(dv.getUint32(cdOffset, true), 0x02014b50);
  assert.equal(dv.getUint32(14, true), 0x3610a686); // first entry crc
});

test("roads type groups match the design", () => {
  assert.deepEqual(
    ROAD_TYPES.map((r) => [r.id, r.label]),
    [["highway", "Highway"], ["bridges_tunnels", "Bridges and Tunnels"], ["railways", "Railways"], ["local", "Local Road"]],
  );
});

test("damage type groups match the design", () => {
  assert.deepEqual(
    DAMAGE_TYPES.map((d) => [d.id, d.label]),
    [["flooding", "Flooding"], ["washout", "Washouts"], ["tree_falls", "Tree falls"], ["debris", "Debris"]],
  );
});

test("damage type counts ignore the damage filter and clear roads", () => {
  const segs = segmentsAt(fx, allFilters(), "after");
  const counts = damageTypeCounts(segs);
  const damaged = segs.filter((s) => s.properties.state !== "clear");
  assert.equal(counts.all, damaged.length);
  for (const d of DAMAGE_TYPES) {
    assert.equal(counts.byType[d.id], damaged.filter((s) => s.properties.damageTypes.includes(d.id)).length);
  }
  assert.equal(counts.byType.debris, 1);
});
