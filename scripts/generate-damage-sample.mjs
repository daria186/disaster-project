// Builds public/damage-sample.geojson: SAMPLE road-damage data for Jacksonville (Duval County).
// Road shapes are real (OpenStreetMap, © OpenStreetMap contributors, ODbL); severity, damage types,
// report counts and times are made up with a fixed seed so the output is reproducible.
//
//   node scripts/generate-damage-sample.mjs              # fetch roads from the Overpass API
//   node scripts/generate-damage-sample.mjs roads.json [more.json …]  # reuse saved Overpass responses
//
// To use real data instead, replace public/damage-sample.geojson with a file that has the same
// feature properties (see docs/superpowers/specs/2026-12-04-disaster-damage-view-design.md).
import { readFileSync, writeFileSync } from "node:fs";

const BBOX = [30.29, -81.68, 30.42, -81.5]; // S, W, N, E — Arlington / Blount Island / downtown
const B = BBOX.join(",");
const QUERY = `[out:json][timeout:80];(way["highway"~"^(motorway|trunk|primary|secondary|tertiary)$"](${B});way["railway"="rail"](${B}););out tags geom;`;
const OUT = new URL("../public/damage-sample.geojson", import.meta.url);

const DISASTER = Date.parse("2026-11-04T11:00:00-05:00");
const AFTER = Date.parse("2026-11-05T01:00:00-05:00");
const FORECAST_START = Date.parse("2026-11-05T02:00:00-05:00");
const FORECAST_END = Date.parse("2026-11-05T08:00:00-05:00");

