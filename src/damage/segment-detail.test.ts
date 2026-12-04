import { test } from "node:test";
import assert from "node:assert/strict";
import { SEVERITIES, type SegmentProps, type SegState, type ShownSegment } from "./model.ts";
import { detectionShapes, gaugeLevel, roadPhotoCorners, segmentDetails } from "./segment-detail.ts";

const shown = (id: string, state: SegState, p: Partial<SegmentProps> = {}): ShownSegment => ({
  type: "Feature",
  id,
  properties: {
    id, name: "Near Haskell Way", route: "SR-5 / Main Street", roadType: "local", severity: state, damageTypes: ["flooding", "debris"],
    reports: 3, reportedAt: "2026-11-04T11:00:00-05:00", forecast: false, ...p, state,
  },
  geometry: { type: "LineString", coordinates: [[-81.66, 30.33], [-81.659, 30.3305], [-81.658, 30.331]] },
});
const rank = (s: string) => SEVERITIES.indexOf(s as never);

test("details are the same every time for the same road", () => {
  assert.deepEqual(segmentDetails(shown("seg-0042", "critical")), segmentDetails(shown("seg-0042", "critical")));
});

test("every damage type on the road gets an item; the worst item matches the road's severity", () => {
  const d = segmentDetails(shown("seg-0042", "high"));
  assert.deepEqual([...new Set(d.items.map((i) => i.type))].sort(), ["debris", "flooding"]);
  assert.ok(d.items.every((i) => rank(i.severity) >= rank("high")), "no item is worse than the road");
  assert.ok(d.items.some((i) => i.severity === "high"));
  assert.ok(d.items.every((i) => i.extent.length > 0));
});

test("a clear road has no damage items and says so", () => {
  const d = segmentDetails(shown("seg-0042", "clear"));
  assert.equal(d.items.length, 0);
  assert.match(d.description, /no damage/i);
});

test("critical roads describe a blocked road and the crews needed", () => {
  const d = segmentDetails(shown("seg-0007", "critical", { damageTypes: ["tree_falls", "flooding"] }));
  assert.match(d.description, /blocked/i);
  assert.match(d.description, /tree removal/i);
  assert.match(d.description, /pumping/i);
});

test("surface facts follow the damage", () => {
  const bad = segmentDetails(shown("seg-0042", "critical")).surface;
  assert.equal(bad.condition, "Bad");
  assert.equal(bad.cracking, true);
  const ok = segmentDetails(shown("seg-0042", "clear")).surface;
  assert.equal(ok.cracking, false);
  assert.equal(ok.ponding, 0);
});

test("gauge lights 3, 2, 1 or 0 segments", () => {
  assert.deepEqual((["critical", "high", "moderate", "clear"] as const).map(gaugeLevel), [3, 2, 1, 0]);
});

test("each damage gets a closed blob inside its box, placed on the road", () => {
  const seg = shown("seg-0042", "critical");
  const d = segmentDetails(seg);
  const shapes = detectionShapes(seg, d.items);
  assert.equal(shapes.length, d.items.length);
  for (const s of shapes) {
    const ring = s.blob[0];
    assert.deepEqual(ring[0], ring[ring.length - 1], "blob ring is closed");
    const [[w, so], [e, n]] = s.box;
    for (const [x, y] of ring) assert.ok(x >= w && x <= e && y >= so && y <= n, "blob inside its box");
    assert.ok(s.labelAt[0] === w && s.labelAt[1] === n, "label sits on the box's top-left corner");
    assert.ok(s.center[0] >= -81.661 && s.center[0] <= -81.657, "center is along the road");
  }
});

test("the stand-in photo is centred on the road, upright, and wider than the road is long", () => {
  const seg = shown("seg-0042", "critical");
  const [tl, tr, br, bl] = roadPhotoCorners(seg);
  const cx = (tl[0] + tr[0] + br[0] + bl[0]) / 4;
  assert.ok(cx > -81.661 && cx < -81.657, "centred along the road");
  assert.ok(tr[0] > tl[0] && br[0] > bl[0], "left edge stays on the left (not flipped)");
  assert.ok(tl[1] > bl[1], "top edge is north of the bottom edge for an east-running road");
  assert.ok(tr[0] - tl[0] > 0.002 * 2, "wider than the road");
  // A road drawn west-to-east and east-to-west gets the same photo.
  const rev = shown("seg-0042", "critical");
  rev.geometry.coordinates = [...seg.geometry.coordinates].reverse();
  const r = roadPhotoCorners(rev);
  assert.ok(Math.abs(r[0][0] - tl[0]) < 1e-6 && Math.abs(r[0][1] - tl[1]) < 1e-6);
});
