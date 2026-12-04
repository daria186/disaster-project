import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import markerBefore from "../assets/damage/marker-before.svg";
import markerDisaster from "../assets/damage/marker-disaster.svg";
import markerAfter from "../assets/damage/marker-after.svg";
import chevronSvg from "../assets/damage/forecast-diamond.svg";
import btnFirst from "../assets/damage/btn-first.svg";
import btnLatest from "../assets/damage/btn-latest.svg";
import {
  barWidths,
  clusterLabel,
  sameDay,
  stepDateLabel,
  stepTimeLabel,
  type Severity,
  type TimelineItem,
  type TimelineStep,
  type TimelineVersion,
} from "./model";

// "ROAD DAMAGE TIMELINE", following the Figma Nomenclature frames (node 4737:10943): one long track
// that scrolls sideways inside the 928×144 glass panel. Before / Disaster / Post-Event points, then
// hourly points (complete version) or forecast points on the hatched track (forecast version).
// The white selector follows the selected point and takes its width (dashed on forecasts); the
// selected point, its date/time and its group label turn white; hover brightens a point; runs of
// unchanged hours collapse into a cluster that opens on hover. First / Latest jump to the ends.

const OPSZ: CSSProperties = { fontVariationSettings: '"opsz" 14' };
const WHITE = "#fefefb";
const GREY = "#939391";
const HATCH: CSSProperties = { backgroundImage: "repeating-linear-gradient(135deg, transparent 0 4px, #4d4d4b 4px 5.5px)" };
// Mini-bar colors: muted when idle, full when the point is hovered or selected.
const MUTED: Record<Severity, string> = { critical: "#ad2424", high: "#997e18", moderate: "#288728" };
const BRIGHT: Record<Severity, string> = { critical: "#ff0303", high: "#ffc803", moderate: "#51e512" };
const SEVS: Severity[] = ["critical", "high", "moderate"];

// Design positions (px from the panel's left edge).
const X_BEFORE = 19.5;
const X_DISASTER = 254.5;
const X_AFTER = 494;
const X_FIRST_HOURLY = 586.5;
const HOUR_GAP = 85.9;
const CHEVRON = 9.899;
const CLUSTER_CHEVRON_GAP = 14.9;
const CLUSTER_SLOT = 119;
// Open cluster (Figma 4859:16055): its hours sit 98.9 apart on a light band 13.5px before the
// first point and ~22.6px past the last.
const OPEN_GAP = 98.9;
const BAND_PAD_L = 13.5;
const BAND_PAD_R = 22.6;
const VIEW_W = 928;
const TOP = 44; // the scrolling strip starts under the header

const label8 = "absolute pointer-events-none font-semibold leading-[9px] text-[8px] tracking-[0.88px] uppercase whitespace-nowrap transition-colors duration-[150ms]";
const label12 = "absolute pointer-events-none font-normal leading-[16px] text-[12px] whitespace-nowrap transition-colors duration-[150ms]";
const tone = (on: boolean) => (on ? "text-[#fefefb]" : "text-[#939391]");

/** An SVG drawn in the current text color, so markers can turn white. */
function Icon({ src, w, h, className = "" }: { src: string; w: number; h: number; className?: string }) {
  const mask = `url("${src}") center / 100% 100% no-repeat`;
  return <span aria-hidden className={`block shrink-0 bg-current ${className}`} style={{ width: w, height: h, mask, WebkitMask: mask }} />;
}

/** The ">" point marker (Figma "Rectangle 240657470": a rounded corner turned −135°). */
function Chevron() {
  return (
    <span className="flex items-center justify-center shrink-0" style={{ width: CHEVRON, height: CHEVRON }}>
      <span className="-rotate-135 block">
        <Icon src={chevronSvg} w={7} h={7} />
      </span>
    </span>
  );
}

function Bars({ widths, bright }: { widths: number[]; bright: boolean }) {
  const shown = SEVS.map((k, i) => ({ k, w: widths[i] })).filter((b) => b.w > 0);
  if (!shown.length) return null;
  return (
    <span className="flex gap-[2px] items-center shrink-0">
      {shown.map((b) => (
        <span
          key={b.k}
          className="block h-[10px] rounded-[1px] shrink-0 transition-colors duration-[150ms] bg-[var(--c)] group-hover:bg-[var(--h)]"
          style={{ width: b.w, ["--c" as string]: bright ? BRIGHT[b.k] : MUTED[b.k], ["--h" as string]: BRIGHT[b.k] }}
        />
      ))}
    </span>
  );
}
const barsWidth = (widths: number[]) => {
  const n = widths.filter((w) => w > 0);
  return n.length ? n.reduce((a, b) => a + b, 0) + 2 * (n.length - 1) : 0;
};

