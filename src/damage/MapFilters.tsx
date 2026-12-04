import { useEffect, useRef, useState } from "react";
import { DAMAGE_TYPES, ROAD_TYPES, type Filters } from "./model";
import chevron from "../assets/damage/filter-chevron.svg";
import eyeIcon from "../assets/damage/eye.svg";
import eyeOffIcon from "../assets/damage/eye-off.svg";

// "ROADS TYPE" and "DAMAGE TYPE" glass pills at the top of the map (Figma nodes 4702:13941/13946;
// the Roads type menu follows 4717:19088, the Damage type menu 4728:9025).

const OPSZ = { fontVariationSettings: '"opsz" 14' } as const;

type Option = { id: string; label: string };

/** Glass pill with a dropdown; closes on an outside click or Escape. */
function FilterPill({ label, shown, total, children }: { label: string; shown: number; total: number; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <div className="backdrop-blur-[25px] bg-[rgba(30,29,26,0.72)] border-[0.5px] border-[rgba(255,255,255,0.5)] border-solid flex items-center p-[4px] rounded-[999px]" data-name="Navigation_Map_Vew">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-haspopup="true"
          className="flex gap-[8px] h-[36px] items-center justify-center px-[16px] rounded-[999px] cursor-pointer hover:bg-[rgba(255,255,255,0.08)]"
        >
          <span className="font-bold text-[12px] leading-[1.1] tracking-[0.6px] uppercase text-[#fefefb] whitespace-nowrap" style={OPSZ}>
            {label}
          </span>
          {shown < total && (
            <span className="bg-[#fefefb] flex h-[16px] items-center justify-center min-w-[16px] px-[4px] rounded-full font-bold text-[10px] text-[#282823]" title={`${shown} of ${total} shown`}>
              {shown}
            </span>
          )}
          <img src={chevron} alt="" className={`size-[16px] transition-transform duration-[200ms] ${open ? "rotate-180" : ""}`} />
        </button>
      </div>
      {open && children}
    </div>
  );
}

/**
 * Dark "Layers Control" list (Roads type, Figma node 4717:19229): each row shows or hides one road
 * type — white text + eye when shown, 60% white + crossed-out eye when hidden — and Reset shows all.
 */
type LayersMenuProps = {
  options: Option[];
  shown: Set<string>;
  onToggle: (id: string) => void;
  onReset: () => void;
  /** Damage type only: count badges per row, an "All" row on top, and a Hide All button. */
  counts?: { all: number; byType: Record<string, number> };
  onShowAll?: () => void;
  onHideAll?: () => void;
};

function CountBadge({ n, on }: { n: number; on: boolean }) {
  return (
    <span className="bg-[rgba(255,255,255,0.1)] flex items-center justify-center min-w-[16px] px-[4px] py-[2px] rounded-[8px] shrink-0" data-name="Number">
      <span className={`font-semibold leading-[12px] text-[8px] text-center ${on ? "text-white" : "text-[rgba(255,255,255,0.6)]"}`} style={OPSZ}>
        {n.toLocaleString("en-US")}
      </span>
    </span>
  );
}

function LayerRow({ label, on, count, onClick }: { label: string; on: boolean; count?: number; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      title={on ? `Hide ${label}` : `Show ${label}`}
      onClick={onClick}
      className="flex items-center justify-between px-[12px] py-[8px] w-full text-left cursor-pointer hover:bg-[rgba(0,0,0,0.2)] transition-[background-color] duration-[135ms]"
      data-name="Layer Row"
    >
      <span className="flex gap-[8px] items-center">
        <span className={`font-normal text-[12px] leading-[16px] whitespace-nowrap ${on ? "text-white" : "text-[rgba(255,255,255,0.6)]"}`} style={OPSZ}>
          {label}
        </span>
        {count !== undefined && <CountBadge n={count} on={on} />}
      </span>
      <span className="flex items-center justify-center min-w-[16px] p-[4px] rounded-[2px]" data-name="Hide">
        <span className="relative size-[12px]">
          <img src={on ? eyeIcon : eyeOffIcon} alt="" className="absolute left-[1.2px] size-[9.6px] top-[1.2px]" />
        </span>
      </span>
    </button>
  );
}

