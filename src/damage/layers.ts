import mapboxgl, { type ExpressionSpecification, type GeoJSONSource, type Map as MapboxMap } from "mapbox-gl";
import { DAMAGE_TYPES, SEVERITY_COLORS, pinsFrom, type DamageType, type Severity, type ShownSegment } from "./model";
import { DAMAGE_ICON_SVGS, DAMAGE_ICON_URLS } from "./icons";
import { ROAD_PHOTO_FILE, type DetectionShape } from "./segment-detail";

// Mapbox sources + layers for the road-damage view: severity-colored lines, a hover glow,
// and clustered pins (numbered purple circles; single pins show their damage-type icon).
// Everything is re-added after a Map/Satellite style swap, since setStyle drops custom layers.

export const LINE_SOURCE = "damage-lines";
export const PIN_SOURCE = "damage-pins";
export const LINE_LAYERS = ["damage-clear", "damage-line", "damage-line-forecast"];
export const CLUSTER_LAYER = "damage-cluster";
export const PIN_LAYER = "damage-pin";
const PIN_PURPLE = "#6266e6";
type SourceData = Parameters<GeoJSONSource["setData"]>[0];
const EMPTY = { type: "FeatureCollection", features: [] } as SourceData;

const stateColor: ExpressionSpecification = [
  "match",
  ["get", "state"],
  "critical", SEVERITY_COLORS.critical,
  "high", SEVERITY_COLORS.high,
  "moderate", SEVERITY_COLORS.moderate,
  SEVERITY_COLORS.clear,
];
const hovered: ExpressionSpecification = ["boolean", ["feature-state", "hover"], false];
// Zoom must be the outermost expression, so the hover case sits inside each zoom stop.
const damagedWidth: ExpressionSpecification = ["interpolate", ["linear"], ["zoom"], 10, ["case", hovered, 6, 2.5], 14, ["case", hovered, 8, 4.5]];

