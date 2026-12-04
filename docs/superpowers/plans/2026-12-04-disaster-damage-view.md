# Disaster Damage View Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the county view's sidewalk metrics with a road-damage view (panel, map lines + pins, filters, timeline) driven by one sample GeoJSON file.

**Architecture:** A generator script writes `public/damage-sample.geojson` from real OSM road shapes. A pure, dependency-free module (`src/damage/model.ts`) turns that file + UI state (filters, timeline step) into the segments, counts, pins and downloads every view renders, so all numbers share one source. React components (panel, filters, timeline) and a Mapbox layer module consume the model; `index.tsx` wires them into the existing page.

**Tech Stack:** React 19, Vite 8, Tailwind v4, Mapbox GL JS 3, Node 24 built-in test runner (`node --test`, native TS type stripping) for model tests.

**Spec:** `docs/superpowers/specs/2026-12-04-disaster-damage-view-design.md`

## Global Constraints

- No new runtime dependencies; no new dev dependencies (tests use `node --test`).
- Severity colors: Critical `#ff0303`, High `#ff5703`, Moderate `#ffc803`, Clear `#51e512`. Pins `#6266e6`.
- County: Duval. Title "Mapping of Duval County". Unlocked counties: `["Duval", "Hillsborough"]`.
- App opens on Map (`light-v11`), not Satellite.
- Timeline steps (America/New_York, Nov 2026): Before 3 Nov 21:00 · Disaster 4 Nov 11:00 · After 5 Nov 01:00 (default) · Forecast 5 Nov 02:00–08:00 hourly.
- Damage lines, pins, filters, timeline and collapse exist only in the county view.
- Project is not a git repo: no commit steps.
- `src/damage/model.ts` uses only erasable TS syntax (no enums/namespaces) and no imports, so `node --test` can load it.

## Review Focus

1. Filters that exclude everything → panel shows "No damaged segments match these filters", total 0, map shows no damage lines; nothing throws. (Task 2 test `empty filters`.)
2. Switching Map ↔ Satellite while the county view is open → damage layers, hover and filters survive the style swap. (Task 5 browser check.)
3. Paging past the last page / group with < 5 items → "Showing 3/3", next disabled. (Task 2 test `paginate`.)
4. Forecast step then back to After → forecast segments disappear and counts return to After values. (Task 2 test `forecast toggles`.)
5. Closing the county while the panel is collapsed → list view shows with panel open. (Task 4 browser check.)

---

### Task 1: Sample data generator

**Files:**
- Create: `scripts/generate-damage-sample.mjs`
- Create (output): `public/damage-sample.geojson`

**Interfaces:**
- Produces: FeatureCollection of LineStrings with properties `id, name, route, roadType, severity, damageTypes, reports, reportedAt, forecast` exactly as the spec's data model table.

- [ ] **Step 1:** Script POSTs to `https://overpass-api.de/api/interpreter` (generic User-Agent, `out geom`) for `highway~motorway|trunk|primary|secondary` ways with a name or ref in bbox `30.28,-81.68,30.42,-81.48`. Merge ways by name, cut into ~0.6–1.2 km segments.
- [ ] **Step 2:** Seeded PRNG (mulberry32, seed 20261104). ~55% of segments damaged; severity weights moderate 0.55 / high 0.3 / critical 0.15; 1–3 damage types; `reports` 1–9; `reportedAt` uniform in [Disaster, After]; ~8% extra damaged segments with `forecast: true`, `reportedAt` in Forecast range. `roadType` from tags: motorway→interstate, ref starting `US`→us_highway, ref `SR`→state_road, else local. Names: "Near <cross street>"-style from neighboring way names; route from `ref / name`.
- [ ] **Step 3:** Run `node scripts/generate-damage-sample.mjs`. Expected: prints counts per severity with critical < high < moderate, total damaged 80–200; file < 1.5 MB.

### Task 2: Data model

**Files:**
- Create: `src/damage/model.ts`, `src/damage/model.test.ts`