function LayersMenu({ options, shown, onToggle, onReset, counts, onShowAll, onHideAll }: LayersMenuProps) {
  const allShown = options.every((o) => shown.has(o.id));
  return (
    <div
      className="absolute backdrop-blur-[20px] bg-[rgba(0,0,0,0.4)] border-[0.5px] border-[rgba(255,255,255,0.2)] border-solid flex flex-col left-0 mt-[24px] overflow-clip py-[6px] rounded-[8px] top-full w-[259px] z-30"
      data-name="Layers Control"
    >
      <div className="flex flex-col px-[4px] w-full" data-name="Layers">
        {counts && onShowAll && onHideAll && (
          // "All": shown while any type is shown; a click shows every type, or hides them all if all are shown.
          <LayerRow label="All" on={shown.size > 0} count={counts.all} onClick={() => (allShown ? onHideAll() : onShowAll())} />
        )}
        {options.map((o) => (
          <LayerRow key={o.id} label={o.label} on={shown.has(o.id)} count={counts?.byType[o.id]} onClick={() => onToggle(o.id)} />
        ))}
      </div>
      <div className="flex gap-[8px] px-[16px] py-[12px] w-full" data-name="Buttons">
        <button
          type="button"
          onClick={onReset}
          className="bg-[rgba(255,255,255,0.1)] flex flex-[1_0_0] h-[28px] items-center justify-center px-[12px] py-[8px] rounded-[2px] cursor-pointer hover:bg-[rgba(255,255,255,0.16)] transition-[background-color] duration-[135ms]"
        >
          <span className="font-normal text-[12px] leading-[16px] text-white whitespace-nowrap" style={OPSZ}>Reset</span>
        </button>
        {onHideAll && (
          <button
            type="button"
            onClick={onHideAll}
            className="bg-[rgba(0,0,0,0.2)] flex flex-[1_0_0] h-[28px] items-center justify-center px-[12px] py-[8px] rounded-[2px] cursor-pointer hover:bg-[rgba(0,0,0,0.3)] transition-[background-color] duration-[135ms]"
          >
            <span className="font-normal text-[12px] leading-[16px] text-[rgba(255,255,255,0.6)] whitespace-nowrap" style={OPSZ}>Hide All</span>
          </button>
        )}
      </div>
    </div>
  );
}

// onChange takes an updater, so quick successive clicks each build on the latest filters.
export function MapFilters({
  filters,
  onChange,
  damageCounts,
  roadTypes = true,
}: {
  filters: Filters;
  onChange: (update: (f: Filters) => Filters) => void;
  damageCounts: { all: number; byType: Record<string, number> };
  /** The road detail page shows only Damage type (Figma 4709:14492). */
  roadTypes?: boolean;
}) {
  const toggle = <K extends keyof Filters>(key: K, id: string) =>
    onChange((f) => {
      const next = new Set(f[key] as Set<string>);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return { ...f, [key]: next };
    });
  const setAll = <K extends keyof Filters>(key: K, ids: string[], on: boolean) => onChange((f) => ({ ...f, [key]: new Set(on ? ids : []) }));
  return (
    <div className="flex gap-[8px] items-start">
      {roadTypes && (
        <FilterPill label="Roads type" shown={filters.roadTypes.size} total={ROAD_TYPES.length}>
          <LayersMenu
            options={ROAD_TYPES}
            shown={filters.roadTypes as Set<string>}
            onToggle={(id) => toggle("roadTypes", id)}
            onReset={() => setAll("roadTypes", ROAD_TYPES.map((r) => r.id), true)}
          />
        </FilterPill>
      )}
      <FilterPill label="Damage type" shown={filters.damageTypes.size} total={DAMAGE_TYPES.length}>
        <LayersMenu
          options={DAMAGE_TYPES}
          shown={filters.damageTypes as Set<string>}
          counts={damageCounts}
          onToggle={(id) => toggle("damageTypes", id)}
          onReset={() => setAll("damageTypes", DAMAGE_TYPES.map((d) => d.id), true)}
          onShowAll={() => setAll("damageTypes", DAMAGE_TYPES.map((d) => d.id), true)}
          onHideAll={() => setAll("damageTypes", [], false)}
        />
      </FilterPill>
    </div>
  );
}
