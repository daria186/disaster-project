// Adds SAMPLE post-event history to public/damage-sample.geojson: after the Nov 5, 1 AM assessment,
// roads are downgraded or repaired hour by hour, with no changes from 5 to 11 AM (so the timeline
// shows a cluster), and by the final assessment on Nov 12, 6 PM only some Low damage is left.
// Deterministic and idempotent: rerunning rewrites every road's history the same way.
//   node scripts/add-damage-history.mjs
import { readFileSync, writeFileSync } from "node:fs";

const FILE = new URL("../public/damage-sample.geojson", import.meta.url);
const fc = JSON.parse(readFileSync(FILE, "utf8"));

let seed = 20261105;
const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const at = (day, hour) => `2026-11-${String(day).padStart(2, "0")}T${String(hour).padStart(2, "0")}:00:00-05:00`;
const DOWN = { critical: "high", high: "moderate", moderate: "clear" };
const HOURLY_CHANGES = [2, 3, 4, 12, 13, 14, 15, 16, 17].map((h) => at(5, h));

let damaged = 0;
for (const f of fc.features) {
  const p = f.properties;
  delete p.history;
  if (p.severity === "clear" || p.forecast) continue;
  damaged++;
  const history = [];
  let state = p.severity;
  for (const t of HOURLY_CHANGES) {
    if (state !== "clear" && rand() < 0.11) history.push({ at: t, severity: (state = DOWN[state]) });
  }
  // Final assessment, a week later: Critical and Medium all handled; a few Low roads remain.
  const final = state === "clear" ? null : rand() < 0.14 ? "moderate" : "clear";
  if (final && final !== state) history.push({ at: at(12, 18), severity: final });
  if (history.length) p.history = history;
}
writeFileSync(FILE, JSON.stringify(fc));
console.log(`history written for ${damaged} damaged roads`);
