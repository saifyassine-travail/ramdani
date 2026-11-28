"use client";

import { useClinic, type HotspotId } from "@/lib/store";
import type { ZoneId } from "@/lib/stage";

export type HotspotDef = {
  id: HotspotId;
  zone: Exclude<ZoneId, "overview">;
  /** Anchor in stage coordinates. */
  x: number;
  y: number;
  label: string;
};

/**
 * A hotspot anchored in stage coordinates. The wrapper lives in the scene so
 * it pans and zooms with the artwork and can never drift; the inner pill is
 * counter-scaled so its label stays the same readable size at every zoom.
 */
export default function Hotspot2D({
  def,
  scale,
  visible,
}: {
  def: HotspotDef;
  scale: number;
  visible: boolean;
}) {
  const hotspot = useClinic((s) => s.hotspot);
  const hovered = useClinic((s) => s.hovered);
  const setHotspot = useClinic((s) => s.setHotspot);
  const setHovered = useClinic((s) => s.setHovered);

  const selected = hotspot === def.id;
  const isHover = hovered === def.id;
  const inv = scale > 0 ? 1 / scale : 1;

  return (
    <div
      className="absolute"
      style={{
        left: def.x,
        top: def.y,
        transform: `scale(${inv})`,
        transformOrigin: "0 0",
        pointerEvents: visible ? "auto" : "none",
        opacity: visible ? 1 : 0,
        transition: "opacity .4s ease",
      }}
    >
      <button
        type="button"
        aria-label={def.label}
        aria-pressed={selected}
        onPointerEnter={() => setHovered(def.id)}
        onPointerLeave={() => setHovered(null)}
        onFocus={() => setHovered(def.id)}
        onBlur={() => setHovered(null)}
        onClick={() => setHotspot(selected ? null : def.id)}
        className={`focus-ring group flex -translate-x-1/2 -translate-y-1/2 items-center gap-2 rounded-full border py-1.5 pl-1.5 pr-3 text-[12px] font-semibold whitespace-nowrap shadow-sm transition-all duration-300 ${
          selected
            ? "border-[#0D9488] bg-[#0D9488] text-white shadow-[0_6px_18px_-6px_rgba(13,148,136,.7)]"
            : "border-[#14283C]/15 bg-white/95 text-[#14283C] hover:border-[#0D9488] hover:shadow-md"
        }`}
      >
        <span
          className={`relative flex h-5 w-5 items-center justify-center rounded-full transition-colors ${
            selected ? "bg-white/25" : "bg-[#B9EAE2]"
          }`}
        >
          {!selected && !isHover && (
            <span className="absolute inset-0 rounded-full border border-[#0D9488]/60 animate-pulse-ring" />
          )}
          <span
            className={`h-1.5 w-1.5 rounded-full transition-colors ${
              selected ? "bg-white" : "bg-[#0D9488]"
            }`}
          />
        </span>
        {def.label}
      </button>
    </div>
  );
}