**Interfaces:**
- Produces:
  - types `Severity = "critical"|"high"|"moderate"`, `SegState = Severity|"clear"`, `RoadType`, `DamageType`, `SegmentProps`, `SegmentFeature`, `SegmentCollection`
  - `SEVERITY_COLORS: Record<SegState,string>`, `SEVERITY_LABELS`, `ROAD_TYPES: {id,label}[]`, `DAMAGE_TYPES: {id,label}[]`
  - `TIMELINE_STEPS: {id:string; label:string; kind:"before"|"disaster"|"after"|"forecast"; time:string /*ISO*/}[]`, `DEFAULT_STEP_ID = "after"`
  - `type Filters = { roadTypes: Set<RoadType>; damageTypes: Set<DamageType> }`, `allFilters(): Filters`
  - `segmentsAt(fc, filters, stepId): SegmentFeature[]` — adds `state: SegState` to properties: `clear` if severity clear or `reportedAt > step` (non-forecast) ; forecast features included only on forecast steps with `reportedAt ≤ step`; road-type filter applies to all; damage-type filter drops damaged (non-clear-state) segments with no checked type; clear-state segments are kept.
  - `summarize(segs): { total:number; bySeverity: Record<Severity, SegmentFeature[]>; clear:number }` — groups sorted by `reports` desc.
  - `paginate<T>(items:T[], page:number, size=5): { items:T[]; page:number; pages:number; shown:number; total:number }` — page clamped to [1,pages], pages ≥ 1.
  - `pinsFrom(segs): GeoJSON FeatureCollection<Point>` — midpoint of each non-clear segment, props `id, reports, severity, damageType` (first type).
  - `toCSV(segs): string`, `toGeoJSON(segs): string`
  - `formatStepMeta(stepId): string` — "UPDATED NOV 5, 1:00 AM" / "FORECAST FOR NOV 5, 4:00 AM" / for before "UPDATED NOV 3, 9:00 PM".

- [ ] **Step 1: Write failing tests** in `model.test.ts` (import from `./model.ts`, tiny inline fixture of 5 features):
  - `before shows all clear`: `segmentsAt(fx, allFilters(), "before")` → every `state === "clear"`.
  - `after counts`: at `"after"` summarize equals fixture's non-forecast damaged counts per severity.
  - `forecast toggles`: forecast feature present at `"f04"`, absent at `"after"`.
  - `road filter`: removing its roadType removes the segment.
  - `damage filter keeps clear`: unchecking all damage types → `summarize().total === 0`, clear segments still returned.
  - `empty filters`: no road types → `[]`, summarize total 0.
  - `paginate`: 3 items → `{shown:3,total:3,pages:1}`; 12 items page 99 → page 3, shown 2.
  - `csv header`: first line `id,name,route,roadType,severity,damageTypes,reports,reportedAt`.
  - `meta`: `formatStepMeta("after") === "UPDATED NOV 5, 1:00 AM"`, `formatStepMeta("f04") === "FORECAST FOR NOV 5, 4:00 AM"`.
- [ ] **Step 2:** `node --test src/damage/` → FAIL (module missing).
- [ ] **Step 3:** Implement `model.ts`.
- [ ] **Step 4:** `node --test src/damage/` → all pass.

### Task 3: Figma assets

**Files:** Create `src/assets/damage/{debris,fallen-trees,flooding,washouts,power-lines,chevron-right,chevron-down,arrow-prev,arrow-next,first,latest}.svg`

- [ ] **Step 1:** Re-fetch `get_design_context` for node 4702:13924; `curl -L` each referenced asset (Debris, Fallen trees, Flooding, Washouts, high-voltage, chevron, alt-arrow, big-up-arrow, timeline marker frames) into the paths above.
- [ ] **Step 2:** Verify each file is non-empty SVG (`head -c 5` = `<svg ` or `<?xml`).

### Task 4: Side panel + collapse

**Files:**
- Create: `src/damage/DamagePanel.tsx`
- Modify: `src/imports/Frame2147232729/index.tsx` (Sidepanel, card list, UNLOCKED_COUNTIES, view wiring); `detail.tsx` (retire `DetailContent` sidewalk metrics; keep toasts)

**Interfaces:**
- Consumes: Task 2 `summarize`, `paginate`, `formatStepMeta`, `SEVERITY_COLORS`; Task 3 icons.
- Produces: `DamagePanel({ segs, stepId, onBack, hoveredId, onHover(id|null), onSelect(id) }): JSX`, `DownloadAssessmentsButton({ segs })`.

