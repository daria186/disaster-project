// Road-damage data model: turns the damage GeoJSON + UI state (filters, timeline step) into what
// every view renders. The panel, map, timeline and downloads all read from here, so their numbers
// always agree. No imports and only erasable TS syntax, so `node --test` can load it directly.

export type Severity = "critical" | "high" | "moderate";
export type SegState = Severity | "clear";
export type RoadType = "highway" | "bridges_tunnels" | "railways" | "local";
export type DamageType = "flooding" | "washout" | "tree_falls" | "debris";

export type SegmentProps = {
  id: string;
  name: string;
  route: string;
  roadType: RoadType;
  /** Damage level once reported; "clear" = inspected, no damage. */
  severity: SegState;
  damageTypes: DamageType[];
  reports: number;
  /** When the damage was first known (ISO with offset). */
  reportedAt: string;
  /** Predicted damage: only counts on forecast steps. */
  forecast: boolean;
  /** Later assessments that changed this road (downgraded, repaired), oldest first. */
  history?: { at: string; severity: SegState }[];
};
export type LineGeometry = { type: "LineString"; coordinates: [number, number][] };
export type SegmentFeature = { type: "Feature"; id?: string | number; properties: SegmentProps; geometry: LineGeometry };
export type SegmentCollection = { type: "FeatureCollection"; features: SegmentFeature[] };
/** A segment as shown at one timeline step: `state` is what it looks like at that moment. */
export type ShownSegment = { type: "Feature"; id?: string | number; properties: SegmentProps & { state: SegState }; geometry: LineGeometry };

export const SEVERITIES: Severity[] = ["critical", "high", "moderate"];
// Three tiers shown as Critical (red), Medium (yellow) and Low (green). The data keeps its
// critical / high / moderate ids; only the names and colors people see change.
export const SEVERITY_COLORS: Record<SegState, string> = {
  critical: "#ff0303",
  high: "#ffc803",
  moderate: "#51e512",
  clear: "#a3a39f", // undamaged roads: neutral grey, so green only ever means Low damage
};
export const SEVERITY_LABELS: Record<SegState, string> = {
  critical: "Critical",
  high: "Medium",
  moderate: "Low",
  clear: "No damage",
};

export const ROAD_TYPES: { id: RoadType; label: string }[] = [
  { id: "highway", label: "Highway" },
  { id: "bridges_tunnels", label: "Bridges and Tunnels" },
  { id: "railways", label: "Railways" },
  { id: "local", label: "Local Road" },
];
export const DAMAGE_TYPES: { id: DamageType; label: string }[] = [
  { id: "flooding", label: "Flooding" },
  { id: "washout", label: "Washouts" },
  { id: "tree_falls", label: "Tree falls" },
  { id: "debris", label: "Debris" },
];

export type StepKind = "before" | "disaster" | "after" | "hourly" | "forecast";
export type TimelineStep = { id: string; kind: StepKind; time: string };
/** Two demo versions: live on Nov 5 with hourly forecasts, and complete through Nov 12. */
export type TimelineVersion = "forecast" | "complete";

const iso = (day: number, hour: number) => `2026-11-${String(day).padStart(2, "0")}T${String(hour).padStart(2, "0")}:00:00-05:00`;
const BASE_STEPS: TimelineStep[] = [
  { id: "before", kind: "before", time: iso(3, 21) },
  { id: "disaster", kind: "disaster", time: iso(4, 11) },
  { id: "after", kind: "after", time: iso(5, 1) },
];
const hourly = (day: number, hour: number): TimelineStep => ({
  id: `h${String(day).padStart(2, "0")}${String(hour).padStart(2, "0")}`,
  kind: "hourly",
  time: iso(day, hour),
});
export const TIMELINES: Record<TimelineVersion, TimelineStep[]> = {
  forecast: [...BASE_STEPS, ...[2, 3, 4, 5, 6, 7, 8].map((h): TimelineStep => ({ id: `f0${h}`, kind: "forecast", time: iso(5, h) }))],
  complete: [...BASE_STEPS, ...Array.from({ length: 16 }, (_, i) => hourly(5, i + 2)), hourly(12, 18)],
};
export const DEFAULT_STEP_ID = "after";
const ALL_STEPS = [...TIMELINES.forecast, ...TIMELINES.complete.slice(3)];
export const stepById = (id: string): TimelineStep => ALL_STEPS.find((s) => s.id === id) ?? BASE_STEPS[2];

