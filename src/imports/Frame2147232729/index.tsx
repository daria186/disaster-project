import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import mapboxgl, { Map as MapboxMap, type ExpressionSpecification } from "mapbox-gl";
import "mapbox-gl/dist/mapbox-gl.css";
import svgPaths from "./svg-m6yz9c1k53";
import imgFrame2147231343 from "./befa79ce294fb021abcbc1a559e72432a498d496.png";
import { showRequestSentToast } from "./detail";
import {
  DAMAGE_TYPES,
  DEFAULT_STEP_ID,
  SEVERITIES,
  TIMELINES,
  allFilters,
  damageTypeCounts,
  segmentsAt,
  summarize,
  timelineItems,
  type Filters,
  type SegmentCollection,
  type Severity,
  type ShownSegment,
  type TimelineVersion,
} from "../../damage/model";
import {
  CLUSTER_LAYER,
  LINE_LAYERS,
  PIN_LAYER,
  PIN_SOURCE,
  ensureDamageLayers,
  ensureDetectionLayers,
  segmentBounds,
  setDamageData,
  setDetectionHover,
  setDetections,
  setFocus,
  setHighlighted,
  setRoadPhoto,
} from "../../damage/layers";
import { SegmentDetail, type SegmentDetailProps } from "../../damage/SegmentDetail";
import { detectionShapes, roadPhotoCorners, segmentDetails, type DetectionShape } from "../../damage/segment-detail";
import { CollapseTab, DamagePanel, DownloadAssessmentsButton } from "../../damage/DamagePanel";
import { MapFilters } from "../../damage/MapFilters";
import { Timeline } from "../../damage/Timeline";
import chevronIcon from "../../assets/damage/chevron-right.svg";

const MAP_STYLES = {
  // Was a private custom style (mapbox://styles/vladduhnov/cminomcoe006p01s74jbd620u) that only
  // that account's tokens can load; Mapbox's public Light style works with any token.
  map: "mapbox://styles/mapbox/light-v11",
  satellite: "mapbox://styles/mapbox/satellite-streets-v12",
} as const;

type MapStyleKey = keyof typeof MAP_STYLES;

// A county the user clicked on the map. `locked` = not an unlocked/mapped county.
type PickedCounty = { id: string | number; name: string; locked: boolean };

// Home view: the Florida peninsula (where the mappings are), framed clear of the ~544px sidebar.
const FLORIDA_BOUNDS: [[number, number], [number, number]] = [
  [-83.4, 24.4], // SW (Gulf coast / Key West)
  [-79.9, 30.7], // NE (Atlantic coast / north Florida)
];
const HOME_FIT = { padding: { top: 56, right: 56, bottom: 56, left: 584 } };
// The county with damage data (sample): Duval / Jacksonville. The map frames this area when it's open.
const DAMAGE_COUNTY = "Duval";
const DAMAGE_URL = `${import.meta.env.BASE_URL}damage-sample.geojson`;
// The timeline shows the hourly assessments through the final one on Nov 12 (no forecast).
const TIMELINE_VERSION: TimelineVersion = "complete";
const DAMAGE_BOUNDS: [[number, number], [number, number]] = [
  [-81.68, 30.29],
  [-81.5, 30.42],
];
const PANEL_WIDTH = 544;
// Room for the panel (left), filters (top) and timeline (bottom) when framing the damage area.
const damagePadding = (collapsed: boolean) => ({ top: 80, right: 72, bottom: 184, left: (collapsed ? 0 : PANEL_WIDTH) + 40 });

// Florida county boundaries (FDOT dataset), served from public/. BASE_URL handles the Pages sub-path.
const COUNTIES_URL = `${import.meta.env.BASE_URL}florida-counties.geojson`;
// "Unlocked" counties (data available) render with no fill so they stand out; all others are dimmed.
const UNLOCKED_COUNTIES = [DAMAGE_COUNTY, "Hillsborough"];

const COUNTY_PICK_COLOR = "#6266e6"; // picked county → purple stroke + fill (both basemaps)

// County border is gray on the Map basemap, near-white on Satellite (so it stays legible), and
// turns purple while the county is picked. Feature-state `picked` wins over the basemap default.
const countyLineColor = (styleKey: MapStyleKey): ExpressionSpecification => [
  "case",
  ["boolean", ["feature-state", "picked"], false],
  COUNTY_PICK_COLOR,
  styleKey === "satellite" ? "#fefefb" : "#676765",
];

// Fill color: purple while picked, otherwise the neutral dim gray.
const COUNTY_FILL_COLOR: ExpressionSpecification = [
  "case",
  ["boolean", ["feature-state", "picked"], false],
  COUNTY_PICK_COLOR,
  "#676765",
];

// Fill opacity by state (picked > hover > resting). Resting for locked counties is 20% on the Map
// basemap and 65% on Satellite (heavier dim so they read against the imagery); unlocked stay at 0.
const countyFillOpacity = (styleKey: MapStyleKey): ExpressionSpecification => [
  "case",
  ["boolean", ["feature-state", "picked"], false],
  0.1,
  ["boolean", ["feature-state", "hover"], false],
  0.05,
  ["in", ["get", "County"], ["literal", UNLOCKED_COUNTIES]],
  0,
  styleKey === "satellite" ? 0.65 : 0.2,
];

/** Add the county fill + boundary layers (or just refresh the border color for the current basemap).
 *  Re-runs on every style load so the layers survive Map/Satellite swaps. */
function addCountyLayers(map: MapboxMap, styleKey: MapStyleKey) {
  if (map.getSource("counties")) {
    if (map.getLayer("counties-line")) map.setPaintProperty("counties-line", "line-color", countyLineColor(styleKey));
    if (map.getLayer("counties-fill")) map.setPaintProperty("counties-fill", "fill-opacity", countyFillOpacity(styleKey));
    return;
  }
  map.addSource("counties", { type: "geojson", data: COUNTIES_URL });
  map.addLayer({
    id: "counties-fill",
    type: "fill",
    source: "counties",
    paint: {
      "fill-color": COUNTY_FILL_COLOR,
      "fill-opacity": countyFillOpacity(styleKey),
    },
  });
  map.addLayer({
    id: "counties-line",
    type: "line",
    source: "counties",
    paint: { "line-color": countyLineColor(styleKey), "line-width": 1 },
  });
}