// mulberry32 — small seeded PRNG so every run produces the same sample.
function prng(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = prng(20261104);
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const weighted = (pairs) => {
  let r = rand() * pairs.reduce((s, [, w]) => s + w, 0);
  for (const [v, w] of pairs) if ((r -= w) <= 0) return v;
  return pairs[pairs.length - 1][0];
};

function metersBetween([lon1, lat1], [lon2, lat2]) {
  const R = 6371000, toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad, dLon = (lon2 - lon1) * toRad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

async function loadWays() {
  const files = process.argv.slice(2);
  if (files.length) return files.flatMap((f) => JSON.parse(readFileSync(f, "utf8")).elements);
  const res = await fetch("https://overpass-api.de/api/interpreter", {
    method: "POST",
    headers: { "User-Agent": "sidewalk-demo-data-script/1.0", Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
    body: "data=" + encodeURIComponent(QUERY),
  });
  if (!res.ok) throw new Error(`Overpass API: HTTP ${res.status}`);
  return (await res.json()).elements;
}

const label = (tags) => tags.name || tags.ref || (tags.railway ? (tags.operator ? `${tags.operator} rail line` : "Rail line") : undefined);
const isStructure = (tags) => (tags.bridge && tags.bridge !== "no") || (tags.tunnel && tags.tunnel !== "no");
const prettyRef = (ref) => (ref || "").split(";")[0].replace(/^I /, "I-").replace(/^US /, "US-").replace(/^SR /, "SR-").replace(/^CR /, "CR-");

/** The four Roads type filter groups: Highway, Bridges and Tunnels, Railways, Local Road. */
function roadType(tags) {
  if (isStructure(tags)) return "bridges_tunnels";
  if (tags.railway) return "railways";
  if (/^(motorway|trunk|primary)$/.test(tags.highway)) return "highway";
  return "local";
}

/** Join ways of the same road that share endpoints into longer chains. */
function chainWays(ways) {
  const byLabel = new Map();
  for (const w of ways) {
    const name = label(w.tags);
    if (!name || !w.geometry || w.geometry.length < 2) continue;
    const k = `${name}|${isStructure(w.tags) ? "structure" : "road"}`;
    if (!byLabel.has(k)) byLabel.set(k, []);
    byLabel.get(k).push({ tags: w.tags, coords: w.geometry.map((p) => [p.lon, p.lat]) });
  }
  const key = (c) => c[0].toFixed(6) + "," + c[1].toFixed(6);
  const chains = [];
  for (const group of byLabel.values()) {
    const left = new Set(group);
    while (left.size) {
      const first = left.values().next().value;
      left.delete(first);
      let coords = [...first.coords];
      let grew = true;
      while (grew) {
        grew = false;
        for (const w of left) {
          if (key(w.coords[0]) === key(coords.at(-1))) coords = coords.concat(w.coords.slice(1));
          else if (key(w.coords.at(-1)) === key(coords[0])) coords = w.coords.slice(0, -1).concat(coords);
          else continue;
          left.delete(w);
          grew = true;
        }
      }
      chains.push({ tags: first.tags, coords });
    }
  }
  return chains;
}

/** Cut a chain into pieces of roughly 700–1200 m; a short tail joins the previous piece. */
function cutChain(coords, minLen = 250) {
  const pieces = [];
  let cur = [coords[0]], len = 0, target = 700 + rand() * 500;
  for (let i = 1; i < coords.length; i++) {
    len += metersBetween(coords[i - 1], coords[i]);
    cur.push(coords[i]);
    if (len >= target && i < coords.length - 1) {
      pieces.push({ coords: cur, len });
      cur = [coords[i]]; len = 0; target = 700 + rand() * 500;
    }
  }
  if (len < minLen && pieces.length) {
    const last = pieces.at(-1);
    last.coords = last.coords.concat(cur.slice(1));
    last.len += len;
  } else if (len >= minLen) pieces.push({ coords: cur, len });
  return pieces;
}

const midpoint = (coords) => coords[Math.floor(coords.length / 2)];

/** Nearest differently named road to a point, for "Near <street>" titles. */
function crossStreetIndex(chains) {
  const cell = (c) => `${Math.floor(c[0] / 0.004)},${Math.floor(c[1] / 0.004)}`;
  const grid = new Map();
  for (const ch of chains) for (const c of ch.coords) {
    const k = cell(c);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push({ c, name: ch.tags.name });
  }
  return (point, ownName) => {
    const [cx, cy] = cell(point).split(",").map(Number);
    let best = null, bestD = 600;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      for (const p of grid.get(`${cx + dx},${cy + dy}`) || []) {
        if (!p.name || p.name === ownName) continue;
        const d = metersBetween(point, p.c);
        if (d < bestD) { bestD = d; best = p.name; }
      }
    }
    return best;
  };
}

// The four Damage type filter groups (Figma 4728:9025), in the menu's order.
const DAMAGE_TYPES = ["flooding", "washout", "tree_falls", "debris"];

function damageTypes() {
  const n = weighted([[1, 0.45], [2, 0.35], [3, 0.2]]);
  const set = new Set();
  while (set.size < n) set.add(weighted([["flooding", 0.36], ["debris", 0.27], ["tree_falls", 0.25], ["washout", 0.12]]));
  return DAMAGE_TYPES.filter((t) => set.has(t));
}

const hourStep = (from, to) => from + Math.floor(rand() * ((to - from) / 3600000 + 1)) * 3600000;
const iso = (ms) => new Date(ms - 5 * 3600000).toISOString().replace("Z", "-05:00").replace(".000", "");

const ways = await loadWays();
const chains = chainWays(ways);
const nearest = crossStreetIndex(chains);
const features = [];
let n = 0;
for (const ch of chains) {
  // Bridges and tunnels are short, so they keep pieces down to 80 m.
  for (const piece of cutChain(ch.coords, isStructure(ch.tags) ? 80 : 250)) {
    const id = `seg-${String(++n).padStart(4, "0")}`;
    const name = label(ch.tags) && (ch.tags.name || prettyRef(ch.tags.ref) || label(ch.tags));
    const cross = nearest(midpoint(piece.coords), ch.tags.name);
    const title = cross ? `${pick(["Near", "At", "Before", "Beyond", "Both directions near"])} ${cross}` : `${name} segment`;
    const route = [prettyRef(ch.tags.ref), ch.tags.name].filter(Boolean).join(" / ");
    const roll = rand();
    let props;
    if (roll < 0.55) {
      props = { severity: weighted([["moderate", 0.55], ["high", 0.3], ["critical", 0.15]]), damageTypes: damageTypes(), reports: 1 + Math.floor(rand() * 9), reportedAt: iso(hourStep(DISASTER, AFTER)), forecast: false };
    } else if (roll < 0.63) {
      props = { severity: weighted([["moderate", 0.6], ["high", 0.3], ["critical", 0.1]]), damageTypes: damageTypes(), reports: 1 + Math.floor(rand() * 4), reportedAt: iso(hourStep(FORECAST_START, FORECAST_END)), forecast: true };
    } else {
      props = { severity: "clear", damageTypes: [], reports: 0, reportedAt: iso(DISASTER), forecast: false };
    }
    features.push({
      type: "Feature",
      id,
      properties: { id, name: title, route, roadType: roadType(ch.tags), ...props },
      geometry: { type: "LineString", coordinates: piece.coords.map(([x, y]) => [+x.toFixed(6), +y.toFixed(6)]) },
    });
  }
}

writeFileSync(OUT, JSON.stringify({
  type: "FeatureCollection",
  attribution: "Road geometry © OpenStreetMap contributors (ODbL). Damage attributes are SAMPLE data.",
  features,
}));
const count = (f) => features.filter(f).length;
console.log(`segments ${features.length}  bytes ${JSON.stringify(features).length}`);
for (const s of ["critical", "high", "moderate"]) console.log(s, count((x) => x.properties.severity === s && !x.properties.forecast));
for (const t of ["highway", "bridges_tunnels", "railways", "local"]) console.log(t, count((x) => x.properties.roadType === t));
console.log("forecast", count((x) => x.properties.forecast), "clear", count((x) => x.properties.severity === "clear"));
