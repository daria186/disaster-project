import { useEffect, useMemo, useState } from "react";
import {
  DAMAGE_TYPES,
  SEVERITIES,
  SEVERITY_COLORS,
  SEVERITY_LABELS,
  formatStepMeta,
  paginate,
  summarize,
  toCSV,
  zipStore,
  toGeoJSON,
  type Severity,
  type ShownSegment,
} from "./model";
import { DAMAGE_ICON_URLS } from "./icons";
import groupChevron from "../assets/damage/group-chevron.svg";
import pagePrev from "../assets/damage/page-prev.svg";
import pageNext from "../assets/damage/page-next.svg";
import divider from "../assets/damage/divider.svg";
import { showDownloadToast } from "../imports/Frame2147232729/detail";

// County damage view for the side panel, from the Figma "Mapping panel" frame (node 4702:13924).

const OPSZ = { fontVariationSettings: '"opsz" 14' } as const;
const DAMAGE_LABEL = Object.fromEntries(DAMAGE_TYPES.map((d) => [d.id, d.label])) as Record<string, string>;

const CLOSE_ICON =
  "M11.5605 1.06055L6.84082 5.78027L11.5605 10.5L10.5 11.5605L5.78027 6.84082L1.06055 11.5605L0 10.5L4.71973 5.78027L0 1.06055L1.06055 0L5.78027 4.71973L10.5 0L11.5605 1.06055Z";

type PanelProps = {
  county: string;
  segs: ShownSegment[];
  stepId: string;
  hoveredId: string | null;
  selectedId: string | null;
  selectSeq: number;
  onBack: () => void;
  onHover: (id: string | null) => void;
  onSelect: (id: string) => void;
};