function Map({
  mapRef,
  styleKey,
  pickedId,
  onPick,
  damage,
  hoveredSeg,
  onHoverSeg,
  onSelectSeg,
  focus,
  hoveredItem,
}: {
  mapRef: RefObject<MapboxMap | null>;
  styleKey: MapStyleKey;
  pickedId: string | number | null;
  onPick: (pick: PickedCounty) => void;
  /** Segments to draw for the damage view; null when no county is open. */
  damage: ShownSegment[] | null;
  hoveredSeg: string | null;
  onHoverSeg: (id: string | null) => void;
  onSelectSeg: (id: string) => void;
  /** Segment detail: the road in focus and its damages to outline; null otherwise. */
  focus: { id: string; shapes: DetectionShape[]; photo: ReturnType<typeof roadPhotoCorners> } | null;
  /** Damage hovered in the detail panel, brightened on the map. */
  hoveredItem: string | null;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const styleInitialized = useRef(false);
  const styleKeyRef = useRef(styleKey);
  styleKeyRef.current = styleKey;
  // Mirror props into refs so the once-bound map listeners always read the latest values.
  const pickedIdRef = useRef(pickedId);
  pickedIdRef.current = pickedId;
  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;
  const damageRef = useRef(damage);
  damageRef.current = damage;
  const hoveredSegRef = useRef(hoveredSeg);
  hoveredSegRef.current = hoveredSeg;
  const focusRef = useRef(focus);
  focusRef.current = focus;
  const segHandlers = useRef({ onHoverSeg, onSelectSeg });
  segHandlers.current = { onHoverSeg, onSelectSeg };
  // Last county we applied the `picked` state to, so we can clear exactly it when the pick changes.
  const prevPickedIdRef = useRef<string | number | null>(null);

  // Create the map once, on mount.
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    mapboxgl.accessToken = import.meta.env.VITE_MAPBOX_TOKEN;
    const map = new mapboxgl.Map({
      container: containerRef.current,
      style: MAP_STYLES[styleKey],
      center: [-81.5, 27.8],
      zoom: 6,
      preserveDrawingBuffer: true,
    });
    mapRef.current = map;
    map.on("error", (e) => console.error("[mapbox]", e.error?.message ?? e));
    // Frame the whole peninsula the first time the map has a real size (on load or the first
    // resize). The size-full container can start at 0 before layout, so a constructor `bounds`
    // or a load-only fit can misfire — this refits once the container is actually measured.
    let framed = false;
    const frameFlorida = () => {
      if (framed) return;
      const el = map.getContainer();
      if (el.clientWidth > 0 && el.clientHeight > 0) {
        framed = true;
        map.fitBounds(FLORIDA_BOUNDS, HOME_FIT);
      }
    };
    map.on("load", frameFlorida);
    map.on("resize", frameFlorida);

    // Hover is transient and lives here; the picked county is lifted to React (see pickedId prop)
    // so the "request mapping" card and its dismiss button stay in sync with the selection.
    let hoveredId: string | number | null = null;

    // Draw the Florida counties once the style is ready, re-adding after Map/Satellite swaps
    // (setStyle drops custom layers). styledata fires on initial load and after each setStyle.
    const ensureCounties = () => {
      // addCountyLayers no-ops if already added; it throws only if the style JSON isn't parsed
      // yet, in which case a later styledata/style.load fires and retries. setStyle wipes
      // feature-state, so re-apply the current pick after every re-add.
      try {
        addCountyLayers(map, styleKeyRef.current);
        if (pickedIdRef.current !== null) {
          map.setFeatureState({ source: "counties", id: pickedIdRef.current }, { picked: true });
        }
      } catch {
        /* style not ready yet — will retry on the next event */
      }
    };
    map.on("load", ensureCounties);
    map.on("style.load", ensureCounties);
    map.on("styledata", ensureCounties);
    ensureCounties();

    // Damage layers go above the counties; refill them after a style swap. Only on load /
    // style.load: adding symbol layers from a mid-render "styledata" event crashes Mapbox placement.
    const ensureDamage = () => {
      if (map.getSource(PIN_SOURCE)) return;
      ensureCounties();
      ensureDamageLayers(map);
      ensureDetectionLayers(map);
      setDamageData(map, damageRef.current);
      setHighlighted(map, hoveredSegRef.current);
      setFocus(map, focusRef.current?.id ?? null);
      setDetections(map, focusRef.current?.shapes ?? null);
      setRoadPhoto(map, focusRef.current?.photo ?? null);
    };
    map.on("load", ensureDamage);
    map.on("style.load", ensureDamage);

    // Hover: highlight the county under the cursor (fill → 5%).
    map.on("mousemove", "counties-fill", (e) => {
      if (damageRef.current) return; // a county is open: the damage layers own the pointer
      map.getCanvas().style.cursor = "pointer";
      const id = e.features?.[0]?.id;
      if (id == null) return;
      if (hoveredId !== null && hoveredId !== id) {
        map.setFeatureState({ source: "counties", id: hoveredId }, { hover: false });
      }
      hoveredId = id;
      map.setFeatureState({ source: "counties", id: hoveredId }, { hover: true });
    });
    map.on("mouseleave", "counties-fill", () => {
      map.getCanvas().style.cursor = "";
      if (hoveredId !== null) map.setFeatureState({ source: "counties", id: hoveredId }, { hover: false });
      hoveredId = null;
    });

    // Pick: click a county to select it. Reported up to React, which drives the feature-state
    // (see the pickedId effect below) and shows the "request mapping" card for locked areas.
    map.on("click", "counties-fill", (e) => {
      if (damageRef.current) return;
      const f = e.features?.[0];
      if (f?.id == null) return;
      const name = String(f.properties?.County ?? "");
      onPickRef.current({ id: f.id, name, locked: !UNLOCKED_COUNTIES.includes(name) });
    });

    // Damage view: hover a road to glow it (and its list item), click a road or pin to select it,
    // click a numbered cluster to zoom into it.
    for (const layer of LINE_LAYERS.slice(1)) {
      map.on("mousemove", layer, (e) => {
        const id = e.features?.[0]?.properties?.id as string | undefined;
        map.getCanvas().style.cursor = "pointer";
        if (id) segHandlers.current.onHoverSeg(id);
      });
      map.on("mouseleave", layer, () => {
        map.getCanvas().style.cursor = "";
        segHandlers.current.onHoverSeg(null);
      });
      map.on("click", layer, (e) => {
        // A cluster or pin on top owns the click (clusters zoom in, pins select their own road).
        if (map.queryRenderedFeatures(e.point, { layers: [CLUSTER_LAYER, PIN_LAYER] }).length) return;
        const id = e.features?.[0]?.properties?.id as string | undefined;
        if (id) segHandlers.current.onSelectSeg(id);
      });
    }
    for (const layer of [CLUSTER_LAYER, PIN_LAYER]) {
      map.on("mouseenter", layer, () => (map.getCanvas().style.cursor = "pointer"));
      map.on("mouseleave", layer, () => (map.getCanvas().style.cursor = ""));
    }
    map.on("click", PIN_LAYER, (e) => {
      const id = e.features?.[0]?.properties?.id as string | undefined;
      if (id) segHandlers.current.onSelectSeg(id);
    });
    map.on("click", CLUSTER_LAYER, (e) => {
      const f = e.features?.[0];
      const clusterId = f?.properties?.cluster_id;
      if (clusterId == null || f?.geometry.type !== "Point") return;
      const center = f.geometry.coordinates as [number, number];
      (map.getSource(PIN_SOURCE) as mapboxgl.GeoJSONSource).getClusterExpansionZoom(clusterId, (err, zoom) => {
        if (!err && zoom != null) map.easeTo({ center, zoom: zoom + 0.2, duration: 600 });
      });
    });

    return () => {
      map.remove();
      mapRef.current = null;
    };
    // Init once — style changes are handled by the effect below.
  }, [mapRef]);

  // Swap the basemap when the Map / Satellite toggle changes (skip initial mount).
  useEffect(() => {
    if (!styleInitialized.current) {
      styleInitialized.current = true;
      return;
    }
    mapRef.current?.setStyle(MAP_STYLES[styleKey]);
  }, [mapRef, styleKey]);

  // Reflect the picked county (React state) onto the map: clear the previous pick, mark the new
  // one. Clearing the exact prior id (rather than a source-wide reset) leaves hover state intact
  // and resets a dismissed county to its default style.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.getSource("counties")) return;
    const prev = prevPickedIdRef.current;
    if (prev !== null && prev !== pickedId) map.setFeatureState({ source: "counties", id: prev }, { picked: false });
    if (pickedId !== null) map.setFeatureState({ source: "counties", id: pickedId }, { picked: true });
    prevPickedIdRef.current = pickedId;
  }, [mapRef, pickedId]);

  // Redraw the damage lines and pins whenever the shown segments change (filters, timeline, open/close).
  useEffect(() => {
    const map = mapRef.current;
    if (map) setDamageData(map, damage);
  }, [mapRef, damage]);

  // Glow the hovered segment (from the list or the map).
  useEffect(() => {
    const map = mapRef.current;
    if (map) setHighlighted(map, hoveredSeg);
  }, [mapRef, hoveredSeg]);

  // Segment detail: focus the road and outline its damages (cleared when the detail closes).
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.getSource(PIN_SOURCE)) return;
    setFocus(map, focus?.id ?? null);
    setDetections(map, focus?.shapes ?? null);
    setRoadPhoto(map, focus?.photo ?? null);
  }, [mapRef, focus]);
  useEffect(() => {
    const map = mapRef.current;
    if (map) setDetectionHover(map, hoveredItem);
  }, [mapRef, hoveredItem]);

  return <div ref={containerRef} className="size-full" data-name="map" />;
}

