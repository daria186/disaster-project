# Disaster damage view — design

Date: 2026-12-04
Figma: `Disasters-project`, frame "Mapping panel" (node 4702:13924, file key `tN0kibFpoSknjuKtCak5I2`)

## Intent

Turn the sidewalk-mapping app into a **disaster damage assessment and visualization tool**.
Today, opening a county card shows sidewalk metrics (total sidewalks, single/double/no sidewalk)
that are placeholder numbers and wrong for this purpose. After the change, opening a county shows
which roads were damaged by a disaster, how badly, where, what kind of damage, and how that
changed over time.

There is no real damage feed yet. The app runs on **realistic sample data** (the user's choice),
built so that real data can later replace one file without touching the UI.

## Goals

1. The county view shows road damage instead of sidewalk metrics, matching the Figma frame.
2. Damaged road segments are drawn on the map in **three severity colors**:
   Critical `#ff0303`, High `#ff5703`, Moderate `#ffc803`. Inspected roads with no damage are drawn
   green `#51e512` (as in the Figma map and legend bar). This green is not a damage level.
3. **Pins** mark specific damage locations on the map.
4. The side panel can be **collapsed and re-opened**.
5. **Road Type** and **Damage Type** filters sit at the top of the map.
6. A **Road damage timeline** sits at the bottom of the map.
7. Every number on screen (total, per-severity counts, "Showing 5/68", legend bar proportions,
   timeline mini-bars) is **computed from the same data**, so the numbers always agree.

## Non-goals

- A real damage data feed, backend, or API.
- Search ("Search for street or area" stays as a non-functional placeholder, as today).
- A per-segment detail page, and the PDF download that belongs to it.
- The "Street view" and "?" help map buttons do anything (shown as in the design, inert).
- The History page in the left nav rail.
- Changing the county list view (the cards screen) beyond pointing its first card at the new county.

## Anti-goals (would be a failure even if it technically works)

- Numbers that contradict each other (e.g. the header says 675 but the groups add up to 120).
- Damage lines that float off the real roads.
- Breaking the existing list view, Map/Satellite toggle, zoom, or county outlines.

## Constraints

- Existing stack only: React 19, Vite, Tailwind v4, Mapbox GL JS 3. No new runtime dependencies.
- The user's Mapbox token can't load satellite photo tiles (Mapbox returns 429), and can't load the
  original private map style. The map basemap is the public `light-v11` style. The app opens on
  **Map**, not Satellite, even though the Figma frame shows Satellite.
- The page is a fixed desktop layout (1512×920 design), as today. No mobile layout.
- Project is not a git repo (unzipped copy); changes stay in this local copy.

## Approaches considered (for the sample road data)

1. **Real road shapes from OpenStreetMap, saved as a static file (chosen).** A one-off script
   queries the public Overpass API for named major roads in the Jacksonville area shown in the
   design (Arlington, Blount Island, St. Johns River crossings), cuts them into segments, and
   assigns seeded-random severity, damage types and report times. Output is
   `public/damage-sample.geojson`. Lines sit exactly on real roads; data is fixed and reviewable;
   swapping in real data later means replacing one file with the same fields.
2. **Hand-traced coordinates.** No network step, but lines drift off roads and it takes long to
   get dozens of convincing segments.
3. **Pull road geometry from the Mapbox basemap at runtime.** No data file, but results change with
   zoom and tile loading, can't be counted reliably, and don't fit the "replace one file" goal.

Chosen: **1**, my call (the user chose sample data and left the how to me).

## Location

Duval County (Jacksonville), because the design's map is Jacksonville. The Figma title says
"Dade County" and its list uses Bradenton road names; both are placeholders and inconsistent with
the map. Title becomes **"Mapping of Duval County"**; list items use the real road names from the
data. (My call.) Duval is added to the unlocked counties and becomes the first card in the list
view, replacing "Broward County". Opening it flies the map to the Arlington area of Jacksonville.

## Data model (`public/damage-sample.geojson`)

FeatureCollection of `LineString` features, one per road segment:

| property | type | notes |
|---|---|---|
| `id` | string | stable, e.g. `seg-042` |
| `name` | string | list title, e.g. "Both directions near Merrill Rd" |
| `route` | string | list subtitle, e.g. "SR-115 / Arlington Expy" |
| `roadType` | `"interstate" \| "us_highway" \| "state_road" \| "local"` | from OSM `highway`/`ref` tags |
| `severity` | `"critical" \| "high" \| "moderate" \| "clear"` | `clear` = inspected, no damage |
| `damageTypes` | array of `"debris" \| "fallen_trees" \| "flooding" \| "washout" \| "power_lines"` | empty when clear |
| `reports` | number | damage reports on this segment; drives pin numbers |
| `reportedAt` | ISO time | when damage was first known; drives the timeline |
| `forecast` | boolean | `true` = predicted damage, only shown on Forecast steps |

Target volume: roughly 100–150 damaged segments plus clear segments, with Moderate > High >
Critical (the design's proportions: 405 / 202 / 68). Exact counts come out of the generator.
The generator script lives in `scripts/` with a fixed seed so it is reproducible.

## Side panel (county view)

Replaces the current `DetailContent` (sidewalk metrics). Top to bottom, per the Figma frame:

- Meta line: "UPDATED NOV 5, 1:00 AM • UPDATES HOURLY" — the time follows the selected timeline step.
- Title "Mapping of Duval County" and the close (✕) button, which returns to the list view as today.
- "Damaged Road Segments" + the total (large number).
- Legend bar: three blocks (red / yellow gradient / green) as in the design, widths proportional
  to Critical+High / Moderate / Clear counts.
- Three collapsible groups — **Critical**, **High**, **Moderate** — each with a color square and a
  count chip. Critical is open by default; others collapsed (chevron toggles).
- Each group lists segments, 5 per page, with "Showing 5/68" and page buttons (prev, 1 2 3 … N, next).
- Each item: name, route, and the damage-type icons on the right.
- **Hover** an item → that segment is highlighted on the map (design annotation).
  **Click** an item → map flies to that segment.
- Bottom: "Download assessments" button. Downloads the currently filtered segments as **GeoJSON
  and CSV** (design annotation: county view offers GeoJSON and CSV, no PDF).

## Collapse

A small tab (chevron) on the panel's right edge, vertically centered, as in the design.
Click → the panel slides out to the left, leaving only the tab (chevron flips). Click again →
it slides back. The map's framing padding updates so content isn't hidden behind the panel.
Filters and timeline shift left to use the freed space. (Exact collapsed position is my call.)

## Map

- Damaged segments drawn as lines colored by severity; clear segments in green, thinner.
- Hovered (from list or map) segment: thicker line with a light halo, matching the Figma hover note.
- **Pins:** one point per damaged segment (midpoint), clustered with Mapbox clustering. Clusters
  render as purple `#6266e6` circles with a white ring and the summed report count, as in the design.
  Single unclustered pins show a purple circle with the segment's main damage-type icon.
  Clicking a cluster zooms in; clicking a pin highlights and scrolls to its item in the list.
- Filters and timeline apply to lines and pins alike.
- Florida county outlines stay as today.

## Filters (top of map)

Two glass pill buttons — **ROADS TYPE** and **DAMAGE TYPE** — at the top-left of the map area.
Each opens a dropdown of checkboxes (all checked by default):

- Road type: Interstate, US highway, State road, Local.
- Damage type: Debris, Fallen trees, Flooding, Washouts, Power lines.

A segment is shown if its road type is checked and **any** of its damage types is checked
(clear segments follow only the road-type filter). Filters update the map, the panel counts and
lists, and the timeline mini-bars together. A pill shows a count badge when something is unchecked.

## Timeline (bottom of map)

Glass panel, "ROAD DAMAGE TIMELINE", as in the design:

- Steps: **Before** (Nov 3, 9:00 PM) · **Disaster** (Nov 4, 11:00 AM) · **After** (Nov 5, 1:00 AM,
  the default, "current") · **Forecast** hourly steps 2:00–8:00 AM.
- Each step has a mini severity bar (red/yellow/green) computed from the data at that time.
- Selecting a step shows damage known by that time (`reportedAt ≤ step`). Before shows no damage.
  Forecast steps add `forecast: true` segments, drawn semi-transparent / dashed, and the forecast
  area of the timeline is visually dimmed, as in the design.
- "First" and "Latest" buttons jump to Before and After.
- The panel's "UPDATED …" line follows the selected step.

## Icons and assets

Damage-type icons (debris, fallen trees, flooding, washouts, high voltage), chevrons, pagination
arrows and the timeline markers are downloaded from the Figma frame into `src/assets/` and used
as-is. Existing logo, nav rail, avatar and Map/Satellite + zoom controls are reused.

## Decisions settled after review (my calls)

- **Figma access:** the builder has the Figma frame (read via the Figma connector), including its
  screenshot and downloadable assets; "as in the design" refers to it.
- **Where the new pieces show:** the damage lines, pins, filters and timeline appear **only in the
  county view** (Duval open). The list view (Florida-wide, county cards) stays as it is today.
- **What collapses:** in the county view, the **whole 544px panel** (nav rail, search and content)
  slides out to the left, leaving the chevron tab at the screen's left edge. The list view has no
  collapse. Closing the county (✕) always re-opens the panel in the list view.
- **Forecast steps:** forecast segments count everywhere on that step (header total, groups, lists,
  download, map), drawn dashed on the map and tagged "Forecast" in the list. The meta line reads
  "FORECAST FOR NOV 5, 4:00 AM • UPDATES HOURLY".
- **Clear (green) roads:** inspected roads with no damage are shown on every step, including
  Before (where every included road is green). A damaged segment appears green before its
  `reportedAt`, then switches to its severity color. Timeline mini-bars are computed the same way.
- **Broward:** the Duval card replaces the Broward card, and Broward is removed from the unlocked
  counties, so the outlines match the list (Duval and Hillsborough unlocked).

## Left to the builder

- Component/file split (e.g. move the new panel, filters and timeline out of the 743-line
  `index.tsx` into their own files).
- Exact animation timings (reuse the existing 420 ms ease used by the panel).
- Which Jacksonville roads to include, as long as they're the major ones visible in the design's area.
- Empty states (e.g. filters exclude everything → "No damaged segments match these filters").
