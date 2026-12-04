// Road segment detail (Figma "1.0 Segmentation Default", node 4709:14492): the individual damages
// found on one road, a short description, surface facts, and where each damage sits on the road.
// SAMPLE data: derived deterministically from the road's id, damage types and current severity, so
// it follows the timeline (a road repaired at a later assessment loses its damages here too).
// Only type imports, so `node --test` can load this file directly.
import type { DamageType, RoadType, SegState, Severity, ShownSegment } from "./model";

export type DamageItem = { id: string; type: DamageType; severity: Severity; extent: string; /** 0–1 along the road */ at: number };
export type SurfaceFacts = { material: string; condition: string; cracking: boolean; spallingFt: number; ponding: number };
export type SegmentDetails = { items: DamageItem[]; description: string; surface: SurfaceFacts };

const ORDER: Severity[] = ["critical", "high", "moderate"];

/** Small seeded generator, so a road always gets the same sample details. */
function rng(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  let s = h >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}

const EXTENTS: Record<Severity, string[]> = {
  critical: ["Covers both lanes"],
  high: ["Covers one lane", "Covers both lanes", "Blocks the right lane"],
  moderate: ["Shoulder only", "Edge of the lane", "Partial lane"],
};
const CREW: Record<DamageType, string> = {
  flooding: "pumping",
  washout: "road base repair",
  tree_falls: "a tree removal crew",
  debris: "debris clearing",
};
const NOUN: Record<DamageType, string> = { flooding: "standing water", washout: "washouts", tree_falls: "fallen trees", debris: "debris" };
const MATERIAL: Record<RoadType, string> = { highway: "Asphalt", local: "Asphalt", bridges_tunnels: "Concrete", railways: "Ballast" };
const CONDITION: Record<SegState, string> = { critical: "Bad", high: "Poor", moderate: "Fair", clear: "Good" };

const list = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function segmentDetails(seg: ShownSegment): SegmentDetails {
  const p = seg.properties;
  const r = rng(p.id);
  const state = p.state;
  const surfaceBase = { material: MATERIAL[p.roadType], condition: CONDITION[state] };
  if (state === "clear") {
    return { items: [], description: "No damage found on this road at this assessment.", surface: { ...surfaceBase, cracking: false, spallingFt: 0, ponding: 0 } };
  }

  // One item per damage type (flooding sometimes twice); the first carries the road's severity,
  // the rest are the same or milder.
  const rank = ORDER.indexOf(state);
  const types = [...p.damageTypes];
  if (types.includes("flooding") && r() < 0.5) types.push("flooding");
  const items: DamageItem[] = types.map((type, i) => {
    const severity = i === 0 ? state : ORDER[Math.min(ORDER.length - 1, rank + (r() < 0.5 ? 0 : 1))];
    const ex = EXTENTS[severity];
    return { id: `${p.id}-d${i}`, type, severity, extent: ex[Math.floor(r() * ex.length)], at: (i + 0.6 + r() * 0.8) / (types.length + 1) };
  });

  const crews = list([...new Set(p.damageTypes)].map((t) => CREW[t]));
  const nouns = list([...new Set(p.damageTypes)].map((t) => NOUN[t]));
  const where = p.name.charAt(0).toLowerCase() + p.name.slice(1);
  const description =
    state === "critical"
      ? `Road fully blocked ${where}. No access for emergency vehicles. Needs ${crews}.`
      : state === "high"
        ? `One lane passable with care ${where}. ${cap(nouns)} slowing traffic; needs ${crews}.`
        : `Passable. Minor ${nouns} ${where}; schedule ${crews}.`;

  const floods = items.filter((i) => i.type === "flooding").length;
  return {
    items,
    description,
    surface: {
      ...surfaceBase,
      cracking: state !== "moderate",
      spallingFt: Math.round((state === "critical" ? 180 : state === "high" ? 90 : 20) + r() * 120),
      ponding: floods + (p.damageTypes.includes("washout") ? 1 : 0),
    },
  };
}

/** Lit gauge segments: Critical 3, Medium 2, Low 1, none for a clear road. */
export const gaugeLevel = (s: SegState) => (s === "critical" ? 3 : s === "high" ? 2 : s === "moderate" ? 1 : 0);

type LngLat = [number, number];
export type DetectionShape = {
  item: DamageItem;
  center: LngLat;
  /** Polygon rings, GeoJSON style (first ring closed). */
  blob: LngLat[][];
  /** [[west, south], [east, north]] */
  box: [LngLat, LngLat];
  /** Top-left corner of the box, where the label sits. */
  labelAt: LngLat;
};

const M_PER_DEG_LAT = 110540;
const mPerDegLng = (lat: number) => 111320 * Math.cos((lat * Math.PI) / 180);

/**
 * Where each damage is drawn on the map: an irregular blob on the road (stretched along it, sized
 * to the road's length) and the box around it, like the detection overlays in the design.
 */