function Group() {
  return (
    <div className="absolute inset-[8.33%_12.5%_12.5%_8.33%]">
      <svg className="absolute block inset-0 size-full" fill="none" preserveAspectRatio="none" viewBox="0 0 12.6667 12.6668">
        <g id="Group 2147227389">
          <path d={svgPaths.p3b3fe480} fill="var(--fill-0, white)" id="Vector (Stroke)" />
        </g>
      </svg>
    </div>
  );
}

function Chat() {
  return (
    <div className="absolute bg-[#fefefb] content-stretch flex gap-[10px] h-[56px] items-center justify-center left-[112px] pl-[20px] pr-[10px] py-[16px] rounded-[10px] top-[20px] w-[408px]" data-name="chat">
      <div aria-hidden className="absolute border border-[#bebebd] border-solid inset-0 pointer-events-none rounded-[10px]" />
      <div className="overflow-clip relative shrink-0 size-[20px]" data-name="Icon">
        <div className="absolute inset-[4.17%_5.39%_5.39%_4.17%]" data-name="Vector (Stroke)">
          <svg className="absolute block inset-0 size-full" fill="none" preserveAspectRatio="none" viewBox="0 0 18.0892 18.0892">
            <path d={svgPaths.p33f1b980} fill="var(--fill-0, #282823)" id="Vector (Stroke)" />
          </svg>
        </div>
      </div>
      <p className="[word-break:break-word] flex-[1_0_0] font-['DM_Sans:Light',sans-serif] font-light leading-[24px] min-w-px relative text-[#939391] text-[16px]" style={{ fontVariationSettings: '"opsz" 14' }}>
        Search for street or area
      </p>
    </div>
  );
}

function Frame2() {
  return (
    <div className="content-stretch flex flex-col gap-[72px] items-center relative shrink-0 w-full">
      <div className="relative shrink-0 size-[32px]" data-name="Logo">
        <div className="-translate-x-1/2 absolute aspect-[302/403] bottom-0 left-1/2 top-0" data-name="Vector">
          <svg className="absolute block inset-0 size-full" fill="none" preserveAspectRatio="none" viewBox="0 0 23.9801 32">
            <g id="Vector">
              <path d={svgPaths.p262ffd00} fill="url(#paint0_linear_1_639)" />
              <path d={svgPaths.p13680900} fill="url(#paint1_linear_1_639)" />
            </g>
            <defs>
              <linearGradient gradientUnits="userSpaceOnUse" id="paint0_linear_1_639" x1="-2.21457e-07" x2="20.8976" y1="13.3046" y2="-0.0477975">
                <stop stopColor="#FA2D20" />
                <stop offset="0.66" stopColor="#769FDA" />
              </linearGradient>
              <linearGradient gradientUnits="userSpaceOnUse" id="paint1_linear_1_639" x1="-2.21457e-07" x2="20.8976" y1="13.3046" y2="-0.0477975">
                <stop stopColor="#FA2D20" />
                <stop offset="0.66" stopColor="#769FDA" />
              </linearGradient>
            </defs>
          </svg>
        </div>
      </div>
    </div>
  );
}

function Frame() {
  return (
    <div className="absolute inset-[30.77%_7.14%_30.77%_7.69%]">
      <img alt="" className="absolute inset-0 max-w-none object-cover pointer-events-none size-full" src={imgFrame2147231343} />
    </div>
  );
}

function Frame1() {
  return (
    <div className="content-stretch flex flex-col gap-[12px] items-start relative shrink-0 w-[32px]">
      <div className="aspect-[52/52] bg-[#fefefb] relative rounded-[6px] shrink-0 w-full" data-name="Avatar">
        <div className="overflow-clip relative rounded-[inherit] size-full">
          <Frame />
        </div>
        <div aria-hidden className="absolute border border-[#dfdfde] border-solid inset-0 pointer-events-none rounded-[6px]" />
      </div>
      <div className="aspect-[52/52] bg-[#f7f6f1] relative rounded-[9999px] shrink-0 w-full" data-name="Avatar">
        <div className="overflow-clip relative rounded-[inherit] size-full">
          <p className="-translate-x-1/2 [word-break:break-word] absolute font-['DM_Sans:Regular',sans-serif] font-normal leading-[20px] left-1/2 text-[#4d4d4b] text-[14px] text-center top-[calc(50%-10px)] whitespace-nowrap" style={{ fontVariationSettings: '"opsz" 14' }}>
            SD
          </p>
        </div>
        <div aria-hidden className="absolute border border-[#dfdfde] border-solid inset-0 pointer-events-none rounded-[9999px]" />
      </div>
    </div>
  );
}

