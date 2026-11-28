"use client";

import { C, INK, INK_THIN } from "../palette";

/** A monitor shell. The screen itself is rendered as a DOM overlay on top. */
export function Monitor({
  x,
  y,
  w,
  h,
  stand = true,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  stand?: boolean;
}) {
  return (
    <g>
      {/* bezel */}
      <rect x={x - w / 2} y={y - h / 2} width={w} height={h} rx={8} {...INK} fill={C.ink} />
      {/* inner recess — the live screen sits exactly here */}
      <rect x={x - w / 2 + 8} y={y - h / 2 + 8} width={w - 16} height={h - 16} rx={3} fill={C.glass} />
      {stand && (
        <>
          <path d={`M${x - 12} ${y + h / 2} l0 26 l24 0 l0 -26`} {...INK_THIN} fill={C.inkSoft} />
          <rect x={x - 42} y={y + h / 2 + 24} width={84} height={10} rx={5} {...INK} fill={C.inkSoft} />
        </>
      )}
    </g>
  );
}

/** Low-profile keyboard in perspective. */
export function Keyboard({ x, y, w = 170 }: { x: number; y: number; w?: number }) {
  const h = w * 0.3;
  return (
    <g>
      <path d={`M${x} ${y} l${w} -10 l0 ${h} l${-w} 10 Z`} {...INK} fill={C.paper} />
      {Array.from({ length: 4 }).map((_, r) => (
        <line
          key={r}
          x1={x + 10}
          y1={y + 9 + r * (h / 5)}
          x2={x + w - 10}
          y2={y - 1 + r * (h / 5)}
          stroke={C.inkSoft}
          strokeWidth={2}
          opacity={0.35}
        />
      ))}
    </g>
  );
}

/** Mouse. */
export function Mouse({ x, y }: { x: number; y: number }) {
  return <ellipse cx={x} cy={y} rx={15} ry={10} {...INK_THIN} fill={C.paper} />;
}

/** A potted plant: broad elegant leaves, matte pot. */
export function PottedPlant({ x, y, scale = 1 }: { x: number; y: number; scale?: number }) {
  const leaves = [
    { r: -46, l: 128 },
    { r: -22, l: 158 },
    { r: 0, l: 176 },
    { r: 22, l: 156 },
    { r: 46, l: 126 },
    { r: -66, l: 96 },
    { r: 66, l: 94 },
  ];
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      {/* leaves rise from the pot rim */}
      {leaves.map((lf, i) => (
        <g key={i} transform={`rotate(${lf.r} 0 -46)`}>
          <path
            d={`M0 -46 q-26 ${-lf.l * 0.5} 0 ${-lf.l} q26 ${lf.l * 0.5} 0 ${lf.l} Z`}
            {...INK_THIN} fill={i % 2 ? C.leaf : C.leafLight}
          />
          <line x1={0} y1={-46} x2={0} y2={-46 - lf.l} stroke={C.leafDark} strokeWidth={1.8} opacity={0.6} />
        </g>
      ))}
      {/* pot */}
      <path d="M-44 -46 l8 76 q0 10 10 10 l52 0 q10 0 10 -10 l8 -76 Z" {...INK} fill={C.ivoryWarm} />
      <rect x={-48} y={-54} width={96} height={16} rx={6} {...INK} fill={C.ivory} />
      <path d="M-30 -30 l5 54" stroke={C.shadow} strokeWidth={4} opacity={0.6} strokeLinecap="round" />
    </g>
  );
}

/** Stethoscope resting on a surface. */
export function Stethoscope({ x, y, scale = 1 }: { x: number; y: number; scale?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      <path d="M-34 0 q-14 -30 6 -44 q22 -14 40 4 q16 16 2 34" stroke={C.tealDeep} strokeWidth={5} fill="none" strokeLinecap="round" />
      <circle cx={16} cy={-2} r={11} {...INK_THIN} fill={C.mint} />
      <circle cx={-36} cy={2} r={5} fill={C.inkSoft} />
    </g>
  );
}

/** A mug with the clinic mark. */
export function Mug({ x, y }: { x: number; y: number }) {
  return (
    <g>
      <path d={`M${x - 18} ${y - 30} l4 30 q1 8 9 8 l14 0 q8 0 9 -8 l4 -30 Z`} {...INK} fill={C.paper} />
      <path d={`M${x + 20} ${y - 22} q14 2 12 12 q-2 8 -13 8`} {...INK} />
      <circle cx={x} cy={y - 16} r={7} fill={C.mint} opacity={0.9} />
    </g>
  );
}

/** Pen cup. */
export function PenCup({ x, y }: { x: number; y: number }) {
  return (
    <g>
      {[-7, 0, 7].map((o, i) => (
        <line
          key={i}
          x1={x + o}
          y1={y - 12}
          x2={x + o * 1.8}
          y2={y - 42}
          stroke={[C.teal, C.ink, C.timber][i]}
          strokeWidth={4}
          strokeLinecap="round"
        />
      ))}
      <path d={`M${x - 16} ${y - 14} l3 30 q0 6 7 6 l12 0 q7 0 7 -6 l3 -30 Z`} {...INK_THIN} fill={C.inkSoft} />
    </g>
  );
}