export function detectionShapes(seg: ShownSegment, items: DamageItem[]): DetectionShape[] {
  const c = seg.geometry.coordinates;
  const lat0 = c[0][1];
  const kx = mPerDegLng(lat0);
  // Road as metres from its first point, with cumulative length.
  const pts = c.map(([x, y]) => [(x - c[0][0]) * kx, (y - c[0][1]) * M_PER_DEG_LAT] as [number, number]);
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = cum[cum.length - 1] || 1;
  const toLngLat = ([x, y]: [number, number]): LngLat => [c[0][0] + x / kx, c[0][1] + y / M_PER_DEG_LAT];

  return items.map((item) => {
    const r = rng(item.id);
    // Point and heading at `at` along the road.
    const d = item.at * total;
    let i = 1;
    while (i < cum.length - 1 && cum[i] < d) i++;
    const seg0 = pts[i - 1];
    const seg1 = pts[i];
    const t = (d - cum[i - 1]) / Math.max(1e-9, cum[i] - cum[i - 1]);
    const at: [number, number] = [seg0[0] + (seg1[0] - seg0[0]) * t, seg0[1] + (seg1[1] - seg0[1]) * t];
    const heading = Math.atan2(seg1[1] - seg0[1], seg1[0] - seg0[0]);
    const radius = Math.min(40, Math.max(6, total * (item.severity === "critical" ? 0.09 : 0.06)));
    // Smooth, lumpy outline: two low-frequency waves with random phases.
    const ph1 = r() * Math.PI * 2;
    const ph2 = r() * Math.PI * 2;
    const ring: LngLat[] = [];
    const N = 28;
    for (let k = 0; k < N; k++) {
      const a = (k / N) * Math.PI * 2;
      const rr = radius * (1 + 0.22 * Math.sin(2 * a + ph1) + 0.14 * Math.sin(3 * a + ph2));
      const lx = Math.cos(a) * rr * 1.6; // along the road
      const ly = Math.sin(a) * rr; // across it
      ring.push(toLngLat([at[0] + lx * Math.cos(heading) - ly * Math.sin(heading), at[1] + lx * Math.sin(heading) + ly * Math.cos(heading)]));
    }
    ring.push(ring[0]);
    const xs = ring.map((q) => q[0]);
    const ys = ring.map((q) => q[1]);
    const padX = (Math.max(...xs) - Math.min(...xs)) * 0.06;
    const padY = (Math.max(...ys) - Math.min(...ys)) * 0.06;
    const box: [LngLat, LngLat] = [
      [Math.min(...xs) - padX, Math.min(...ys) - padY],
      [Math.max(...xs) + padX, Math.max(...ys) + padY],
    ];
    return { item, center: toLngLat(at), blob: [ring], box, labelAt: [box[0][0], box[1][1]] };
  });
}

// ---------------------------------------------------------------------------------------------
// Stand-in aerial photo (public/fake-road.jpg, from the Figma detail frame) laid under the opened
// road until real imagery is available. The photo's road runs left to right at ROAD_V of its
// height; we turn it to the road's overall heading and centre it on the road's midpoint.
/** File name in public/; layers.ts prefixes the site's base path (GitHub Pages serves it under a sub-path). */
export const ROAD_PHOTO_FILE = "fake-road.jpg";
const PHOTO_ASPECT = 2589 / 1216;
const ROAD_V = 0.485;

/** Corners [top-left, top-right, bottom-right, bottom-left] for a Mapbox image source. */
export function roadPhotoCorners(seg: ShownSegment): [LngLat, LngLat, LngLat, LngLat] {
  const c = seg.geometry.coordinates;
  const lat0 = c[0][1];
  const kx = mPerDegLng(lat0);
  const pts = c.map(([x, y]) => [(x - c[0][0]) * kx, (y - c[0][1]) * M_PER_DEG_LAT] as [number, number]);
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = cum[cum.length - 1];
  // Midpoint along the road.
  let i = 1;
  while (i < cum.length - 1 && cum[i] < total / 2) i++;
  const t = (total / 2 - cum[i - 1]) / Math.max(1e-9, cum[i] - cum[i - 1]);
  const mid: [number, number] = [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t];
  // Overall heading, kept pointing rightwards so the photo is never upside down.
  const last = pts[pts.length - 1];
  let heading = Math.atan2(last[1], last[0]);
  if (heading > Math.PI / 2) heading -= Math.PI;
  if (heading < -Math.PI / 2) heading += Math.PI;
  // Big enough to fill the view the camera frames the road in.
  const w = Math.max(400, total * 3.6);
  const h = w / PHOTO_ASPECT;
  const ux = [Math.cos(heading), Math.sin(heading)];
  const uy = [-Math.sin(heading), Math.cos(heading)]; // "up" in the photo
  const corner = (along: number, up: number): LngLat => {
    const x = mid[0] + ux[0] * along + uy[0] * up;
    const y = mid[1] + ux[1] * along + uy[1] * up;
    return [c[0][0] + x / kx, c[0][1] + y / M_PER_DEG_LAT];
  };
  const top = h * ROAD_V; // road sits ROAD_V of the way down
  const bottom = -h * (1 - ROAD_V);
  return [corner(-w / 2, top), corner(w / 2, top), corner(w / 2, bottom), corner(-w / 2, bottom)];
}