function Frame4() {
  return (
    <div className="[word-break:break-word] content-stretch flex flex-col gap-[12px] items-start leading-[0] relative shrink-0 text-[#282823] w-full">
      <div className="flex flex-col font-['DM_Sans:Bold',sans-serif] font-bold justify-center relative shrink-0 text-[12px] tracking-[1.32px] uppercase w-full" style={{ fontVariationSettings: '"opsz" 14' }}>
        <p className="leading-[16px]">mapped on july 15, 2026</p>
      </div>
      <div className="flex flex-col font-['DM_Sans:Light',sans-serif] font-light justify-center relative shrink-0 text-[24px] w-full" style={{ fontVariationSettings: '"opsz" 14' }}>
        <p className="leading-[28px]">{DAMAGE_COUNTY} County</p>
      </div>
    </div>
  );
}

function DownloadIcon() {
  return (
    <svg className="download-icon block shrink-0 size-[24px] text-[#282823]" viewBox="0 0 24 24" fill="none" role="img" aria-label="Download">
      <g className="download-tray" fill="currentColor">
        <path d="M2.02986 18.2425L2.27239 19.2127L4.21268 18.7276L3.97014 17.7575L2.02986 18.2425Z" />
        <path d="M7.12311 23H16.8769V21H7.12311V23Z" />
        <path d="M21.7276 19.2127L21.9701 18.2425L20.0299 17.7575L19.7873 18.7276L21.7276 19.2127Z" />
        <path d="M16.8769 23C17.6025 23 18.235 23.0017 18.7508 22.94C19.2934 22.8751 19.8165 22.7302 20.2847 22.3646L19.0539 20.7882C18.9796 20.8462 18.8564 20.9131 18.5134 20.9541C18.1436 20.9983 17.6512 21 16.8769 21V23Z" />
        <path d="M19.7873 18.7276C19.5995 19.4788 19.4785 19.9561 19.3459 20.3041C19.2229 20.6269 19.1281 20.7302 19.0539 20.7882L20.2847 22.3646C20.7529 21.999 21.0203 21.5267 21.2149 21.0161C21.3998 20.5306 21.5516 19.9166 21.7276 19.2127L19.7873 18.7276Z" />
        <path d="M2.27239 19.2127C2.44838 19.9166 2.60017 20.5306 2.78512 21.0161C2.97965 21.5267 3.24708 21.999 3.71532 22.3646L4.94614 20.7882C4.87185 20.7302 4.77708 20.6269 4.65409 20.3041C4.52152 19.9561 4.40047 19.4788 4.21268 18.7276L2.27239 19.2127Z" />
        <path d="M7.12311 21C6.34881 21 5.85637 20.9983 5.48663 20.9541C5.14361 20.9131 5.02043 20.8462 4.94614 20.7882L3.71532 22.3646C4.18355 22.7302 4.70661 22.8751 5.24917 22.94C5.76501 23.0017 6.3975 23 7.12311 23V21Z" />
      </g>
      <g className="download-arrow" fill="currentColor">
        <path d="M9.87868 12.4645L6.70711 9.29289L5.29289 10.7071L8.46447 13.8787L9.87868 12.4645Z" />
        <path d="M15.5355 13.8787L18.7071 10.7071L17.2929 9.29289L14.1213 12.4645L15.5355 13.8787Z" />
        <path d="M8.46447 13.8787C9.11114 14.5254 9.66578 15.083 10.1685 15.4666C10.6944 15.8678 11.2792 16.1716 12 16.1716V14.1716C11.8923 14.1716 11.7296 14.142 11.3817 13.8766C11.0107 13.5935 10.5653 13.1511 9.87868 12.4645L8.46447 13.8787Z" />
        <path d="M14.1213 12.4645C13.4347 13.1511 12.9893 13.5935 12.6183 13.8766C12.2704 14.142 12.1077 14.1716 12 14.1716V16.1716C12.7208 16.1716 13.3056 15.8678 13.8315 15.4666C14.3342 15.083 14.8889 14.5254 15.5355 13.8787L14.1213 12.4645Z" />
        <path d="M11 1V15H13V1H11Z" />
      </g>
    </svg>
  );
}

function Frame7() {
  return (
    <div className="download-trigger content-stretch flex gap-[8px] items-center relative shrink-0">
      <DownloadIcon />
      <div className="[word-break:break-word] flex flex-col font-['DM_Sans:Bold',sans-serif] font-bold justify-center leading-[0] relative shrink-0 text-[12px] text-black tracking-[1.32px] uppercase whitespace-nowrap" style={{ fontVariationSettings: '"opsz" 14' }}>
        <p className="leading-[16px]">Download</p>
      </div>
    </div>
  );
}

function ForwardIcon() {
  return (
    <svg className="forward-icon block shrink-0 size-[24px] text-[#282823]" viewBox="0 0 24 24" fill="none" role="img" aria-label="Forward">
      <g className="forward-arrow" fill="currentColor">
        <path d="M21 11H1V13H21V11Z" />
        <path d="M19.4349 9.09619L20.1226 8.37023V8.37023L19.4349 9.09619ZM19.4349 14.9038L18.7471 14.1779V14.1779L19.4349 14.9038ZM12.3123 3.72595L18.7471 9.82214L20.1226 8.37023L13.6877 2.27405L12.3123 3.72595ZM18.7471 14.1779L12.3123 20.274L13.6877 21.726L20.1226 15.6298L18.7471 14.1779ZM18.7471 9.82214C19.4872 10.5233 19.9661 10.98 20.2727 11.3622C20.5611 11.7217 20.5919 11.8899 20.5919 12H22.5919C22.5919 11.2498 22.2632 10.6473 21.8327 10.1106C21.4202 9.59653 20.8205 9.03143 20.1226 8.37023L18.7471 9.82214ZM20.1226 15.6298C20.8205 14.9686 21.4203 14.4035 21.8327 13.8894C22.2632 13.3527 22.5919 12.7502 22.5919 12H20.5919C20.5919 12.1101 20.5611 12.2783 20.2727 12.6378C19.9661 13.02 19.4872 13.4767 18.7471 14.1779L20.1226 15.6298Z" />
      </g>
    </svg>
  );
}

function Frame6() {
  return (
    <div className="content-stretch flex items-start justify-between relative shrink-0 w-full">
      <Frame7 />
      <ForwardIcon />
    </div>
  );
}

function Frame8() {
  return (
    <div className="content-stretch flex flex-col gap-[16px] items-start relative shrink-0 w-full">
      <div className="h-0 relative shrink-0 w-full">
        <div className="absolute inset-[-0.5px_-0.14%]">
          <svg className="block size-full" fill="none" preserveAspectRatio="none" viewBox="0 0 369 1">
            <path d="M0.5 0.5H368.5" id="Vector 10728" stroke="var(--stroke-0, #DFDFDE)" strokeDasharray="10 9" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
      </div>
      <Frame6 />
    </div>
  );
}