/** What a road looks like at one assessment. Forecast points show the post-event state plus predictions. */
export function stateAt(p: SegmentProps, step: TimelineStep): SegState {
  if (p.severity === "clear") return "clear";
  if (p.forecast) return step.kind === "forecast" && Date.parse(p.reportedAt) <= Date.parse(step.time) ? p.severity : "clear";
  const t = Date.parse(step.kind === "forecast" ? BASE_STEPS[2].time : step.time);
  if (Date.parse(p.reportedAt) > t) return "clear";
  let state: SegState = p.severity;
  for (const h of p.history ?? []) if (Date.parse(h.at) <= t) state = h.severity;
  return state;
}

export type TimelineItem = { kind: "point"; step: TimelineStep } | { kind: "cluster"; id: string; steps: TimelineStep[] };
/**
 * The timeline's points, with each run of two or more hourly assessments that changed nothing
 * (every road the same as at the assessment before) grouped into one cluster.
 */
export function timelineItems(fc: SegmentCollection, steps: TimelineStep[]): TimelineItem[] {
  const sig = steps.map((s) => fc.features.map((f) => stateAt(f.properties, s)).join());
  const unchanged = steps.map((s, i) => s.kind === "hourly" && i > 0 && sig[i] === sig[i - 1]);
  const items: TimelineItem[] = [];
  for (let i = 0; i < steps.length; ) {
    let j = i;
    while (j < steps.length && unchanged[j]) j++;
    if (j - i >= 2) {
      items.push({ kind: "cluster", id: `cluster-${steps[i].id}`, steps: steps.slice(i, j) });
      i = j;
    } else {
      items.push({ kind: "point", step: steps[i] });
      i++;
    }
  }
  return items;
}

/**
 * Mini-bar widths (critical, medium, low) for one point. Bars grow with the number of damaged
 * roads, so the busiest assessment fills the 18px between the gaps; any damage gets at least 2px.
 */
export function barWidths(counts: Record<Severity, number>, maxTotal: number, full = 18): number[] {
  return SEVERITIES.map((k) => (counts[k] > 0 ? Math.max(2, Math.round((full * counts[k]) / Math.max(1, maxTotal) * 2) / 2) : 0));
}

export type Filters = { roadTypes: Set<RoadType>; damageTypes: Set<DamageType> };
export const allFilters = (): Filters => ({
  roadTypes: new Set(ROAD_TYPES.map((r) => r.id)),
  damageTypes: new Set(DAMAGE_TYPES.map((d) => d.id)),
});

/** Segments visible under the filters, each with its state at the given timeline step. */
export function segmentsAt(fc: SegmentCollection, filters: Filters, stepId: string): ShownSegment[] {
  const step = stepById(stepId);
  const out: ShownSegment[] = [];
  for (const f of fc.features) {
    const p = f.properties;
    if (!filters.roadTypes.has(p.roadType)) continue;
    const state = stateAt(p, step);
    if (state !== "clear" && !p.damageTypes.some((d) => filters.damageTypes.has(d))) continue;
    out.push({ ...f, properties: { ...p, state } });
  }
  return out;
}

/**
 * Damaged roads per damage type, for the Damage type menu's count badges. Pass segments filtered by
 * step and road type only, so a hidden type still shows how many roads it would add back.
 * `all` counts each damaged road once, even when it has several damage types.
 */
export function damageTypeCounts(segs: ShownSegment[]): { all: number; byType: Record<DamageType, number> } {
  const byType = Object.fromEntries(DAMAGE_TYPES.map((d) => [d.id, 0])) as Record<DamageType, number>;
  let all = 0;
  for (const s of segs) {
    if (s.properties.state === "clear") continue;
    all++;
    for (const d of s.properties.damageTypes) if (d in byType) byType[d]++;
  }
  return { all, byType };
}

export type Summary = { total: number; bySeverity: Record<Severity, ShownSegment[]>; clear: number };
export function summarize(segs: ShownSegment[]): Summary {
  const bySeverity: Record<Severity, ShownSegment[]> = { critical: [], high: [], moderate: [] };
  let clear = 0;
  for (const s of segs) {
    if (s.properties.state === "clear") clear++;
    else bySeverity[s.properties.state].push(s);
  }
  for (const k of SEVERITIES) bySeverity[k].sort((a, b) => b.properties.reports - a.properties.reports);
  return { total: segs.length - clear, bySeverity, clear };
}

export type Page<T> = { items: T[]; page: number; pages: number; shown: number; total: number };
/** One page of `size` items; `shown` = how many items have been reached by this page. */
export function paginate<T>(items: T[], page: number, size = 5): Page<T> {
  const pages = Math.max(1, Math.ceil(items.length / size));
  const p = Math.min(Math.max(1, Math.floor(page) || 1), pages);
  const slice = items.slice((p - 1) * size, p * size);
  return { items: slice, page: p, pages, shown: (p - 1) * size + slice.length, total: items.length };
}

