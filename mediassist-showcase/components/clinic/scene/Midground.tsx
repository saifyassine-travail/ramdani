"use client";

import { C, INK, INK_THIN } from "../palette";
import { FLOOR_Y } from "@/lib/stage";

/** A framed certificate / diploma. */
function Frame({ x, y, w = 92, h = 118 }: { x: number; y: number; w?: number; h?: number }) {
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx={4} {...INK} fill={C.paper} />
      <rect x={x + 9} y={y + 9} width={w - 18} height={h - 18} rx={2} fill={C.ivoryWarm} />
      <circle cx={x + w / 2} cy={y + 34} r={13} {...INK_THIN} fill={C.mint} />
      {[0, 1, 2].map((i) => (
        <line
          key={i}
          x1={x + 20}
          y1={y + 62 + i * 15}
          x2={x + w - 20 - i * 10}
          y2={y + 62 + i * 15}
          stroke={C.inkSoft}
          strokeWidth={3}
          strokeLinecap="round"
          opacity={0.45}
        />
      ))}
    </g>
  );
}

/** The anatomy chart seen in the reference. */
function AnatomyPoster({ x, y }: { x: number; y: number }) {
  return (
    <g>
      <rect x={x} y={y} width={104} height={146} rx={5} {...INK} fill={C.paper} />
      {/* stylised figure */}
      <circle cx={x + 52} cy={y + 34} r={13} {...INK_THIN} fill={C.skin} />
      <path d={`M${x + 52} ${y + 48} L${x + 52} ${y + 102}`} {...INK_THIN} />
      <path d={`M${x + 52} ${y + 60} L${x + 28} ${y + 86} M${x + 52} ${y + 60} L${x + 76} ${y + 86}`} {...INK_THIN} />
      <path d={`M${x + 52} ${y + 102} L${x + 34} ${y + 132} M${x + 52} ${y + 102} L${x + 70} ${y + 132}`} {...INK_THIN} />
      <path d={`M${x + 38} ${y + 62} q14 16 28 0`} stroke={C.teal} strokeWidth={3} fill="none" strokeLinecap="round" />
    </g>
  );
}

/** Wall shelf carrying books and files. */
function Shelf({ x, y, w = 240 }: { x: number; y: number; w?: number }) {
  const books = [
    { w: 18, h: 54, c: C.teal },
    { w: 14, h: 46, c: C.timber },
    { w: 20, h: 58, c: C.ink },
    { w: 15, h: 44, c: C.mint },
    { w: 17, h: 52, c: C.timberLight },
    { w: 13, h: 48, c: C.tealDeep },
  ];
  let cx = x + 16;
  return (
    <g>
      {books.map((b, i) => {
        const bx = cx;
        cx += b.w + 5;
        return (
          <g key={i}>
            <rect x={bx} y={y - b.h} width={b.w} height={b.h} rx={2} {...INK_THIN} fill={b.c} />
          </g>
        );
      })}
      {/* ring binders on the right */}
      {[0, 1, 2].map((i) => (
        <rect key={i} x={x + w - 86 + i * 26} y={y - 60} width={22} height={60} rx={3} {...INK_THIN} fill={i === 1 ? C.mint : C.paper} />
      ))}
      <rect x={x} y={y} width={w} height={11} rx={3} {...INK} fill={C.timberLight} />
    </g>
  );
}

/** A trailing pothos in a wall pot. */
function HangingPlant({ x, y, flip = false }: { x: number; y: number; flip?: boolean }) {
  return (
    <g transform={flip ? `translate(${2 * x},0) scale(-1,1)` : undefined}>
      <path d={`M${x - 26} ${y} h52 l-7 34 h-38 Z`} {...INK} fill={C.ivoryWarm} />
      {[0, 1, 2, 3].map((i) => {
        const sx = x - 18 + i * 12;
        const len = 70 + (i % 3) * 38;
        return (
          <g key={i}>
            <path d={`M${sx} ${y + 32} q${i % 2 ? 14 : -12} ${len * 0.55} ${i % 2 ? 6 : -4} ${len}`} stroke={C.leafDark} strokeWidth={2.4} fill="none" strokeLinecap="round" />
            {[0.35, 0.62, 0.88].map((t, j) => (
              <ellipse
                key={j}
                cx={sx + (i % 2 ? 7 : -6) * t * 1.6}
                cy={y + 32 + len * t}
                rx={11}
                ry={8}
                {...INK_THIN} fill={j % 2 ? C.leaf : C.leafLight}
                transform={`rotate(${i % 2 ? 24 : -24} ${sx} ${y + 32 + len * t})`}
              />
            ))}
          </g>
        );
      })}
    </g>
  );
}