function Frame5({ onOpen }: { onOpen: () => void }) {
  return (
    <div
      onClick={onOpen}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(); } }}
      role="button"
      tabIndex={0}
      className="hover-card bg-[#f7f6f1] relative rounded-[10px] shrink-0 w-full cursor-pointer transition-[box-shadow] duration-[135ms] ease-[cubic-bezier(0,0,0.2,1)] hover:[box-shadow:0_0_0_4px_#fefefb,0_0_0_6px_#000]">
      <div className="flex flex-col items-end size-full">
        <div className="content-stretch flex flex-col gap-[24px] items-end p-[24px] relative size-full">
          <Frame4 />
          <Frame8 />
        </div>
      </div>
    </div>
  );
}

function Frame10() {
  return (
    <div className="[word-break:break-word] content-stretch flex flex-[1_0_0] flex-col gap-[12px] items-start leading-[0] min-w-px relative text-[#282823]">
      <div className="flex flex-col font-['DM_Sans:Bold',sans-serif] font-bold justify-center relative shrink-0 text-[12px] tracking-[1.32px] uppercase w-full" style={{ fontVariationSettings: '"opsz" 14' }}>
        <p className="leading-[16px]">mapped on july 15, 2026</p>
      </div>
      <div className="flex flex-col font-['DM_Sans:Light',sans-serif] font-light justify-center relative shrink-0 text-[24px] w-full" style={{ fontVariationSettings: '"opsz" 14' }}>
        <p className="leading-[28px]">Hillsborough County</p>
      </div>
    </div>
  );
}

function Frame13() {
  return (
    <div className="content-stretch flex gap-[36px] items-start justify-end relative shrink-0 w-full">
      <Frame10 />
    </div>
  );
}

function Frame15() {
  return (
    <div className="download-trigger content-stretch flex gap-[8px] items-center relative shrink-0">
      <DownloadIcon />
      <div className="[word-break:break-word] flex flex-col font-['DM_Sans:Bold',sans-serif] font-bold justify-center leading-[0] relative shrink-0 text-[12px] text-black tracking-[1.32px] uppercase whitespace-nowrap" style={{ fontVariationSettings: '"opsz" 14' }}>
        <p className="leading-[16px]">Download</p>
      </div>
    </div>
  );
}

function Frame14() {
  return (
    <div className="content-stretch flex items-start justify-between relative shrink-0 w-full">
      <Frame15 />
      <ForwardIcon />
    </div>
  );
}

function Frame11() {
  return (
    <div className="content-stretch flex flex-col gap-[16px] items-start relative shrink-0 w-full">
      <div className="h-0 relative shrink-0 w-full">
        <div className="absolute inset-[-0.5px_-0.14%]">
          <svg className="block size-full" fill="none" preserveAspectRatio="none" viewBox="0 0 369 1">
            <path d="M0.5 0.5H368.5" id="Vector 10728" stroke="var(--stroke-0, #DFDFDE)" strokeDasharray="10 9" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
      </div>
      <Frame14 />
    </div>
  );
}

function Frame9() {
  return (
    <div className="hover-card bg-[#f7f6f1] relative rounded-[10px] shrink-0 w-full transition-[box-shadow] duration-[135ms] ease-[cubic-bezier(0,0,0.2,1)] hover:[box-shadow:0_0_0_4px_#fefefb,0_0_0_6px_#000]">
      <div className="flex flex-col items-end size-full">
        <div className="content-stretch flex flex-col gap-[24px] items-end p-[24px] relative size-full">
          <Frame13 />
          <Frame11 />
        </div>
      </div>
    </div>
  );
}

function Time1() {
  return (
    <div className="absolute inset-[8.33%]" data-name="time">
      <div className="absolute inset-[-7.5%]">
        <svg className="block size-full" fill="none" preserveAspectRatio="none" viewBox="0 0 15.3333 15.3333">
          <g id="time">
            <path d={svgPaths.p10671780} id="Vector" stroke="var(--stroke-0, #D98D2F)" strokeLinejoin="round" strokeWidth="2" />
          </g>
        </svg>
      </div>
    </div>
  );
}

function Time() {
  return (
    <div className="overflow-clip relative shrink-0 size-[16px]" data-name="time">
      <Time1 />
    </div>
  );
}

function Frame18() {
  return (
    <div className="content-stretch flex gap-[8px] items-start relative shrink-0 w-full">
      <Time />
      <div className="[word-break:break-word] flex flex-col font-['DM_Sans:Bold',sans-serif] font-bold justify-center leading-[0] relative shrink-0 text-[#d98d2f] text-[12px] tracking-[1.32px] uppercase whitespace-nowrap" style={{ fontVariationSettings: '"opsz" 14' }}>
        <p className="leading-[16px]">Request pending</p>
      </div>
    </div>
  );
}

function Frame17({ title }: { title: string }) {
  return (
    <div className="content-stretch flex flex-col gap-[12px] items-start relative shrink-0 w-full">
      <Frame18 />
      <div className="[word-break:break-word] flex flex-col font-['DM_Sans:Light',sans-serif] font-light justify-center leading-[0] relative shrink-0 text-[#282823] text-[24px] w-full" style={{ fontVariationSettings: '"opsz" 14' }}>
        <p className="leading-[28px]">{title}</p>
      </div>
    </div>
  );
}

function Frame16({ title }: { title: string }) {
  return (
    <div className="hover-card bg-[#f7f6f1] relative rounded-[10px] shrink-0 w-full transition-[box-shadow] duration-[135ms] ease-[cubic-bezier(0,0,0.2,1)] hover:[box-shadow:0_0_0_4px_#fefefb,0_0_0_6px_#000]">
      <div className="flex flex-col items-end size-full">
        <div className="content-stretch flex flex-col items-end p-[24px] relative size-full">
          <Frame17 title={title} />
        </div>
      </div>
    </div>
  );
}

function Frame12({ onOpenDetail, pending }: { onOpenDetail: () => void; pending: string[] }) {
  return (
    <div className="content-stretch flex flex-col gap-[20px] items-start w-[408px]">
      <Frame5 onOpen={onOpenDetail} />
      <Frame9 />
      {/* Newest requests first, then the original pending mapping. */}
      {pending.map((county) => (
        <Frame16 key={county} title={`Mapping of ${county} County, Florida`} />
      ))}
      <Frame16 title="Mapping of 33602, Fort Lauderdale, Florida" />
    </div>
  );
}

function Button1() {
  return (
    <div className="bg-[#f7f6f1] h-[48px] relative rounded-[37px] shrink-0 w-full" data-name="Button">
      <div className="flex flex-row items-center justify-center size-full">
        <div className="content-stretch flex items-center justify-center px-[20px] py-[8px] relative size-full">
          <p className="[word-break:break-word] font-['DM_Sans:Bold',sans-serif] font-bold leading-[16px] relative shrink-0 text-[#282823] text-[12px] tracking-[1.32px] uppercase whitespace-nowrap" style={{ fontVariationSettings: '"opsz" 14' }}>
            Request new area
          </p>
        </div>
      </div>
    </div>
  );
}

