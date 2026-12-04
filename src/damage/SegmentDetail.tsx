import { useState } from "react";
import { SEVERITIES, SEVERITY_COLORS, SEVERITY_LABELS, DAMAGE_TYPES, type Severity, type ShownSegment } from "./model";
import { gaugeLevel, type DamageItem, type SegmentDetails } from "./segment-detail";
import { DAMAGE_ICON_URLS } from "./icons";
import backArrow from "../assets/damage/back-arrow.svg";
import gaugeIndicator from "../assets/damage/gauge-indicator.svg";
import badgeAlert from "../assets/damage/badge-alert.svg";
import groupChevron from "../assets/damage/group-chevron.svg";
import divider from "../assets/damage/divider.svg";

// Road segment detail panel, from the Figma "1.0 Segmentation Default" frame (node 4709:14492):
// name and route with a back button, the Segment severity card (gauge + description), then
// Damages / Surface tabs.

const OPSZ = { fontVariationSettings: '"opsz" 14' } as const;
const LABEL = Object.fromEntries(DAMAGE_TYPES.map((d) => [d.id, d.label])) as Record<string, string>;

// Gauge segments, from the Figma "Base" / "Accent" vectors (left, top, right).
const GAUGE_PATHS = [
  "M1.97379 79.75C1.01145 79.75 0.22933 78.9696 0.250419 78.0075C0.533864 65.0764 3.96867 52.4001 10.268 41.0835C16.5674 29.7669 25.5317 20.1685 36.373 13.1144C37.1796 12.5895 38.255 12.8431 38.762 13.6611L44.4656 22.8617C44.9726 23.6796 44.7191 24.7518 43.915 25.2805C35.1429 31.0485 27.886 38.8553 22.7714 48.0434C17.6569 57.2316 14.8452 67.5128 14.5646 78.0076C14.5389 78.9696 13.7612 79.75 12.7989 79.75H1.97379Z",
  "M41.9123 11.8092C41.4442 10.9683 41.7457 9.90541 42.5966 9.4559C54.033 3.41424 66.7796 0.25 79.7313 0.25C92.6831 0.25 105.43 3.41424 116.866 9.4559C117.717 9.90541 118.018 10.9683 117.55 11.8092L112.285 21.2676C111.817 22.1085 110.757 22.4084 109.904 21.963C100.598 17.1038 90.2471 14.56 79.7313 14.56C69.2156 14.56 58.8648 17.1038 49.5585 21.963C48.7054 22.4084 47.6453 22.1085 47.1773 21.2676L41.9123 11.8092Z",
  "M120.701 13.6611C121.208 12.8431 122.283 12.5895 123.09 13.1144C133.931 20.1685 142.895 29.7669 149.195 41.0835C155.494 52.4001 158.929 65.0764 159.212 78.0075C159.233 78.9696 158.451 79.75 157.489 79.75H146.664C145.701 79.75 144.924 78.9696 144.898 78.0076C144.617 67.5128 141.806 57.2316 136.691 48.0434C131.577 38.8553 124.32 31.0485 115.548 25.2805C114.744 24.7518 114.49 23.6796 114.997 22.8617L120.701 13.6611Z",
];
const GAUGE_LETTER: Record<string, string> = { critical: "C", high: "M", moderate: "L", clear: "–" };

/** Figma "Condition Status": 3-segment arc, lit up to the severity, letter inside, pointer at the level. */
function Gauge({ state }: { state: ShownSegment["properties"]["state"] }) {
  const level = gaugeLevel(state);
  const color = SEVERITY_COLORS[state];
  // Pointer: 54px from the arc's centre, at −60° / 0° / +60° for Low / Medium / Critical.
  const angle = level ? (level - 2) * 60 : 0;
  const rad = (angle * Math.PI) / 180;
  const cx = 79.73 + 54 * Math.sin(rad);
  const cy = 85.75 - 54 * Math.cos(rad);
  return (
    <div className="h-[92px] relative shrink-0 w-[159px]" data-name="Condition Status">
      <svg className="absolute left-0 top-[6px]" width="159.463" height="159.25" viewBox="0 0 159.463 159.25" fill="none" aria-hidden>
        <defs>
          <linearGradient id={`gauge-${state}`} x1="43.809" y1="20.5451" x2="0.231325" y2="79.75" gradientUnits="userSpaceOnUse">
            <stop stopColor={color} />
            <stop offset="1" stopColor={color} stopOpacity="0.2" />
          </linearGradient>
        </defs>
        {GAUGE_PATHS.map((d, i) =>
          i < level ? (
            <path key={i} d={d} fill={`url(#gauge-${state})`} stroke={color} strokeWidth="0.5" />
          ) : (
            <path key={i} d={d} fill="#F7F6F1" stroke="#DFDFDE" strokeWidth="0.5" />
          ),
        )}
      </svg>
      <p className="-translate-x-1/2 absolute font-light leading-[24px] left-1/2 text-[#282823] text-[20px] text-center top-[61px]" style={OPSZ}>
        {GAUGE_LETTER[state]}
      </p>
      {level > 0 && (
        <div className="-translate-x-1/2 -translate-y-1/2 absolute flex items-center justify-center size-[16.392px]" style={{ left: cx, top: cy }}>
          <div className="flex-none" style={{ transform: `rotate(${angle}deg) scaleY(-1)` }}>
            <img alt="" src={gaugeIndicator} className="block size-[12px]" />
          </div>
        </div>
      )}
    </div>
  );
}

