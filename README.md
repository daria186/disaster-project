# Disaster Project

Road damage assessment for Duval County, Florida, after a storm: a live Mapbox map of
damaged roads by severity (Critical / Medium / Low), a sidebar list grouped by severity,
filters by road and damage type, a timeline of assessments (before, disaster, right after,
hourly updates to the final Nov 12 assessment), and a detail view for each road with its
individual damages outlined on an aerial photo. Built with React 19, Vite, Tailwind CSS v4
and Mapbox GL JS (started from a Figma Make export).

All damage data is generated sample data (`public/damage-sample.geojson`, made by
`scripts/generate-damage-sample.mjs` and `scripts/add-damage-history.mjs`), and the aerial
photo in the road detail view (`public/fake-road.jpg`) is a stand-in from the design.

## Getting started

```bash
npm install
cp .env.example .env      # then paste your Mapbox token into .env
npm run dev               # Vite dev server on http://localhost:8443
```

### Mapbox token

The map needs a Mapbox **public** access token (`pk.…`). Copy `.env.example` to `.env`
and set:

```
VITE_MAPBOX_TOKEN=pk.your_token_here
```

Get a token at https://account.mapbox.com/access-tokens/.

## Scripts

- `npm run dev` — start the dev server (port 8443)
- `npm run build` — production build
- `npm run preview` — preview the production build
- `node --test src/damage/*.test.ts` — unit tests for the damage model, timeline and road details

## Structure

- `src/App.tsx` — app entry
- `src/imports/Frame2147232729/index.tsx` — main screen: Mapbox map, sidebar, card list
- `src/imports/Frame2147232729/detail.tsx` — the mapping detail side panel
- `src/damage/` — the damage view: data model, map layers, panel, filters, timeline, road detail
- `src/index.css` — global styles, DM Sans, and the icon hover animations
- `design/` — source SVGs for the animated download / forward icons (inlined into the components)

## Behavior notes

- The **Map / Satellite** toggle and **＋ / −** controls drive the live map.
- Hovering a card shows a stroke; hovering the download control animates its icon.
- Clicking the first card slides the sidebar to a detail panel and flies the map to
  Fort Lauderdale; the ✕ returns to the list and flies back to Tampa.