function Button() {
  return (
    <div className="backdrop-blur-[10px] bg-gradient-to-b content-stretch flex flex-col from-[rgba(254,254,251,0)] items-start pl-[32px] pr-[24px] py-[24px] to-[#fefefb] w-[464px]" data-name="Button">
      <Button1 />
    </div>
  );
}

type DamageViewProps = {
  segs: ShownSegment[];
  stepId: string;
  hoveredId: string | null;
  selectedId: string | null;
  /** Bumped on every pick from the map, so picking the same road again still brings it into view. */
  selectSeq: number;
  onHover: (id: string | null) => void;
  onSelect: (id: string) => void;
};

function Sidepanel({
  view,
  onOpenDetail,
  onBack,
  pending,
  damage,
  segment,
  hidden,
}: {
  view: "list" | "detail";
  onOpenDetail: () => void;
  onBack: () => void;
  pending: string[];
  damage: DamageViewProps;
  /** One road's detail page, shown in place of the county list; null shows the list. */
  segment: SegmentDetailProps | null;
  hidden: boolean;
}) {
  const isDetail = view === "detail";
  const onSegment = isDetail && !!segment;
  const anim = "transition duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)]";
  return (
    <div inert={hidden} className="absolute bg-[#fefefb] h-full left-0 overflow-clip rounded-br-[10px] rounded-tr-[10px] top-0 w-[544px]" data-name="Sidepanel">
      <div className="-translate-x-1/2 absolute bg-[#dfdfde] h-px left-[calc(50%+44px)] top-[96px] w-[408px]" />
      <Chat />
      <div className="absolute bg-[#fefefb] content-stretch flex flex-col items-center justify-between left-[16px] py-[20px] rounded-[10px] top-[20px] bottom-[20px] w-[64px]" data-name="Sidebar">
        <div aria-hidden className="absolute border border-[#dfdfde] border-solid inset-0 pointer-events-none rounded-[10px]" />
        <Frame2 />
        <Frame1 />
      </div>

      {/* Main content — list & detail crossfade/slide in the same spot; search, rail and divider stay put */}
      <div
        aria-hidden={isDetail}
        inert={isDetail}
        className={`absolute bottom-0 left-[104px] top-[113px] w-[424px] overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden px-[8px] pt-[8px] pb-[112px] ${anim} ${isDetail ? "opacity-0 -translate-x-[24px] pointer-events-none" : "opacity-100 translate-x-0"}`}
      >
        <Frame12 onOpenDetail={onOpenDetail} pending={pending} />
      </div>
      <div
        aria-hidden={!isDetail || onSegment}
        inert={!isDetail || onSegment}
        className={`absolute bottom-0 left-[104px] top-[113px] w-[424px] overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden px-[8px] pt-[8px] pb-[112px] ${anim} ${
          onSegment ? "opacity-0 -translate-x-[24px] pointer-events-none" : isDetail ? "opacity-100 translate-x-0" : "opacity-0 translate-x-[24px] pointer-events-none"
        }`}
      >
        <DamagePanel county={DAMAGE_COUNTY} onBack={onBack} {...damage} />
      </div>
      {/* One road's detail page slides in over the county list */}
      <div
        aria-hidden={!onSegment}
        inert={!onSegment}
        className={`absolute bottom-0 left-[104px] top-[113px] w-[424px] overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden px-[8px] pt-[8px] pb-[112px] ${anim} ${onSegment ? "opacity-100 translate-x-0" : "opacity-0 translate-x-[24px] pointer-events-none"}`}
        data-name="Segment detail pane"
      >
        {segment && <SegmentDetail key={segment.seg.properties.id} {...segment} />}
      </div>

      {/* Bottom button — crossfades between the two states */}
      <div inert={isDetail} className={`absolute bottom-0 left-[80px] ${anim} ${isDetail ? "opacity-0 pointer-events-none" : "opacity-100"}`}>
        <Button />
      </div>
      <div inert={!isDetail} className={`absolute bottom-0 left-[80px] ${anim} ${isDetail ? "opacity-100" : "opacity-0 pointer-events-none"}`}>
        <DownloadAssessmentsButton county={DAMAGE_COUNTY} segs={damage.segs} />
      </div>
    </div>
  );
}

// Floating card shown over the map's bottom-left when a locked (not-yet-mapped) county is picked.
function RequestMappingCard({ county, onClose, onRequest }: { county: string; onClose: () => void; onRequest: () => void }) {
  return (
    <div className="request-card bg-[#fefefb] border border-[#bebebd] border-solid flex flex-col gap-[20px] p-[24px] rounded-[10px] w-[520px] shadow-[0_10px_30px_rgba(40,36,35,0.08)]">
      <div className="flex gap-[16px] items-start justify-between">
        <div className="flex flex-col gap-[8px] text-[#282823]">
          <p className="font-['DM_Sans:Bold',sans-serif] font-bold leading-[16px] text-[12px] tracking-[1.32px] uppercase" style={{ fontVariationSettings: '"opsz" 14' }}>
            {county} County, Florida
          </p>
          <p className="font-['DM_Sans:Light',sans-serif] font-light leading-[24px] text-[20px]" style={{ fontVariationSettings: '"opsz" 14' }}>
            This area is not mapped out yet, want to request mapping?
          </p>
        </div>
        <button
          type="button"
          aria-label="Dismiss"
          onClick={onClose}
          className="bg-[#f7f6f1] cursor-pointer flex items-center justify-center rounded-full shrink-0 size-[36px]"
        >
          <svg className="size-[16px] text-[#282823]" viewBox="0 0 16 16" fill="none" aria-hidden>
            <path d="M3 3L13 13M13 3L3 13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </button>
      </div>
      <button
        type="button"
        onClick={onRequest}
        className="bg-[#6266e6] cursor-pointer flex h-[44px] items-center justify-center px-[24px] rounded-[37px] self-start transition-[background-color] duration-[135ms] ease-[cubic-bezier(0,0,0.2,1)] hover:bg-[#5054d6]"
      >
        <p className="font-['DM_Sans:Bold',sans-serif] font-bold leading-[16px] text-[#fefefb] text-[12px] tracking-[1.32px] uppercase whitespace-nowrap" style={{ fontVariationSettings: '"opsz" 14' }}>
          Request mapping
        </p>
      </button>
    </div>
  );
}