type Placed = { step: TimelineStep; left: number; width: number; markerW: number; widths: number[]; clusterId?: string };
type PlacedCluster = { id: string; steps: TimelineStep[]; left: number; width: number; expanded: boolean; bandWidth: number };

export type TimelineProps = {
  version: TimelineVersion;
  items: TimelineItem[];
  /** Damaged roads per severity at each step (under the current filters). */
  counts: Record<string, Record<Severity, number>>;
  stepId: string;
  onStep: (id: string) => void;
};

export function Timeline({ version, items, counts, stepId, onStep }: TimelineProps) {
  const steps = useMemo(() => items.flatMap((i) => (i.kind === "point" ? [i.step] : i.steps)), [items]);
  const sel = steps.find((s) => s.id === stepId) ?? steps[0];
  const selIdx = steps.indexOf(sel);
  const [hoverCluster, setHoverCluster] = useState<string | null>(null);

  // Mini bars scale against the busiest assessment of this version.
  const maxTotal = useMemo(
    () => Math.max(1, ...steps.map((s) => SEVS.reduce((n, k) => n + (counts[s.id]?.[k] ?? 0), 0))),
    [steps, counts],
  );

  // Lay out every point (and cluster) left to right; an open cluster pushes the rest right.
  const { points, clusters, end } = useMemo(() => {
    const points: Placed[] = [];
    const clusters: PlacedCluster[] = [];
    const place = (step: TimelineStep, left: number, clusterId?: string) => {
      const markerW = step.kind === "before" ? 15 : step.kind === "disaster" ? 23.113 : step.kind === "after" ? 17.213 : CHEVRON;
      const widths = step.kind === "before" || step.kind === "disaster" ? [0, 0, 0] : barWidths(counts[step.id] ?? { critical: 0, high: 0, moderate: 0 }, maxTotal);
      const bw = barsWidth(widths);
      points.push({ step, left, width: markerW + (bw ? 2 + bw : 0), markerW, widths, clusterId });
    };
    let x = X_FIRST_HOURLY;
    for (const it of items) {
      if (it.kind === "point") {
        const k = it.step.kind;
        if (k === "before") place(it.step, X_BEFORE);
        else if (k === "disaster") place(it.step, X_DISASTER);
        else if (k === "after") place(it.step, X_AFTER);
        else {
          place(it.step, x);
          x += HOUR_GAP;
        }
      } else {
        // Opens on hover, and stays open while one of its hours is selected (clicking the closed
        // cluster selects the first).
        const expanded = hoverCluster === it.id || it.steps.includes(sel);
        const width = expanded ? it.steps.length * OPEN_GAP : Math.max(CLUSTER_SLOT, CLUSTER_CHEVRON_GAP * (it.steps.length - 1) + CHEVRON + 35);
        it.steps.forEach((s, i) => place(s, x + (expanded ? i * OPEN_GAP : i * CLUSTER_CHEVRON_GAP), it.id));
        const lastPt = points[points.length - 1];
        const bandWidth = lastPt.left + lastPt.width - x + BAND_PAD_L + BAND_PAD_R;
        clusters.push({ id: it.id, steps: it.steps, left: x, width, expanded, bandWidth });
        x += width;
      }
    }
    const last = points[points.length - 1];
    return { points, clusters, end: Math.max(VIEW_W, last.left + last.width + 60) };
  }, [items, counts, maxTotal, sel, hoverCluster]);

  // A cluster stays open while the pointer is on it or on any of its hours (they render outside
  // its hover area, so leaving into one of them doesn't count as leaving).
  const enterCluster = (id: string) => setHoverCluster(id);
  const leaveCluster = (id: string, to: EventTarget | null) => {
    if (to instanceof Element && to.closest(`[data-cluster="${id}"]`)) return;
    setHoverCluster((h) => (h === id ? null : h));
  };


  const selPoint = points.find((p) => p.step.id === sel.id)!;
  const isForecast = sel.kind === "forecast";
  const firstForecast = points.find((p) => p.step.kind === "forecast");

  // Sideways scrolling: wheel scrolls the strip; fades show there is more on either side.
  const scroller = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  const syncEdges = () => {
    const el = scroller.current;
    if (el) setEdges({ left: el.scrollLeft > 2, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 2 });
  };
  useLayoutEffect(syncEdges, [end]);

  // Click-and-drag (mouse/pen) with a little momentum on release; touch swipes use native
  // scrolling. A press only becomes a drag after 5px, so plain clicks still select points, and the
  // click that ends a real drag is swallowed so it never selects the point under the pointer.
  const drag = useRef<{ id: number; x: number; left: number; moved: boolean; lastX: number; lastT: number; v: number } | null>(null);
  const swallowClick = useRef(false);
  const glide = useRef(0);
  const [dragging, setDragging] = useState(false);
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "touch" || e.button !== 0) return;
    cancelAnimationFrame(glide.current);
    const el = e.currentTarget;
    drag.current = { id: e.pointerId, x: e.clientX, left: el.scrollLeft, moved: false, lastX: e.clientX, lastT: e.timeStamp, v: 0 };
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const el = e.currentTarget;
    const dx = e.clientX - d.x;
    if (!d.moved) {
      if (Math.abs(dx) < 5) return;
      d.moved = true;
      el.setPointerCapture(e.pointerId);
      setDragging(true);
    }
    el.scrollLeft = d.left - dx;
    const dt = Math.max(1, e.timeStamp - d.lastT);
    d.v = 0.8 * ((d.lastX - e.clientX) / dt) + 0.2 * d.v; // px per ms, smoothed
    d.lastX = e.clientX;
    d.lastT = e.timeStamp;
  };
  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    if (!d.moved) return;
    swallowClick.current = true;
    setDragging(false);
    const el = e.currentTarget;
    let v = e.timeStamp - d.lastT > 80 ? 0 : d.v; // a pause before release means no fling
    let t = performance.now();
    const step = (now: number) => {
      const dt = now - t;
      t = now;
      el.scrollLeft += v * dt;
      v *= Math.pow(0.995, dt);
      if (Math.abs(v) > 0.02) glide.current = requestAnimationFrame(step);
    };
    glide.current = requestAnimationFrame(step);
  };
  useEffect(() => () => cancelAnimationFrame(glide.current), []);
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);
  // Keep the selected point in view (First / Latest, map-driven changes, version switches).
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const l = selPoint.left - el.scrollLeft;
    if (l < 40 || l + selPoint.width > el.clientWidth - 100) {
      el.scrollTo({ left: Math.max(0, selPoint.left - el.clientWidth / 2), behavior: "smooth" });
    }
    // Only when the selection changes, not when a cluster opens under the pointer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel.id, version]);

  const canFirst = steps.length >= 2 && selIdx > 0;
  const canLatest = steps.length >= 2 && selIdx < steps.length - 1;
  const groupLabel = (text: string, left: number, on: boolean) => (
    <p className={`${label12} ${tone(on)}`} style={{ left, top: 57.5 - TOP }}>{text}</p>
  );
  const twoLine = (s: TimelineStep, i: number) => s.kind === "before" || s.kind === "disaster" || s.kind === "after" || (s.kind === "hourly" && i > 0 && !sameDay(steps[i - 1], s));

  return (
    <div className="backdrop-blur-[25px] bg-[rgba(0,0,0,0.4)] h-[144px] overflow-clip relative rounded-[16px] w-[928px]" data-name="Road damage timeline" style={OPSZ}>
      {/* Header */}
      <p className="absolute font-bold leading-[16px] left-[15.5px] text-[#fefefb] text-[12px] top-[15.5px] tracking-[1.32px] uppercase w-[175.117px]">Road damage timeline</p>
      <div className="absolute flex gap-[8px] items-center left-[735.5px] top-[13.5px]">
        <button
          type="button"
          disabled={!canFirst}
          onClick={() => onStep(steps[0].id)}
          className="bg-[rgba(0,0,0,0.2)] flex gap-[8px] h-[28px] items-center justify-center px-[12px] py-[8px] rounded-[19px] shrink-0 w-[84px] enabled:cursor-pointer enabled:hover:bg-[rgba(0,0,0,0.3)] transition-colors duration-[150ms]"
          style={{ color: canFirst ? WHITE : GREY }}
        >
          <Icon src={btnFirst} w={15} h={11.1} />
          <span className="font-normal leading-[16px] text-[12px] whitespace-nowrap">First</span>
        </button>
        <button
          type="button"
          disabled={!canLatest}
          onClick={() => onStep(steps[steps.length - 1].id)}
          className="bg-[rgba(0,0,0,0.2)] flex gap-[8px] h-[28px] items-center justify-center px-[12px] py-[8px] rounded-[19px] shrink-0 w-[84px] enabled:cursor-pointer enabled:hover:bg-[rgba(0,0,0,0.3)] transition-colors duration-[150ms]"
          style={{ color: canLatest ? WHITE : GREY }}
        >
          <span className="font-normal leading-[16px] text-[12px] whitespace-nowrap">Latest</span>
          <Icon src={btnLatest} w={17.213} h={11.314} />
        </button>
      </div>

      {/* Scrolling strip */}
      <div
        ref={scroller}
        onScroll={syncEdges}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onClickCapture={(e) => {
          if (!swallowClick.current) return;
          swallowClick.current = false;
          e.stopPropagation();
          e.preventDefault();
        }}
        onDragStart={(e) => e.preventDefault()}
        className={`absolute left-0 right-0 bottom-0 overflow-x-auto overflow-y-hidden overscroll-x-contain select-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${dragging ? "cursor-grabbing [&_*]:!cursor-grabbing" : "cursor-grab"}`}
        style={{ top: TOP }}
        data-name="Timeline track"
      >
        <div className="relative h-full" style={{ width: end }}>
          {/* Tracks: solid until Post-Event, then lighter (hourly) or hatched (forecast) */}
          {version === "forecast" ? (
            <>
              <div className="absolute bg-[#282823] h-[16px] left-[15.5px] rounded-[4px] w-[525.426px]" style={{ top: 85.5 - TOP }} />
              <div className="absolute border border-[#4d4d4b] border-solid h-[16px] left-[543.7px] rounded-[4px]" style={{ ...HATCH, top: 85.5 - TOP, width: end - 16 - 543.7 }} />
            </>
          ) : (
            <>
              <div className="absolute bg-[#282823] h-[16px] left-[15.5px] rounded-[4px]" style={{ top: 85.5 - TOP, width: end - 31.5 }} />
              <div className="absolute bg-[#484844] h-[16px] rounded-[4px]" style={{ top: 85.5 - TOP, left: X_AFTER - 6, width: end - 16 - (X_AFTER - 6) }} />
            </>
          )}

          {/* Open cluster band (Figma "Rectangle 240657514"): a light strip on the track under its hours */}
          {clusters.map(
            (c) =>
              c.expanded && (
                <div
                  key={c.id}
                  aria-hidden
                  className="absolute backdrop-blur-[11.85px] bg-[rgba(255,255,255,0.15)] h-[16px] rounded-[6px] pointer-events-none"
                  style={{ left: c.left - BAND_PAD_L, width: c.bandWidth, top: 85.5 - TOP }}
                  data-name="Open cluster"
                />
              ),
          )}

          {/* Group labels (white while a point in the group is selected) */}
          {groupLabel("Before", 15.5, sel.kind === "before")}
          {groupLabel("Disaster", 254.92, sel.kind === "disaster")}
          {groupLabel(version === "forecast" ? "Post-Event" : "Right after", 493.76, sel.kind === "after")}
          {firstForecast && groupLabel("Forecast", firstForecast.left + 5, isForecast)}

          {/* Selector (Figma "Rectangle 240656300"): takes the selected point's width; dashed on forecasts */}
          <div
            aria-hidden
            className="absolute h-[24px] pointer-events-none transition-[left,width] duration-[200ms] ease-out"
            style={{ left: selPoint.left - 5.5, width: selPoint.width + 12, top: 81.5 - TOP }}
            data-name="Selector"
          >
            {isForecast ? (
              <svg className="absolute inset-0 size-full overflow-visible">
                <rect x="0.5" y="0.5" width="calc(100% - 1px)" height="23" rx="6" fill="none" stroke={WHITE} strokeDasharray="7 5" />
              </svg>
            ) : (
              <div className="absolute inset-0 border border-[#fefefb] border-solid rounded-[6px]" />
            )}
          </div>

          {/* Clusters: a hover area over the hours (opens the cluster); while closed it is also one click
              target that selects the first hour, which keeps the cluster open. */}
          {clusters.map((c) => (
            <div
              key={c.id}
              className="absolute"
              style={{ left: c.left - BAND_PAD_L, width: c.expanded ? c.bandWidth : c.width - 12 + 7.5, top: 74 - TOP, height: 60 }}
              data-cluster={c.id}
              onMouseEnter={() => enterCluster(c.id)}
              onMouseLeave={(e) => leaveCluster(c.id, e.relatedTarget)}
              data-name="Cluster"
            >
              {!c.expanded && (
                <button
                  type="button"
                  aria-label={`${c.steps.length} assessments with no changes, ${clusterLabel(c.steps)}`}
                  onClick={() => onStep(c.steps[0].id)}
                  onFocus={() => enterCluster(c.id)}
                  className="absolute inset-0 cursor-pointer rounded-[6px]"
                />
              )}
            </div>
          ))}
          {clusters.map(
            (c) =>
              !c.expanded && (
                <p key={c.id} className={`${label8} pointer-events-none ${tone(false)}`} style={{ left: c.left + 5, top: 118.5 - TOP }}>
                  {clusterLabel(c.steps)}
                </p>
              ),
          )}

          {/* Points */}
          {points.map((p) => {
            const i = steps.indexOf(p.step);
            const on = p.step.id === sel.id;
            const cl = p.clusterId ? clusters.find((c) => c.id === p.clusterId) : undefined;
            const collapsed = cl && !cl.expanded;
            const s = p.step;
            const marker = s.kind === "before" ? markerBefore : s.kind === "disaster" ? markerDisaster : s.kind === "after" ? markerAfter : null;
            // Date/time x as in the design: fixed under the first three points, +5px under hourly ones.
            const leftTxt = s.kind === "before" ? 15.8 : s.kind === "disaster" ? 254.92 : s.kind === "after" ? 493.5 : p.left + 5;
            // The disaster marker only marks when the event happened: it can't be picked, so it
            // gets no hover, pointer or focus (the strip's grab cursor shows through instead).
            const inert = s.kind === "disaster";
            return (
              <div key={s.id}>
                {inert ? (
                  <div
                    className="absolute flex items-center h-[24px] px-[6px] -ml-[6px]"
                    style={{ left: p.left, top: 81.5 - TOP, color: GREY }}
                    role="img"
                    aria-label={`Disaster, ${stepDateLabel(s)} ${stepTimeLabel(s)}`}
                    data-name="Disaster marker"
                  >
                    <Icon src={markerDisaster} w={p.markerW} h={11.314} />
                  </div>
                ) : (
                <button
                  type="button"
                  aria-pressed={on}
                  aria-label={`${s.kind === "forecast" ? "Forecast " : ""}${stepDateLabel(s)} ${stepTimeLabel(s)}`}
                  tabIndex={collapsed ? -1 : 0}
                  data-cluster={p.clusterId}
                  onMouseEnter={p.clusterId ? () => enterCluster(p.clusterId!) : undefined}
                  onMouseLeave={p.clusterId ? (e) => leaveCluster(p.clusterId!, e.relatedTarget) : undefined}
                  onFocus={p.clusterId ? () => enterCluster(p.clusterId!) : undefined}
                  onBlur={p.clusterId ? (e) => leaveCluster(p.clusterId!, e.relatedTarget) : undefined}
                  onClick={() => onStep(s.id)}
                  className={`group absolute flex gap-[2px] items-center h-[24px] px-[6px] -ml-[6px] rounded-[6px] transition-[left,opacity] duration-[200ms] ease-out ${collapsed ? "pointer-events-none" : "cursor-pointer"}`}
                  style={{ left: p.left, top: 81.5 - TOP, color: on ? WHITE : GREY }}
                >
                  <span className="flex gap-[2px] items-center transition-colors duration-[150ms] group-hover:text-[#fefefb]">
                    {marker ? <Icon src={marker} w={p.markerW} h={s.kind === "before" ? 11.1 : 11.314} /> : <Chevron />}
                    {!collapsed && <Bars widths={p.widths} bright={on} />}
                  </span>
                </button>
                )}
                {!collapsed && (
                  <>
                    {twoLine(s, i) && (
                      <p className={`${label8} ${tone(on)}`} style={{ left: leftTxt, top: 109.5 - TOP }}>{stepDateLabel(s)}</p>
                    )}
                    <p className={`${label8} ${tone(on)}`} style={{ left: leftTxt, top: 118.5 - TOP }}>{stepTimeLabel(s)}</p>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Edge fades (Figma "Rectangle 240657480"): shown when more of the track is off-screen */}
      <div className={`absolute blur-[7.2px] h-[97px] left-[894.16px] top-[44.5px] w-[76.344px] pointer-events-none transition-opacity duration-[200ms] ${edges.right ? "opacity-100" : "opacity-0"}`}>
        <div aria-hidden className="absolute backdrop-blur-[7.7px] bg-[rgba(33,36,30,0.72)] inset-0" />
      </div>
      <div className={`absolute blur-[7.2px] h-[97px] left-[-50px] top-[44.5px] w-[76.344px] pointer-events-none transition-opacity duration-[200ms] ${edges.left ? "opacity-100" : "opacity-0"}`}>
        <div aria-hidden className="absolute backdrop-blur-[7.7px] bg-[rgba(33,36,30,0.72)] inset-0" />
      </div>
      {/* Border drawn on top (Figma strokes sit inside the frame) */}
      <div aria-hidden className="absolute border-[0.5px] border-[rgba(255,255,255,0.5)] border-solid inset-0 pointer-events-none rounded-[16px]" />
    </div>
  );
}