export function DamagePanel({ county, segs, stepId, hoveredId, selectedId, selectSeq, onBack, onHover, onSelect }: PanelProps) {
  const summary = useMemo(() => summarize(segs), [segs]);
  const [open, setOpen] = useState<Record<Severity, boolean>>({ critical: true, high: false, moderate: false });
  const [pages, setPages] = useState<Record<Severity, number>>({ critical: 1, high: 1, moderate: 1 });

  // A pin or line picked on the map: open its group, jump to its page, and scroll it into view.
  // Keyed on the pick itself (selectSeq), so filter/step changes don't pull the list back.
  useEffect(() => {
    if (!selectedId) return;
    for (const sev of SEVERITIES) {
      const idx = summary.bySeverity[sev].findIndex((s) => s.properties.id === selectedId);
      if (idx < 0) continue;
      setOpen((o) => ({ ...o, [sev]: true }));
      setPages((p) => ({ ...p, [sev]: Math.floor(idx / 5) + 1 }));
      requestAnimationFrame(() =>
        document.querySelector(`[data-seg-id="${selectedId}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" }),
      );
      return;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectSeq]);

  return (
    <div className="flex flex-col w-[408px]" data-name="Damage panel">
      {/* Pinned while the road list scrolls beneath: update time, title, total and severity bar.
          -8px / px-8 cover the scroll pane's own padding so rows don't peek through around it. */}
      <div className="sticky top-[-8px] z-10 -mx-[8px] -mt-[8px] bg-[#fefefb] pb-[24px] pt-[8px] px-[8px]" data-name="Damage panel header">
      {/* Header: update time, county title, close */}
      <div className="flex gap-[20px] items-start pt-[12px] w-full">
        <div className="flex flex-[1_0_0] flex-col gap-[8px] min-w-px text-[#282823]">
          <div className="flex gap-[10px] items-center font-bold text-[12px] leading-[16px] tracking-[1.32px] uppercase whitespace-nowrap" style={OPSZ}>
            <span>{formatStepMeta(stepId)}</span>
            <span className="bg-[#282823] rounded-full size-[4px]" />
            <span>Updates hourly</span>
          </div>
          <p className="font-light text-[32px] leading-[36px]" style={OPSZ}>
            Mapping of {county} County
          </p>
        </div>
        <button
          type="button"
          onClick={onBack}
          aria-label="Close details"
          className="bg-[#f7f6f1] flex items-center justify-center rounded-full shrink-0 size-[44px] cursor-pointer transition-[background-color] duration-[135ms] ease-[cubic-bezier(0,0,0.2,1)] hover:bg-[#efeee9]"
        >
          <svg className="size-[12px]" viewBox="0 0 11.5605 11.5605" aria-hidden>
            <path d={CLOSE_ICON} fill="#000" />
          </svg>
        </button>
      </div>

      {/* Total */}
      <div className="flex flex-col gap-[8px] mt-[54px]">
        <p className="font-normal text-[16px] leading-[24px] text-[#939391]" style={OPSZ}>
          Damaged Road Segments
        </p>
        <p className="font-extralight text-[48px] leading-[52px] tracking-[-0.96px] text-[#282823]" style={OPSZ}>
          {summary.total.toLocaleString("en-US")}
        </p>
      </div>

      <LegendBar summary={summary} />
      </div>

      {/* Severity groups */}
      <div className="flex flex-col gap-[40px] mt-[10px]">
        {summary.total === 0 && (
          <p className="font-normal text-[16px] leading-[24px] text-[#939391]" style={OPSZ}>
            No damaged segments match these filters.
          </p>
        )}
        {SEVERITIES.map((sev) => (
          <SeverityGroup
            key={sev}
            severity={sev}
            items={summary.bySeverity[sev]}
            open={open[sev]}
            page={pages[sev]}
            onToggle={() => setOpen((o) => ({ ...o, [sev]: !o[sev] }))}
            onPage={(p) => setPages((ps) => ({ ...ps, [sev]: p }))}
            hoveredId={hoveredId}
            selectedId={selectedId}
            onHover={onHover}
            onSelect={onSelect}
          />
        ))}
      </div>
    </div>
  );
}

/** Critical / Medium / Low bar (red / yellow / green), each block's width proportional to its share of damaged segments. */
function LegendBar({ summary }: { summary: ReturnType<typeof summarize> }) {
  const blocks = [
    { n: summary.bySeverity.critical.length, cls: "bg-gradient-to-l from-[#ff0303] to-[rgba(255,3,3,0.2)] border-[#d82d2d]", label: SEVERITY_LABELS.critical },
    { n: summary.bySeverity.high.length, cls: "bg-gradient-to-r from-[rgba(255,200,3,0.2)] to-[#ffc803] border-[#ffc803]", label: SEVERITY_LABELS.high },
    { n: summary.bySeverity.moderate.length, cls: "bg-gradient-to-r from-[rgba(81,229,18,0.2)] to-[#51e512] border-[#51e512]", label: SEVERITY_LABELS.moderate },
  ].filter((b) => b.n > 0);
  return (
    <div className="flex gap-[6px] h-[46px] mt-[24px] w-full" data-name="Legend Container">
      {blocks.map((b) => (
        <div
          key={b.label}
          title={`${b.label}: ${b.n}`}
          className={`border border-solid h-full min-w-[12px] rounded-[4px] ${b.cls}`}
          style={{ flexGrow: b.n, flexBasis: 0 }}
        />
      ))}
    </div>
  );
}

type GroupProps = {
  severity: Severity;
  items: ShownSegment[];
  open: boolean;
  page: number;
  onToggle: () => void;
  onPage: (p: number) => void;
  hoveredId: string | null;
  selectedId: string | null;
  onHover: (id: string | null) => void;
  onSelect: (id: string) => void;
};

function SeverityGroup({ severity, items, open, page, onToggle, onPage, hoveredId, selectedId, onHover, onSelect }: GroupProps) {
  const pg = paginate(items, page);
  // An empty group stays closed and can't be opened (no divider, no blank list), like the others at 0.
  const empty = items.length === 0;
  const shown = open && !empty;
  return (
    <div className="flex flex-col gap-[8px] w-full" data-name={severity}>
      <button
        type="button"
        onClick={onToggle}
        disabled={empty}
        aria-expanded={shown}
        className="flex h-[24px] items-center justify-between w-full enabled:cursor-pointer"
      >
        <span className="flex gap-[8px] items-center">
          <span className="rounded-[2px] size-[14px]" style={{ backgroundColor: SEVERITY_COLORS[severity] }} />
          <span className="font-normal text-[16px] leading-[24px] text-black" style={OPSZ}>
            {SEVERITY_LABELS[severity]}
          </span>
          <span className="bg-[#dfdfde] flex h-[20px] items-center px-[6px] rounded-[24px] font-normal text-[12px] leading-[16px] text-black" style={OPSZ}>
            {items.length}
          </span>
        </span>
        <img src={groupChevron} alt="" className={`size-[24px] transition-[transform,opacity] duration-[200ms] ${shown ? "rotate-180" : ""} ${empty ? "opacity-40" : ""}`} />
      </button>
      {shown && (
        <>
          <img src={divider} alt="" className="block h-[16px] w-full" />
          {pg.items.map((s) => (
            <SegmentItem
              key={s.properties.id}
              seg={s}
              active={s.properties.id === hoveredId || s.properties.id === selectedId}
              onHover={onHover}
              onSelect={onSelect}
            />
          ))}
          {items.length > 0 && <Pagination pg={pg} onPage={onPage} />}
        </>
      )}
    </div>
  );
}

function SegmentItem({ seg, active, onHover, onSelect }: { seg: ShownSegment; active: boolean; onHover: (id: string | null) => void; onSelect: (id: string) => void }) {
  const p = seg.properties;
  return (
    <button
      type="button"
      data-seg-id={p.id}
      onMouseEnter={() => onHover(p.id)}
      onMouseLeave={() => onHover(null)}
      onFocus={() => onHover(p.id)}
      onBlur={() => onHover(null)}
      onClick={() => onSelect(p.id)}
      className={`scroll-mt-[300px] -mx-[8px] flex items-start justify-between px-[8px] py-[8px] rounded-[4px] text-left cursor-pointer transition-[background-color] duration-[135ms] ${active ? "bg-[#f7f6f1]" : ""}`}
      style={{ width: "calc(100% + 16px)" }}
    >
      <span className="flex flex-col gap-[4px] min-w-0">
        <span className="font-normal text-[16px] leading-[24px] text-black truncate" style={OPSZ}>
          {p.name}
        </span>
        <span className="flex gap-[8px] items-center font-normal text-[12px] leading-[16px] text-[#939391]" style={OPSZ}>
          <span className="truncate">{p.route}</span>
          {p.forecast && (
            <span className="font-bold text-[10px] leading-[12px] tracking-[1.1px] uppercase text-[#d98d2f] shrink-0">Forecast</span>
          )}
        </span>
      </span>
      <span className="flex gap-[10px] items-center justify-end pt-[4px] shrink-0 w-[110px]">
        {p.damageTypes.map((d) => (
          <img key={d} src={DAMAGE_ICON_URLS[d]} alt={DAMAGE_LABEL[d]} title={DAMAGE_LABEL[d]} className="size-[16px]" />
        ))}
      </span>
    </button>
  );
}

/** Page numbers to show: all when few, else first, last and a window around the current page. */
function pageList(page: number, pages: number): (number | "…")[] {
  if (pages <= 5) return Array.from({ length: pages }, (_, i) => i + 1);
  const start = Math.min(Math.max(1, page - 1), pages - 3);
  const out: (number | "…")[] = [start, start + 1, start + 2];
  if (start > 1) out.unshift(1);
  if (start > 2) out.splice(1, 0, "…");
  if (start + 2 < pages - 1) out.push("…");
  if (start + 2 < pages) out.push(pages);
  return out;
}

function Pagination({ pg, onPage }: { pg: ReturnType<typeof paginate<ShownSegment>>; onPage: (p: number) => void }) {
  const btn = "flex items-center justify-center rounded-[4px] size-[32px] font-normal text-[12px] leading-[16px] cursor-pointer";
  return (
    <div className="flex items-center justify-between py-[10px] w-full" data-name="Section Name">
      <p className="font-bold text-[12px] leading-[16px] tracking-[1.32px] uppercase text-[#282823]" style={OPSZ}>
        Showing {pg.shown}/{pg.total}
      </p>
      <div className="flex gap-[4px] items-center">
        <button type="button" aria-label="Previous page" disabled={pg.page <= 1} onClick={() => onPage(pg.page - 1)} className="flex items-center justify-center p-[10px] rounded-full cursor-pointer disabled:opacity-30 disabled:cursor-default">
          <img src={pagePrev} alt="" className="size-[12px] -rotate-90" />
        </button>
        {pageList(pg.page, pg.pages).map((n, i) =>
          n === "…" ? (
            <span key={`gap-${i}`} className={`${btn} cursor-default text-[#939391]`}>…</span>
          ) : (
            <button key={n} type="button" onClick={() => onPage(n)} aria-current={n === pg.page ? "page" : undefined} className={`${btn} ${n === pg.page ? "text-[#282823] bg-[#f7f6f1]" : "text-[#939391] hover:text-[#282823]"}`} style={OPSZ}>
              {n}
            </button>
          ),
        )}
        <button type="button" aria-label="Next page" disabled={pg.page >= pg.pages} onClick={() => onPage(pg.page + 1)} className="flex items-center justify-center p-[10px] rounded-full cursor-pointer disabled:opacity-30 disabled:cursor-default">
          <img src={pageNext} alt="" className="size-[12px] rotate-90" />
        </button>
      </div>
    </div>
  );
}

function download(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Bottom "Download assessments" button: saves the filtered segments as GeoJSON and CSV, zipped together. */
export function DownloadAssessmentsButton({ county, segs }: { county: string; segs: ShownSegment[] }) {
  const onClick = () => {
    const base = `${county.toLowerCase()}-road-damage`;
    // One zip holding both files: two separate downloads trip the browser's "multiple files" prompt.
    const zip = zipStore([
      { name: `${base}.geojson`, data: toGeoJSON(segs) },
      { name: `${base}.csv`, data: toCSV(segs) },
    ]);
    download(`${base}.zip`, zip as Uint8Array<ArrayBuffer>, "application/zip");
    showDownloadToast(`Road damage assessments, ${county} County`);
  };
  return (
    <div className="backdrop-blur-[10px] bg-gradient-to-b flex flex-col from-[rgba(254,254,251,0)] items-start pl-[32px] pr-[24px] py-[20px] to-[#fefefb] w-[464px]" data-name="Button">
      <button
        type="button"
        onClick={onClick}
        className="bg-[#6266e6] border border-[#6266e6] border-solid flex h-[48px] items-center justify-center px-[20px] rounded-[37px] w-full cursor-pointer transition-[background-color] duration-[135ms] ease-[cubic-bezier(0,0,0.2,1)] hover:bg-[#5054d6]"
      >
        <span className="font-bold text-[12px] leading-[16px] tracking-[1.32px] uppercase text-[#fefefb] whitespace-nowrap" style={OPSZ}>
          Download assessments
        </span>
      </button>
    </div>
  );
}

/** Small tab on the panel's right edge that collapses / re-opens the panel. */
export function CollapseTab({ collapsed, onToggle, icon }: { collapsed: boolean; onToggle: () => void; icon: string }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={collapsed ? "Show side panel" : "Hide side panel"}
      aria-expanded={!collapsed}
      className="-translate-y-1/2 absolute bg-[#fefefb] border-[#f7f6f1] border-b border-r border-t border-solid flex h-[44px] items-center justify-center rounded-br-[10px] rounded-tr-[10px] shadow-[0px_2px_15px_0px_rgba(0,0,0,0.15)] top-1/2 w-[27px] cursor-pointer z-20 hover:bg-[#f7f6f1]"
      data-name="Glass icon Control"
    >
      <img src={icon} alt="" className={`size-[24px] max-w-none transition-transform duration-[420ms] ${collapsed ? "" : "rotate-180"}`} />
    </button>
  );
}