export default function Frame3() {
  const mapRef = useRef<MapboxMap | null>(null);
  const [styleKey, setStyleKey] = useState<MapStyleKey>("map");
  const [view, setView] = useState<"list" | "detail">("list");
  const [picked, setPicked] = useState<PickedCounty | null>(null);
  const [pending, setPending] = useState<string[]>([]);
  // Damage view state: sample data, filters, timeline step, hover/selection, panel collapse.
  const [damageFc, setDamageFc] = useState<SegmentCollection | null>(null);
  const [filters, setFilters] = useState<Filters>(allFilters);
  const [stepId, setStepId] = useState(DEFAULT_STEP_ID);
  const [hoveredSeg, setHoveredSeg] = useState<string | null>(null);
  const [selectedSeg, setSelectedSeg] = useState<string | null>(null);
  const [selectSeq, setSelectSeq] = useState(0);
  const [collapsed, setCollapsed] = useState(false);
  // Road segment detail page: the open road, the damage hovered in its list, and what to restore
  // on Back (camera, and the basemap if we switched it to satellite on the way in).
  const [segmentId, setSegmentId] = useState<string | null>(null);
  const [hoveredItem, setHoveredItem] = useState<string | null>(null);
  const segmentReturn = useRef<{ camera: mapboxgl.CameraOptions; style: MapStyleKey | null } | null>(null);
  const isDetail = view === "detail";

  useEffect(() => {
    fetch(DAMAGE_URL)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((fc: SegmentCollection) => setDamageFc(fc))
      .catch((e) => console.error("[damage] could not load sample data:", e));
  }, []);

  // One list of shown segments feeds the panel, the map and the downloads, so they always agree.
  const segs = useMemo(() => (damageFc ? segmentsAt(damageFc, filters, stepId) : []), [damageFc, filters, stepId]);
  // Damage type badges: roads per type at this step under the Roads type filter, whatever is hidden.
  const damageCounts = useMemo(() => {
    const everyType = { ...filters, damageTypes: new Set(DAMAGE_TYPES.map((d) => d.id)) };
    return damageTypeCounts(damageFc ? segmentsAt(damageFc, everyType, stepId) : []);
  }, [damageFc, filters, stepId]);

  // Timeline: this version's points (unchanged hours grouped into clusters, judged on all roads),
  // and per-assessment severity counts under the current filters for the mini bars.
  const timelineSteps = TIMELINES[TIMELINE_VERSION];
  const timelineItemsList = useMemo(() => (damageFc ? timelineItems(damageFc, timelineSteps) : []), [damageFc, timelineSteps]);
  const stepCounts = useMemo(() => {
    const out: Record<string, Record<Severity, number>> = {};
    if (!damageFc) return out;
    for (const st of timelineSteps) {
      const sum = summarize(segmentsAt(damageFc, filters, st.id));
      out[st.id] = Object.fromEntries(SEVERITIES.map((k) => [k, sum.bySeverity[k].length])) as Record<Severity, number>;
    }
    return out;
  }, [damageFc, filters, timelineSteps]);

  // The open road as it looks at the selected assessment (whatever the filters hide), its sample
  // details, the damages left under the Damage type filter, and where they sit on the map.
  const segment = useMemo(() => {
    if (!damageFc || !segmentId) return null;
    const f = damageFc.features.find((x) => x.properties.id === segmentId);
    if (!f) return null;
    const seg = segmentsAt({ type: "FeatureCollection", features: [f] }, allFilters(), stepId)[0];
    const details = segmentDetails(seg);
    const items = details.items.filter((i) => filters.damageTypes.has(i.type));
    return { seg, details, items, shapes: detectionShapes(seg, items) };
  }, [damageFc, segmentId, stepId, filters]);
  const segmentFocus = useMemo(
    () => (segment ? { id: segment.seg.properties.id, shapes: segment.shapes, photo: roadPhotoCorners(segment.seg) } : null),
    [segment],
  );
  // Damage type badges on the detail page count this road's damages.
  const segmentDamageCounts = useMemo(() => {
    const byType = Object.fromEntries(DAMAGE_TYPES.map((d) => [d.id, 0])) as Record<string, number>;
    for (const i of segment?.details.items ?? []) byType[i.type]++;
    return { all: segment?.details.items.length ?? 0, byType };
  }, [segment]);

  // "Request mapping" → confirm with a toast, add a pending card to the list, and clear the pick.
  const requestMapping = (county: string) => {
    showRequestSentToast(county);
    setPending((prev) => (prev.includes(county) ? prev : [county, ...prev]));
    setPicked(null);
  };
  const prevView = useRef(view);

  // Frame the damage area while the county is open; re-fit the whole state on close.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || prevView.current === view) return;
    prevView.current = view;
    if (view === "detail") {
      setPicked(null);
      map.fitBounds(DAMAGE_BOUNDS, { padding: damagePadding(false), duration: 2200 });
    } else {
      setCollapsed(false);
      setHoveredSeg(null);
      setSelectedSeg(null);
      closeSegment(false);
      map.fitBounds(FLORIDA_BOUNDS, { ...HOME_FIT, duration: 2200 });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  // Frame one road close up, clear of the panel (when open), filters and timeline.
  const fitSegment = (id: string, panelCollapsed: boolean, duration: number) => {
    const f = damageFc?.features.find((x) => x.properties.id === id);
    if (f) mapRef.current?.fitBounds(segmentBounds(f as ShownSegment), { padding: damagePadding(panelCollapsed), maxZoom: 18.5, duration });
  };

  // Collapsing the panel re-frames the damage area (or the open road) into the freed space.
  const toggleCollapsed = () => {
    const next = !collapsed;
    setCollapsed(next);
    if (segmentId) fitSegment(segmentId, next, 420);
    else mapRef.current?.fitBounds(DAMAGE_BOUNDS, { padding: damagePadding(next), duration: 420 });
  };

  // Open a road's detail page (from the list or the map): fly in close on satellite imagery.
  const openSegment = (id: string) => {
    const map = mapRef.current;
    if (!segmentReturn.current && map) {
      segmentReturn.current = {
        camera: { center: map.getCenter(), zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() },
        style: styleKey === "satellite" ? null : styleKey,
      };
    }
    if (styleKey !== "satellite") setStyleKey("satellite");
    setSegmentId(id);
    setSelectedSeg(id);
    setHoveredItem(null);
    if (collapsed) setCollapsed(false);
    fitSegment(id, false, 1400);
  };
  // Back: return to the list, the camera and the basemap from before (unless the user changed it).
  const closeSegment = (restoreCamera = true) => {
    const ret = segmentReturn.current;
    segmentReturn.current = null;
    setSegmentId(null);
    setHoveredItem(null);
    if (!ret) return;
    if (ret.style) setStyleKey((k) => (k === "satellite" ? ret.style! : k));
    if (restoreCamera) mapRef.current?.easeTo({ ...ret.camera, padding: { top: 0, right: 0, bottom: 0, left: 0 }, duration: 1000 });
  };

  // Picking a road in the list or on the map opens its detail page.
  const selectFromList = (id: string) => openSegment(id);
  const selectFromMap = (id: string) => {
    setSelectSeq((n) => n + 1);
    openSegment(id);
  };

  const left = collapsed ? 48 : PANEL_WIDTH + 20;
  const slide = "transition-[left,transform] duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)]";

  return (
    <div className="bg-white relative size-full">
      <Map
        mapRef={mapRef}
        styleKey={styleKey}
        pickedId={picked?.id ?? null}
        onPick={setPicked}
        damage={isDetail && damageFc ? segs : null}
        hoveredSeg={hoveredSeg}
        onHoverSeg={setHoveredSeg}
        onSelectSeg={selectFromMap}
        focus={isDetail ? segmentFocus : null}
        hoveredItem={hoveredItem}
      />
      {isDetail && damageFc && (
        <>
          <div className={`absolute top-[20px] z-10 ${slide}`} style={{ left }}>
            <MapFilters filters={filters} onChange={setFilters} damageCounts={segment ? segmentDamageCounts : damageCounts} roadTypes={!segment} />
          </div>
          <div className={`absolute bottom-[20px] z-10 ${slide}`} style={{ left }}>
            <Timeline version={TIMELINE_VERSION} items={timelineItemsList} counts={stepCounts} stepId={stepId} onStep={setStepId} />
          </div>
        </>
      )}
      <div className="absolute backdrop-blur-[20px] bg-[rgba(40,36,35,0.4)] content-stretch flex gap-[4px] items-center left-[1262px] p-[4px] rounded-[999px] top-[20px]" data-name="Navigation_Map_Vew">
        <div aria-hidden className="absolute border-[0.5px] border-[rgba(255,255,255,0.5)] border-solid inset-0 pointer-events-none rounded-[999px]" />
        <button
          type="button"
          onClick={() => setStyleKey("map")}
          className={`content-stretch cursor-pointer flex h-[36px] items-center justify-center px-[16px] py-[8px] relative rounded-[999px] shrink-0 ${styleKey === "map" ? "bg-white" : ""}`}
          data-name="Button old"
        >
          <p className={`[word-break:break-word] font-['DM_Sans:Bold',sans-serif] font-bold leading-[1.1] relative shrink-0 text-[12px] tracking-[0.6px] uppercase whitespace-nowrap ${styleKey === "map" ? "text-[#272727]" : "text-white"}`} style={{ fontVariationSettings: '"opsz" 14' }}>
            map
          </p>
        </button>
        <button
          type="button"
          onClick={() => setStyleKey("satellite")}
          className={`content-stretch cursor-pointer flex h-[36px] items-center justify-center px-[16px] py-[8px] relative rounded-[999px] shrink-0 ${styleKey === "satellite" ? "bg-white" : ""}`}
          data-name="Button old"
        >
          <p className={`[word-break:break-word] font-['DM_Sans:Bold',sans-serif] font-bold leading-[1.1] relative shrink-0 text-[12px] text-left tracking-[0.6px] uppercase whitespace-nowrap ${styleKey === "satellite" ? "text-[#272727]" : "text-white"}`} style={{ fontVariationSettings: '"opsz" 14' }}>
            Sattelite
          </p>
        </button>
      </div>
      <div className="absolute content-stretch flex flex-col gap-[4px] items-end left-[1452px] top-[20px]" data-name="Navigation_Map_Vew">
        <div className="backdrop-blur-[25px] bg-[rgba(40,36,35,0.4)] relative rounded-[999px] shrink-0" data-name="Glass icon Control">
          <div className="content-stretch flex flex-col items-start overflow-clip relative rounded-[inherit] size-full">
            <button type="button" aria-label="Zoom in" onClick={() => mapRef.current?.zoomIn()} className="content-stretch cursor-pointer flex items-center justify-center p-[12px] relative shrink-0" data-name="Button old">
              <div className="overflow-clip relative shrink-0 size-[16px]" data-name="Plus">
                <Group />
              </div>
            </button>
            <button type="button" aria-label="Zoom out" onClick={() => mapRef.current?.zoomOut()} className="content-stretch cursor-pointer flex items-center justify-center p-[12px] relative shrink-0" data-name="Button old">
              <div className="overflow-clip relative shrink-0 size-[16px]" data-name="Minus">
                <div className="absolute inset-[41.67%_12.5%_45.83%_8.33%]" data-name="Vector (Stroke)">
                  <svg className="absolute block inset-0 size-full" fill="none" preserveAspectRatio="none" viewBox="0 0 12.6667 2">
                    <path d={svgPaths.p10a7d6f2} fill="var(--fill-0, white)" id="Vector (Stroke)" />
                  </svg>
                </div>
              </div>
            </button>
          </div>
          <div aria-hidden className="absolute border-[0.5px] border-[rgba(255,255,255,0.4)] border-solid inset-0 pointer-events-none rounded-[999px]" />
        </div>
        <div className="backdrop-blur-[25px] bg-[rgba(40,36,35,0.4)] relative rounded-[999px] shrink-0 size-[40px]" data-name="Glass icon Control">
          <div className="content-stretch flex items-center justify-center overflow-clip p-[12px] relative rounded-[inherit] size-full">
            <div className="overflow-clip relative shrink-0 size-[16px]" data-name="street view">
              <div className="-translate-x-1/2 absolute aspect-[16.00006866455078/16.000228881835938] bottom-[12.5%] left-1/2 top-[12.5%]" data-name="Vector">
                <svg className="absolute block inset-0 size-full" fill="none" preserveAspectRatio="none" viewBox="0 0 11.9999 12">
                  <path d={svgPaths.p125ee7b0} fill="var(--fill-0, white)" id="Vector" />
                </svg>
              </div>
            </div>
          </div>
          <div aria-hidden className="absolute border-[0.5px] border-[rgba(255,255,255,0.4)] border-solid inset-0 pointer-events-none rounded-[999px]" />
        </div>
      </div>
      {picked?.locked && (
        // Bottom-left of the map, clear of the 544px sidepanel.
        <div className="absolute bottom-[20px] left-[568px] z-10">
          <RequestMappingCard
            county={picked.name}
            onClose={() => setPicked(null)}
            onRequest={() => requestMapping(picked.name)}
          />
        </div>
      )}
      <div className={`absolute inset-y-0 left-0 z-20 w-[544px] ${slide} ${collapsed ? "-translate-x-[544px]" : "translate-x-0"}`}>
        <Sidepanel
          view={view}
          onOpenDetail={() => setView("detail")}
          onBack={() => setView("list")}
          pending={pending}
          hidden={collapsed}
          damage={{ segs, stepId, hoveredId: hoveredSeg, selectedId: selectedSeg, selectSeq, onHover: setHoveredSeg, onSelect: selectFromList }}
          segment={
            segment
              ? { seg: segment.seg, details: segment.details, items: segment.items, hoveredItem, onHoverItem: setHoveredItem, onBack: () => closeSegment() }
              : null
          }
        />
        {isDetail && (
          <div className="absolute inset-y-0 left-full w-[27px]">
            <CollapseTab collapsed={collapsed} onToggle={toggleCollapsed} icon={chevronIcon} />
          </div>
        )}
      </div>
    </div>
  );
}