/**
 * Layer 2 — architectural midground: the timber screen and glazed corridor
 * that separate reception from the consulting room, plus all wall decor.
 */
export default function Midground() {
  return (
    <g id="layer-midground">
      {/* ================= corridor: timber slat screen ================= */}
      <g>
        <rect x={930} y={196} width={168} height={FLOOR_Y - 196} {...INK} fill={C.timberLight} />
        {Array.from({ length: 9 }).map((_, i) => (
          <line key={i} x1={944 + i * 18} y1={200} x2={944 + i * 18} y2={FLOOR_Y - 4} stroke={C.timber} strokeWidth={6} />
        ))}
        {/* clinic emblem on the slats */}
        <g transform="translate(1014, 404)">
          <circle r={44} fill={C.ivory} opacity={0.95} />
          <circle r={44} fill="none" stroke={C.teal} strokeWidth={3} />
          <path
            d="M-24 2 h12 l6 -14 l8 26 l7 -16 h15"
            stroke={C.teal}
            strokeWidth={4.5}
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      </g>

      {/* ================= glazed corridor ================= */}
      <g>
        <rect x={1098} y={214} width={290} height={FLOOR_Y - 214} {...INK} fill={C.glass} opacity={0.55} />
        {/* door leaf */}
        <rect x={1150} y={246} width={186} height={FLOOR_Y - 246} rx={4} {...INK_THIN} fill={C.glass} opacity={0.5} />
        <line x1={1243} y1={246} x2={1243} y2={FLOOR_Y} stroke={C.ink} strokeWidth={2.2} />
        {/* handle */}
        <rect x={1252} y={520} width={9} height={64} rx={4} fill={C.ink} />
        {/* examination area glimpsed beyond */}
        <g opacity={0.5}>
          <rect x={1168} y={556} width={142} height={44} rx={10} {...INK_THIN} fill={C.scrub} />
          <rect x={1182} y={600} width={10} height={58} fill={C.inkSoft} />
          <rect x={1286} y={600} width={10} height={58} fill={C.inkSoft} />
          {/* curtain rail + curtain */}
          <line x1={1140} y1={286} x2={1350} y2={286} stroke={C.inkSoft} strokeWidth={3} />
          <path d="M1140 290 q14 150 0 300 q16 -150 0 -300" fill={C.mintPale} />
          {Array.from({ length: 5 }).map((_, i) => (
            <path key={i} d={`M${1146 + i * 16} 290 q10 150 0 300`} stroke={C.glassDeep} strokeWidth={3} fill="none" />
          ))}
        </g>
        {/* frame */}
        <rect x={1098} y={214} width={290} height={FLOOR_Y - 214} {...INK} fill="none" />
      </g>

      {/* ================= reception-side wall decor ================= */}
      <Shelf x={160} y={300} w={210} />
      <HangingPlant x={430} y={268} />
      {/* wall signage */}
      <g transform="translate(640, 250)">
        <rect x={-96} y={-34} width={192} height={68} rx={12} {...INK} fill={C.paper} />
        <circle cx={-62} cy={0} r={17} {...INK_THIN} fill={C.mint} />
        <path d="M-71 0 h7 l4 -9 l5 17 l4 -10 h9" stroke={C.teal} strokeWidth={3} fill="none" strokeLinecap="round" />
        <rect x={-34} y={-13} width={96} height={9} rx={4} fill={C.ink} opacity={0.75} />
        <rect x={-34} y={3} width={66} height={8} rx={4} fill={C.inkSoft} opacity={0.4} />
      </g>

      {/* ================= doctor-side wall decor ================= */}
      <Frame x={1498} y={214} />
      <Frame x={1618} y={214} />
      <AnatomyPoster x={1940} y={228} />
      <Shelf x={1742} y={330} w={176} />
      <HangingPlant x={1452} y={318} flip />

      {/* wall lamp over the desk */}
      <g>
        <line x1={2006} y1={430} x2={2006} y2={470} {...INK_THIN} />
        <path d="M1978 470 h56 l-10 30 h-36 Z" {...INK} fill={C.sun} />
      </g>
    </g>
  );
}