/** Pin image: white ring, purple disc, the damage icon in white (Figma "Group 2147227528"). */
function pinSvg(iconSvg: string): string {
  const inner = iconSvg.replace(/^[\s\S]*?<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");
  const white = inner.replace(/#282823|#000000|black/gi, "#FEFEFB");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48">
<defs><filter id="s" x="0" y="0" width="48" height="48" filterUnits="userSpaceOnUse"><feDropShadow dx="0" dy="3" stdDeviation="2.5" flood-opacity="0.25"/></filter></defs>
<g filter="url(#s)"><circle cx="24" cy="21" r="18" fill="#FEFEFB" stroke="${PIN_PURPLE}"/><circle cx="24" cy="21" r="14" fill="${PIN_PURPLE}"/></g>
<svg x="16" y="13" width="16" height="16" viewBox="0 0 16 16" fill="none">${white}</svg></svg>`;
}

let pinImages: Promise<Record<DamageType, ImageData>> | null = null;
/** Rasterise the pin SVGs once, at 2× for sharp pins on retina screens. */
function loadPinImages(): Promise<Record<DamageType, ImageData>> {
  pinImages ??= Promise.all(
    DAMAGE_TYPES.map(
      ({ id }) =>
        new Promise<[DamageType, ImageData]>((resolve, reject) => {
          const img = new Image(48, 48);
          img.onload = () => {
            const canvas = Object.assign(document.createElement("canvas"), { width: 96, height: 96 });
            const ctx = canvas.getContext("2d")!;
            ctx.drawImage(img, 0, 0, 96, 96);
            resolve([id, ctx.getImageData(0, 0, 96, 96)]);
          };
          img.onerror = reject;
          img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(pinSvg(DAMAGE_ICON_SVGS[id]));
        }),
    ),
  ).then((pairs) => Object.fromEntries(pairs) as Record<DamageType, ImageData>);
  return pinImages;
}

function addPinImages(map: MapboxMap) {
  loadPinImages().then((imgs) => {
    for (const [id, data] of Object.entries(imgs)) {
      const name = `pin-${id}`;
      if (!map.hasImage(name)) map.addImage(name, data, { pixelRatio: 2 });
    }
  });
}

/** Add the damage sources and layers if they're missing (after first load or a style swap). */
export function ensureDamageLayers(map: MapboxMap) {
  addPinImages(map);
  if (map.getSource(LINE_SOURCE)) return;
  map.addSource(LINE_SOURCE, { type: "geojson", data: EMPTY, promoteId: "id" });
  map.addSource(PIN_SOURCE, {
    type: "geojson",
    data: EMPTY,
    cluster: true,
    clusterRadius: 90,
    clusterMaxZoom: 15,
    clusterProperties: { reports: ["+", ["get", "reports"]] },
  });
  const lineBase = { type: "line" as const, source: LINE_SOURCE, layout: { "line-cap": "round" as const, "line-join": "round" as const } };
  // Hover glow sits under every line.
  map.addLayer({
    ...lineBase,
    id: "damage-line-hover",
    filter: ["!=", ["get", "state"], "clear"],
    paint: { "line-color": stateColor, "line-width": 14, "line-blur": 4, "line-opacity": ["case", hovered, 0.55, 0] },
  });
  map.addLayer({
    ...lineBase,
    id: "damage-clear",
    filter: ["==", ["get", "state"], "clear"],
    paint: { "line-color": SEVERITY_COLORS.clear, "line-width": ["interpolate", ["linear"], ["zoom"], 10, 1.5, 14, 3], "line-opacity": 0.85 },
  });
  map.addLayer({
    ...lineBase,
    id: "damage-line",
    filter: ["all", ["!=", ["get", "state"], "clear"], ["!", ["get", "forecast"]]],
    paint: { "line-color": stateColor, "line-width": damagedWidth },
  });
  map.addLayer({
    ...lineBase,
    id: "damage-line-forecast",
    filter: ["all", ["!=", ["get", "state"], "clear"], ["get", "forecast"]],
    layout: { "line-join": "round" },
    paint: {
      "line-color": stateColor,
      "line-width": damagedWidth,
      "line-dasharray": [1.5, 1.2],
      "line-opacity": 0.85,
    },
  });
  // Clusters: white ring + purple disc + summed report count (Figma "Ellipse 33/32").
  map.addLayer({
    id: CLUSTER_LAYER,
    type: "circle",
    source: PIN_SOURCE,
    filter: ["has", "point_count"],
    paint: { "circle-radius": 18, "circle-color": "#fefefb", "circle-stroke-color": PIN_PURPLE, "circle-stroke-width": 1 },
  });
  map.addLayer({
    id: "damage-cluster-fill",
    type: "circle",
    source: PIN_SOURCE,
    filter: ["has", "point_count"],
    paint: { "circle-radius": 14, "circle-color": PIN_PURPLE },
  });
  map.addLayer({
    id: "damage-cluster-count",
    type: "symbol",
    source: PIN_SOURCE,
    filter: ["has", "point_count"],
    layout: {
      "text-field": ["to-string", ["get", "reports"]],
      "text-font": ["DIN Pro Medium", "Arial Unicode MS Regular"],
      "text-size": 12,
      "text-allow-overlap": true,
    },
    paint: { "text-color": "#ffffff" },
  });
  map.addLayer({
    id: PIN_LAYER,
    type: "symbol",
    source: PIN_SOURCE,
    filter: ["!", ["has", "point_count"]],
    layout: {
      "icon-image": ["concat", "pin-", ["get", "damageType"]],
      "icon-allow-overlap": true,
      "icon-anchor": "center",
      "icon-offset": [0, 3],
    },
    paint: { "icon-opacity": ["case", ["get", "forecast"], 0.75, 1] },
  });
}

/** Show these segments (null hides the damage view entirely). */
export function setDamageData(map: MapboxMap, segs: ShownSegment[] | null) {
  const lines = map.getSource(LINE_SOURCE) as GeoJSONSource | undefined;
  const pins = map.getSource(PIN_SOURCE) as GeoJSONSource | undefined;
  if (!lines || !pins) return;
  lines.setData(segs ? ({ type: "FeatureCollection", features: segs } as unknown as SourceData) : EMPTY);
  pins.setData(segs ? (pinsFrom(segs) as unknown as SourceData) : EMPTY);
}

/** Glow one segment (or none). Remembers the last id so it can clear exactly that one. */
let lastHover: string | null = null;
export function setHighlighted(map: MapboxMap, id: string | null) {
  if (!map.getSource(LINE_SOURCE)) return;
  if (lastHover && lastHover !== id) map.setFeatureState({ source: LINE_SOURCE, id: lastHover }, { hover: false });
  if (id) map.setFeatureState({ source: LINE_SOURCE, id }, { hover: true });
  lastHover = id;
}

/** Bounds of one segment, for flying to it from the list. */
export function segmentBounds(seg: ShownSegment): [[number, number], [number, number]] {
  const xs = seg.geometry.coordinates.map((c) => c[0]);
  const ys = seg.geometry.coordinates.map((c) => c[1]);
  return [
    [Math.min(...xs), Math.min(...ys)],
    [Math.max(...xs), Math.max(...ys)],
  ];
}

// ---------------------------------------------------------------------------------------------
// Segment detail: the chosen road stays bright while the rest dim, pins and clusters step aside,
// and each damage on the road is drawn as a translucent blob inside a box with a label on its
// top-left corner (Figma "Blob Label": red for Critical, yellow for Medium, green for Low).

export const DETECTION_SOURCE = "damage-detections";
const DETECTION_BOX_SOURCE = "damage-detection-boxes";
const LINE_BASE_OPACITY: Record<string, number> = { "damage-clear": 0.85, "damage-line": 1, "damage-line-forecast": 0.85 };
export const DETECTION_COLORS: Record<Severity, string> = { critical: "#d82d2d", high: "#ffc803", moderate: "#51e512" };
const detColor: ExpressionSpecification = ["match", ["get", "severity"], "critical", DETECTION_COLORS.critical, "high", DETECTION_COLORS.high, DETECTION_COLORS.moderate];
const detHover: ExpressionSpecification = ["boolean", ["feature-state", "hover"], false];

/** Add the detection sources and layers if missing (after first load or a style swap). */
export function ensureDetectionLayers(map: MapboxMap) {
  if (map.getSource(DETECTION_SOURCE)) return;
  map.addSource(DETECTION_SOURCE, { type: "geojson", data: EMPTY, promoteId: "id" });
  map.addSource(DETECTION_BOX_SOURCE, { type: "geojson", data: EMPTY, promoteId: "id" });
  const before = map.getLayer(CLUSTER_LAYER) ? CLUSTER_LAYER : undefined;
  map.addLayer(
    { id: "damage-detection-fill", type: "fill", source: DETECTION_SOURCE, paint: { "fill-color": detColor, "fill-opacity": ["case", detHover, 0.8, 0.6] } },
    before,
  );
  map.addLayer(
    { id: "damage-detection-outline", type: "line", source: DETECTION_SOURCE, paint: { "line-color": detColor, "line-width": 1, "line-opacity": 0.9 } },
    before,
  );
  map.addLayer(
    { id: "damage-detection-box", type: "line", source: DETECTION_BOX_SOURCE, paint: { "line-color": detColor, "line-width": ["case", detHover, 3, 2] } },
    before,
  );
}

let labelMarkers: mapboxgl.Marker[] = [];
/** Draw these detections (empty array or null clears them). */
export function setDetections(map: MapboxMap, shapes: DetectionShape[] | null) {
  const blobs = map.getSource(DETECTION_SOURCE) as GeoJSONSource | undefined;
  const boxes = map.getSource(DETECTION_BOX_SOURCE) as GeoJSONSource | undefined;
  const list = shapes ?? [];
  blobs?.setData({
    type: "FeatureCollection",
    features: list.map((d) => ({ type: "Feature", properties: { id: d.item.id, severity: d.item.severity }, geometry: { type: "Polygon", coordinates: d.blob } })),
  } as SourceData);
  boxes?.setData({
    type: "FeatureCollection",
    features: list.map((d) => {
      const [[w, so], [e, n]] = d.box;
      return { type: "Feature", properties: { id: d.item.id, severity: d.item.severity }, geometry: { type: "Polygon", coordinates: [[[w, so], [e, so], [e, n], [w, n], [w, so]]] } };
    }),
  } as SourceData);

  for (const m of labelMarkers) m.remove();
  labelMarkers = [];
  for (const d of list) {
    const dark = d.item.severity === "critical";
    const el = document.createElement("div");
    el.dataset.detection = d.item.id;
    el.style.cssText = "pointer-events:none;";
    el.innerHTML = `<div style="display:flex;gap:4px;align-items:center;padding:2px 4px;margin-bottom:-2px;border-radius:1px 1px 1px 0;background:${DETECTION_COLORS[d.item.severity]}">
<img src="${DAMAGE_ICON_URLS[d.item.type]}" alt="" style="width:16px;height:16px;${dark ? "filter:brightness(0) invert(1);" : ""}"/>
<span style="padding:0 4px;font:700 12px/16px 'DM Sans',sans-serif;letter-spacing:1.32px;text-transform:uppercase;white-space:nowrap;color:${dark ? "#fefefb" : "#282823"};font-variation-settings:'opsz' 14">${DAMAGE_TYPES.find((t) => t.id === d.item.type)?.label ?? d.item.type}</span></div>`;
    labelMarkers.push(new mapboxgl.Marker({ element: el, anchor: "bottom-left" }).setLngLat(d.labelAt).addTo(map));
  }
}

let lastDetHover: string | null = null;
/** Brighten one detection (hovered in the panel), or none. */
export function setDetectionHover(map: MapboxMap, id: string | null) {
  for (const src of [DETECTION_SOURCE, DETECTION_BOX_SOURCE]) {
    if (!map.getSource(src)) continue;
    if (lastDetHover && lastDetHover !== id) map.setFeatureState({ source: src, id: lastDetHover }, { hover: false });
    if (id) map.setFeatureState({ source: src, id }, { hover: true });
  }
  lastDetHover = id;
}

/** Focus one road: it stays bright, the others dim, and pins/clusters hide. null restores all. */
export function setFocus(map: MapboxMap, id: string | null) {
  for (const layer of LINE_LAYERS) {
    if (!map.getLayer(layer)) continue;
    const base = LINE_BASE_OPACITY[layer] ?? 1;
    map.setPaintProperty(layer, "line-opacity", id ? ["case", ["==", ["get", "id"], id], base, 0.25] : base);
  }
  for (const layer of [CLUSTER_LAYER, "damage-cluster-fill", "damage-cluster-count", PIN_LAYER]) {
    if (map.getLayer(layer)) map.setLayoutProperty(layer, "visibility", id ? "none" : "visible");
  }
}

// Stand-in aerial photo under the open road (see roadPhotoCorners). It sits above the road lines
// and below the damage outlines, so the photo's own road is what you see, like in the design.
const PHOTO_SOURCE = "damage-road-photo";
const PHOTO_LAYER = "damage-road-photo";
type Corners = [[number, number], [number, number], [number, number], [number, number]];
/** Show the photo at these corners, or hide it (null). */
export function setRoadPhoto(map: MapboxMap, corners: Corners | null) {
  const src = map.getSource(PHOTO_SOURCE) as mapboxgl.ImageSource | undefined;
  if (!corners) {
    if (map.getLayer(PHOTO_LAYER)) map.setLayoutProperty(PHOTO_LAYER, "visibility", "none");
    return;
  }
  if (src) src.setCoordinates(corners);
  else map.addSource(PHOTO_SOURCE, { type: "image", url: `${import.meta.env.BASE_URL}${ROAD_PHOTO_FILE}`, coordinates: corners });
  if (!map.getLayer(PHOTO_LAYER)) {
    const before = map.getLayer("damage-detection-fill") ? "damage-detection-fill" : undefined;
    map.addLayer({ id: PHOTO_LAYER, type: "raster", source: PHOTO_SOURCE, paint: { "raster-fade-duration": 0, "raster-opacity": 1 } }, before);
  }
  map.setLayoutProperty(PHOTO_LAYER, "visibility", "visible");
}
