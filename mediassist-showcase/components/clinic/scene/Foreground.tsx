"use client";

import { C, INK_THIN } from "../palette";
import { STAGE_H, STAGE_W } from "@/lib/stage";

/** One big out-of-focus leaf cluster framing an edge of the composition. */
function LeafCluster({
  x,
  y,
  scale = 1,
  flip = false,
}: {
  x: number;
  y: number;
  scale?: number;
  flip?: boolean;
}) {
  const leaves = [
    { r: -58, l: 230, w: 86 },
    { r: -26, l: 280, w: 96 },
    { r: 4, l: 250, w: 88 },
    { r: 34, l: 210, w: 80 },
    { r: 64, l: 170, w: 72 },
  ];
  return (
    <g transform={`translate(${x} ${y}) scale(${flip ? -scale : scale} ${scale})`}>
      {leaves.map((lf, i) => (
        <g key={i} transform={`rotate(${lf.r})`}>
          <path
            d={`M0 0 q${-lf.w} ${-lf.l * 0.55} 0 ${-lf.l} q${lf.w} ${lf.l * 0.55} 0 ${lf.l} Z`}
            fill={i % 2 ? C.leaf : C.leafDark}
            stroke={C.leafDark}
            strokeWidth={2}
          />
          <line x1={0} y1={0} x2={0} y2={-lf.l} stroke={C.leafLight} strokeWidth={2.4} opacity={0.5} />
        </g>
      ))}
    </g>
  );
}

/**
 * Layer 4 — foreground planting at the frame edges. This is a genuinely
 * independent group: it travels faster than the furniture plane, which is what
 * produces the parallax separation.
 */
export default function Foreground() {
  return (
    <g id="layer-foreground">
      <LeafCluster x={-40} y={STAGE_H + 60} scale={1.1} />
      <LeafCluster x={118} y={STAGE_H + 150} scale={0.8} />
      <LeafCluster x={STAGE_W + 40} y={STAGE_H + 80} scale={1.15} flip />
      {/* a small sprig breaking the top-left corner */}
      <g opacity={0.9}>
        <LeafCluster x={160} y={-120} scale={0.6} />
      </g>
    </g>
  );
}

/** Layer 5 — soft daylight wash and contact shadows, kept very restrained. */
export function LightOverlay() {
  return (
    <g id="layer-light" pointerEvents="none">
      <defs>
        <linearGradient id="sunShaft" x1="1" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={C.sun} stopOpacity="0.55" />
          <stop offset="100%" stopColor={C.sun} stopOpacity="0" />
        </linearGradient>
        <linearGradient id="cornerShade" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor={C.ink} stopOpacity="0.12" />
          <stop offset="18%" stopColor={C.ink} stopOpacity="0" />
          <stop offset="82%" stopColor={C.ink} stopOpacity="0" />
          <stop offset="100%" stopColor={C.ink} stopOpacity="0.1" />
        </linearGradient>
      </defs>

      {/* light falling in from the right window */}
      <path d={`M2080 200 L2360 200 L${STAGE_W} ${STAGE_H} L1620 ${STAGE_H} Z`} fill="url(#sunShaft)" />
      {/* light from the reception windows */}
      <path d="M70 230 L300 230 L470 1200 L0 1200 Z" fill="url(#sunShaft)" opacity={0.55} />

      <rect x={0} y={0} width={STAGE_W} height={STAGE_H} fill="url(#cornerShade)" />
    </g>
  );
}