- [ ] **Step 1:** Build `DamagePanel` per Figma: meta line, title, close, "Damaged Road Segments" total, proportional legend bar, three accordion groups (Critical open), 5/page pagination with "Showing x/N", items (name, route, damage icons, "Forecast" tag), hover/click callbacks, empty-state text.
- [ ] **Step 2:** `DownloadAssessmentsButton` downloads `duval-damage.geojson` and `duval-damage.csv` via Blob links, then shows existing download toast.
- [ ] **Step 3:** In `index.tsx`: first card → "Duval County"; `UNLOCKED_COUNTIES = ["Duval","Hillsborough"]`; detail view flies to Arlington `[-81.60, 30.345]` zoom 12.3; replace `DetailContent`/`DownloadDataButton` with the new pieces; add `collapsed` state, chevron tab at panel's right edge (vertically centered, 27×44, per Figma), panel `translate-x-[-544px]` when collapsed; reset `collapsed=false` on close.
- [ ] **Step 4:** Browser check: open Duval → panel matches Figma; collapse/expand works; close while collapsed → list view with panel open.

### Task 5: Map layers and pins

**Files:**
- Create: `src/damage/layers.ts`
- Modify: `index.tsx` (`Map` component: accept `damage` prop, ensure layers on style load, hover/click handlers)

**Interfaces:**
- Consumes: Task 2 `segmentsAt`, `pinsFrom`, `SEVERITY_COLORS`.
- Produces: `ensureDamageLayers(map: MapboxMap, icons: Record<DamageType,string>): void`, `setDamageData(map, segs: SegmentFeature[] | null): void` (null hides), `setHighlighted(map, id: string|null): void`. Source ids `damage-lines`, `damage-pins` (clustered, radius 50, sum of `reports`). Layer ids `damage-clear`, `damage-line`, `damage-line-forecast` (dashed), `damage-line-hover`, `damage-cluster`, `damage-cluster-count`, `damage-pin`, `damage-pin-icon`.

- [ ] **Step 1:** Implement layers; line color by `state` match on SEVERITY_COLORS; hover via `promoteId: "id"` + feature-state.
- [ ] **Step 2:** Wire: map hover over `damage-line` → `onHover`; click cluster → `getClusterExpansionZoom` + easeTo; click pin → `onSelect(id)`; list hover → `setHighlighted`; list click → fit segment bounds.
- [ ] **Step 3:** Browser check: lines on real roads in 3 colors + green; numbered clusters split on zoom; Map↔Satellite keeps layers.

### Task 6: Filters and timeline

**Files:**
- Create: `src/damage/MapFilters.tsx`, `src/damage/Timeline.tsx`
- Modify: `index.tsx` (state: `filters`, `stepId`; derive `segs = segmentsAt(...)` once with `useMemo`, feed panel + map)

**Interfaces:**
- Produces: `MapFilters({ filters, onChange, left })`, `Timeline({ fc, filters, stepId, onStep, left })`.

- [ ] **Step 1:** `MapFilters`: two glass pills "ROADS TYPE" / "DAMAGE TYPE" (Figma styles), dropdown of checkboxes, unchecked-count badge, closes on outside click/Escape.
- [ ] **Step 2:** `Timeline`: glass panel per Figma; group labels Before/Disaster/After/Forecast with dates/times; each step a clickable marker with mini bars (widths ∝ summarize counts at that step); selected step outlined; forecast region dimmed; First/Latest buttons.
- [ ] **Step 3:** Both positioned left of map area: `left = collapsed ? 48 : 564`, animated with the panel.
- [ ] **Step 4:** Browser check: unchecking Flooding changes map, totals, timeline bars together; Before → all green, 0 damaged; forecast step adds dashed lines.

### Task 7: Final verification

- [ ] `node --test src/damage/` all pass; `npx tsc --noEmit -p .` no new errors in `src/damage`; `npm run build` succeeds.
- [ ] Browser: full walkthrough of spec goals 1–7 and Review Focus 1–5; console has no new errors besides known Mapbox satellite 429s.
