"use client";

import { C, INK, INK_THIN } from "../palette";
import { CEIL_Y, FLOOR_Y, STAGE_H, STAGE_W } from "@/lib/stage";

/** Generous bleed so zooming out never reveals an empty edge. */
const BL = 900;
const BW = STAGE_W + BL * 2;

/**
 * Layer 1 — room shell: ceiling, walls, floor and the glazing.
 * Everything else in the clinic sits in front of this plate.
 */
export default function Backdrop() {
  return (
    <g id="layer-backdrop">
      {/* ---------- ceiling ---------- */}
      <rect x={-BL} y={-900} width={BW} height={CEIL_Y + 900} fill={C.wall} />
      <rect x={-BL} y={CEIL_Y - 16} width={BW} height={16} fill={C.wallShade} />
      <line x1={-BL} y1={CEIL_Y} x2={STAGE_W + BL} y2={CEIL_Y} {...INK} />

      {/* recessed ceiling lights */}
      {[300, 760, 1240, 1700, 2140].map((x) => (
        <g key={x}>
          <rect x={x - 86} y={CEIL_Y - 14} width={172} height={12} rx={6} fill={C.sun} stroke={C.wallShade} strokeWidth={1.6} />
          <path d={`M${x - 80} ${CEIL_Y} L${x - 110} ${CEIL_Y + 150} L${x + 110} ${CEIL_Y + 150} L${x + 80} ${CEIL_Y} Z`} fill={C.sun} opacity={0.33} />
        </g>
      ))}

      {/* ---------- back wall ---------- */}
      <rect x={-BL} y={CEIL_Y} width={BW} height={FLOOR_Y - CEIL_Y} fill={C.wall} />
      {/* a soft warm wash on the left half */}
      <rect x={-BL} y={CEIL_Y} width={980 + BL} height={FLOOR_Y - CEIL_Y} fill={C.ivoryWarm} opacity={0.75} />

      {/* ---------- left windows (reception side) ---------- */}
      <g>
        <rect x={60} y={214} width={236} height={300} rx={6} {...INK} fill={C.skyPale} />
        <line x1={178} y1={214} x2={178} y2={514} {...INK_THIN} />
        <line x1={60} y1={364} x2={296} y2={364} {...INK_THIN} />
        {/* blinds */}
        {[0, 1, 2, 3].map((i) => (
          <line key={i} x1={64} y1={236 + i * 26} x2={292} y2={236 + i * 26} stroke={C.glassDeep} strokeWidth={5} strokeLinecap="round" opacity={0.75} />
        ))}
      </g>

      {/* ---------- right window: city + greenery ---------- */}
      <g>
        <rect x={2048} y={196} width={300} height={360} rx={8} {...INK} fill={C.skyPale} />
        {/* distant buildings */}
        <rect x={2064} y={300} width={64} height={168} fill={C.glass} />
        <rect x={2140} y={262} width={52} height={206} fill={C.glassDeep} opacity={0.8} />
        <rect x={2206} y={318} width={72} height={150} fill={C.glass} />
        <rect x={2290} y={286} width={46} height={182} fill={C.glassDeep} opacity={0.7} />
        {/* windows on buildings */}
        {[0, 1, 2, 3].map((r) =>
          [0, 1].map((c) => (
            <rect key={`${r}-${c}`} x={2150 + c * 20} y={280 + r * 34} width={10} height={16} fill={C.paper} opacity={0.75} />
          ))
        )}
        {/* foliage band */}
        <path d="M2048 470 q46 -52 96 -16 q40 -46 92 -8 q44 -34 112 -2 l0 72 l-300 0 Z" fill={C.leafLight} />
        <path d="M2048 492 q58 -36 108 -4 q46 -34 96 -2 q40 -26 96 -4 l0 46 l-300 0 Z" fill={C.leaf} />
        {/* mullions */}
        <line x1={2198} y1={196} x2={2198} y2={556} {...INK_THIN} />
        <line x1={2048} y1={376} x2={2348} y2={376} {...INK_THIN} />
        <rect x={2048} y={196} width={300} height={360} rx={8} {...INK} fill="none" />
        {/* sill */}
        <rect x={2032} y={552} width={332} height={16} rx={5} {...INK} fill={C.ivoryWarm} />
      </g>

      {/* ---------- floor ---------- */}
      <rect x={-BL} y={FLOOR_Y} width={BW} height={STAGE_H - FLOOR_Y + 900} fill={C.floor} />
      <line x1={-BL} y1={FLOOR_Y} x2={STAGE_W + BL} y2={FLOOR_Y} {...INK} />
      {/* skirting */}
      <rect x={-BL} y={FLOOR_Y - 14} width={BW} height={14} fill={C.ivoryWarm} />
      <line x1={-BL} y1={FLOOR_Y - 14} x2={STAGE_W + BL} y2={FLOOR_Y - 14} {...INK_THIN} />

      {/* perspective floor joints, converging gently toward the centre */}
      {[-900, -520, -180, 180, 520, 900, 1320].map((off, i) => (
        <line
          key={i}
          x1={STAGE_W / 2 + off * 0.72}
          y1={FLOOR_Y}
          x2={STAGE_W / 2 + off * 1.9}
          y2={STAGE_H}
          stroke={C.floorShade}
          strokeWidth={3}
        />
      ))}
      {[0.28, 0.58, 0.88].map((t, i) => (
        <line
          key={i}
          x1={-BL}
          y1={FLOOR_Y + (STAGE_H - FLOOR_Y) * t}
          x2={STAGE_W + BL}
          y2={FLOOR_Y + (STAGE_H - FLOOR_Y) * t}
          stroke={C.floorShade}
          strokeWidth={3}
          opacity={0.85}
        />
      ))}

      {/* soft reflected light pooling in from the right window */}
      <path d={`M2060 ${FLOOR_Y} L2400 ${FLOOR_Y} L2400 ${STAGE_H} L1760 ${STAGE_H} Z`} fill={C.sun} opacity={0.45} />
      <path d={`M120 ${FLOOR_Y} L330 ${FLOOR_Y} L470 ${STAGE_H} L40 ${STAGE_H} Z`} fill={C.sun} opacity={0.3} />
    </g>
  );
}