export type PinProps = { id: string; reports: number; severity: Severity; damageType: DamageType; forecast: boolean };
export type PinCollection = {
  type: "FeatureCollection";
  features: { type: "Feature"; properties: PinProps; geometry: { type: "Point"; coordinates: [number, number] } }[];
};
/** One pin per damaged segment, on its middle vertex (always on the road line). */
export function pinsFrom(segs: ShownSegment[]): PinCollection {
  const features: PinCollection["features"] = [];
  for (const s of segs) {
    const p = s.properties;
    if (p.state === "clear") continue;
    const c = s.geometry.coordinates;
    features.push({
      type: "Feature",
      properties: { id: p.id, reports: p.reports, severity: p.state, damageType: p.damageTypes[0] ?? "debris", forecast: p.forecast },
      geometry: { type: "Point", coordinates: c[Math.floor(c.length / 2)] },
    });
  }
  return { type: "FeatureCollection", features };
}

const csvCell = (v: string | number) => (typeof v === "number" ? String(v) : `"${v.replace(/"/g, '""')}"`);
/** Damaged segments as CSV (one row per segment). */
export function toCSV(segs: ShownSegment[]): string {
  const header = "id,name,route,roadType,severity,forecast,damageTypes,reports,reportedAt";
  const rows = segs
    .filter((s) => s.properties.state !== "clear")
    .map(({ properties: p }) =>
      [p.id, p.name, p.route, p.roadType, p.state, String(p.forecast), p.damageTypes.join(";"), p.reports, p.reportedAt]
        .map((v, i) => (i === 5 ? String(v) : csvCell(v)))
        .join(","),
    );
  return [header, ...rows].join("\n");
}
let crcTable: Uint32Array | null = null;
/** CRC-32 (IEEE), as zip entries need. */
export function crc32(bytes: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (const b of bytes) crc = crcTable[(crc ^ b) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** A minimal uncompressed ("stored") zip, so one click saves one file instead of two. */
export function zipStore(files: { name: string; data: string }[]): Uint8Array {
  const enc = new TextEncoder();
  const local: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const data = enc.encode(f.data);
    const crc = crc32(data);
    const lh = new Uint8Array(30 + name.length);
    const lv = new DataView(lh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8 names
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, name.length, true);
    lh.set(name, 30);
    const ch = new Uint8Array(46 + name.length);
    const cv = new DataView(ch.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    ch.set(name, 46);
    local.push(lh, data);
    central.push(ch);
    offset += lh.length + data.length;
  }
  const cdSize = central.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);
  const parts = [...local, ...central, end];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** All filtered segments (damaged and clear) as GeoJSON, `severity` = state at the chosen step. */
export function toGeoJSON(segs: ShownSegment[]): string {
  return JSON.stringify({
    type: "FeatureCollection",
    features: segs.map(({ properties: { state, ...p }, geometry }) => ({ type: "Feature", properties: { ...p, severity: state }, geometry })),
  });
}

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
/** Wall-clock parts in Jacksonville (EST, UTC−5 in November). */
function easternParts(iso: string) {
  const d = new Date(Date.parse(iso) - 5 * 3600000);
  const h = d.getUTCHours();
  return { month: MONTHS[d.getUTCMonth()], day: d.getUTCDate(), hour12: h % 12 || 12, ampm: h < 12 ? "AM" : "PM" };
}
export const stepDateLabel = (s: TimelineStep) => {
  const p = easternParts(s.time);
  return `${p.month} ${p.day}`;
};
/** "02:00 AM" … "11:00 AM", then "12:00 PM", "1:00 PM": as the design writes them. */
export const stepTimeLabel = (s: TimelineStep) => {
  const p = easternParts(s.time);
  return `${p.ampm === "AM" ? String(p.hour12).padStart(2, "0") : p.hour12}:00 ${p.ampm}`;
};
/** "05:00 - 11:00 AM" for a cluster in one half of the day, else both halves spelled out. */
export function clusterLabel(steps: TimelineStep[]): string {
  const a = stepTimeLabel(steps[0]);
  const b = stepTimeLabel(steps[steps.length - 1]);
  return a.slice(-2) === b.slice(-2) ? `${a.slice(0, -3)} - ${b}` : `${a} - ${b}`;
}
export const sameDay = (a: TimelineStep, b: TimelineStep) => stepDateLabel(a) === stepDateLabel(b);
export function formatStepMeta(stepId: string): string {
  const s = stepById(stepId);
  const p = easternParts(s.time);
  return `${s.kind === "forecast" ? "FORECAST FOR" : "UPDATED"} ${p.month} ${p.day}, ${p.hour12}:00 ${p.ampm}`;
}