function DamageGroup({ severity, items, hoveredItem, onHoverItem }: { severity: Severity; items: DamageItem[]; hoveredItem: string | null; onHoverItem: (id: string | null) => void }) {
  const [open, setOpen] = useState(true);
  const empty = items.length === 0;
  const shown = open && !empty;
  return (
    <div className="flex flex-col gap-[8px] w-full" data-name={`damages-${severity}`}>
      <button type="button" disabled={empty} onClick={() => setOpen((o) => !o)} aria-expanded={shown} className="flex h-[24px] items-center justify-between w-full enabled:cursor-pointer">
        <span className="flex gap-[8px] items-center">
          <span className="rounded-[2px] size-[14px]" style={{ backgroundColor: SEVERITY_COLORS[severity] }} />
          <span className="font-normal text-[16px] leading-[24px] text-black" style={OPSZ}>{SEVERITY_LABELS[severity]}</span>
          <span className="bg-[#dfdfde] flex items-center justify-center min-w-[20px] h-[20px] px-[6px] rounded-[24px] font-normal text-[12px] leading-[16px] text-black" style={OPSZ}>
            {items.length}
          </span>
        </span>
        <img src={groupChevron} alt="" className={`size-[24px] transition-[transform,opacity] duration-[200ms] ${shown ? "rotate-180" : ""} ${empty ? "opacity-40" : ""}`} />
      </button>
      {shown && (
        <>
          <img src={divider} alt="" className="block h-[16px] w-full" />
          {items.map((it) => (
            <div
              key={it.id}
              onMouseEnter={() => onHoverItem(it.id)}
              onMouseLeave={() => onHoverItem(null)}
              className={`flex gap-[16px] items-center -mx-[8px] px-[8px] py-[8px] rounded-[4px] transition-colors duration-[135ms] ${hoveredItem === it.id ? "bg-[#f7f6f1]" : ""}`}
              data-name="Damage item"
            >
              <span className="border border-[#dfdfde] border-solid flex items-center justify-center p-[10px] rounded-[5px] shrink-0 size-[40px]">
                <img src={DAMAGE_ICON_URLS[it.type]} alt="" className="size-[16px]" />
              </span>
              <span className="flex flex-col gap-[4px] min-w-0">
                <span className="text-[#282823] text-[16px] leading-[24px]" style={OPSZ}>{LABEL[it.type]}</span>
                <span className="text-[#939391] text-[12px] leading-[16px]" style={OPSZ}>{it.extent}</span>
              </span>
            </div>
          ))}
        </>
      )}
    </div>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-[1_0_0] flex-col gap-[8px] min-w-px">
      <p className="text-[#939391] text-[12px] leading-[16px]" style={OPSZ}>{label}</p>
      <div className="flex gap-[8px] items-end">{children}</div>
    </div>
  );
}
const big = "font-light text-[#282823] text-[24px] leading-[28px] whitespace-nowrap";

function Surface({ s }: { s: SegmentDetails["surface"] }) {
  return (
    <div className="flex flex-col gap-[24px] w-full" data-name="Surface">
      <div className="flex gap-[16px] items-center">
        <Fact label="Surface material"><span className={big} style={OPSZ}>{s.material}</span></Fact>
        <Fact label="Surface condition"><span className={big} style={OPSZ}>{s.condition}</span></Fact>
      </div>
      <div className="flex gap-[16px] items-center">
        <Fact label="Cracking">
          {s.cracking && (
            <span className="border-2 border-[#fefefb] border-solid flex rounded-[999px] shrink-0" data-name="Badge">
              <span className="bg-[#fefefb] border border-[#d82d2d] border-solid flex p-[6px] rounded-[999px]">
                <img src={badgeAlert} alt="" className="size-[12px]" />
              </span>
            </span>
          )}
          <span className={big} style={OPSZ}>{s.cracking ? "Yes" : "No"}</span>
        </Fact>
        <Fact label="Spalling">
          <span className="flex gap-[4px] items-end">
            <span className={big} style={OPSZ}>{s.spallingFt}</span>
            <span className="py-[2px] text-[#939391] text-[12px] leading-[16px]" style={OPSZ}>ft</span>
          </span>
        </Fact>
      </div>
      <div className="flex gap-[16px] items-center">
        <Fact label="Ponding or drainage issues"><span className={big} style={OPSZ}>{s.ponding}</span></Fact>
      </div>
    </div>
  );
}

export type SegmentDetailProps = {
  seg: ShownSegment;
  details: SegmentDetails;
  /** Items left after the Damage type filter (the map shows the same ones). */
  items: DamageItem[];
  hoveredItem: string | null;
  onHoverItem: (id: string | null) => void;
  onBack: () => void;
};

export function SegmentDetail({ seg, details, items, hoveredItem, onHoverItem, onBack }: SegmentDetailProps) {
  const p = seg.properties;
  const [tab, setTab] = useState<"damages" | "surface">("damages");
  return (
    <div className="flex flex-col w-[408px] pt-[12px]" data-name="Segment detail">
      {/* Name, route, back */}
      <div className="flex gap-[20px] items-start w-full">
        <div className="flex flex-[1_0_0] flex-col gap-[8px] min-w-px text-[#282823]">
          <p className="font-light text-[32px] leading-[36px]" style={OPSZ}>{p.name}</p>
          <p className="font-normal text-[16px] leading-[22px]" style={OPSZ}>{p.route}</p>
        </div>
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to all damaged roads"
          className="bg-[#f7f6f1] flex items-center justify-center p-[12px] rounded-[50px] shrink-0 size-[44px] cursor-pointer hover:bg-[#efeee8] transition-colors duration-[135ms]"
        >
          <img src={backArrow} alt="" className="size-[18px]" />
        </button>
      </div>

      {/* Segment severity card */}
      <div className="bg-[#f7f6f1] flex flex-col gap-[32px] -mx-[0.08px] mt-[36px] p-[16px] rounded-[8px] w-[409.5px]" data-name="Tip card">
        <div className="flex items-start justify-between w-full">
          <div className="flex flex-col h-[93px] justify-between w-[207px]">
            <p className="font-bold text-[#282823] text-[12px] leading-[16px] tracking-[1.32px] uppercase" style={OPSZ}>Segment severity</p>
            <p className="font-light text-[#282823] text-[32px] leading-[36px] whitespace-nowrap" style={OPSZ}>{SEVERITY_LABELS[p.state]}</p>
          </div>
          <Gauge state={p.state} />
        </div>
        <p className="font-normal text-[#282823] text-[16px] leading-[22px] text-pretty" style={OPSZ}>{details.description}</p>
      </div>

      {/* Tabs */}
      <div className="flex items-center relative mt-[54px] w-full" role="tablist" data-name="Nav Graph">
        {(["damages", "surface"] as const).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={`relative flex items-center justify-center p-[16px] rounded-[8px] cursor-pointer font-bold text-[12px] leading-[16px] tracking-[1.32px] uppercase whitespace-nowrap transition-colors duration-[135ms] ${tab === t ? "text-[#282823]" : "text-[#939391] hover:text-[#4d4d4b]"}`}
            style={OPSZ}
          >
            {t === "damages" ? "Damages" : "Surface"}
            {tab === t && <span className="absolute bg-[#282823] bottom-0 h-[2px] left-0 right-0 rounded-[31px]" />}
          </button>
        ))}
      </div>

      <div className="mt-[54px] w-full">
        {tab === "damages" ? (
          <div className="flex flex-col gap-[40px] w-full">
            {SEVERITIES.map((sev) => (
              <DamageGroup key={sev} severity={sev} items={items.filter((i) => i.severity === sev)} hoveredItem={hoveredItem} onHoverItem={onHoverItem} />
            ))}
          </div>
        ) : (
          <Surface s={details.surface} />
        )}
      </div>
    </div>
  );
}
