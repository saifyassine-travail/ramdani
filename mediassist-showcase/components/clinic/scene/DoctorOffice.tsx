"use client";

import { C, INK, INK_THIN } from "../palette";
import { FLOOR_Y } from "@/lib/stage";
import { Keyboard, Monitor, Mouse, Mug, PenCup, PottedPlant, Stethoscope } from "./props";

/** The physician, seated, three-quarter view, hand to chin. */
function Doctor() {
  return (
    <g id="doctor">
      {/* executive chair back */}
      <path d="M1938 452 q74 0 74 74 l0 122 q0 22 -24 22 l-100 0 l0 -218 Z" {...INK} fill={C.inkSoft} />
      <path d="M1952 470 q52 2 52 54 l0 100 l-52 0 Z" fill={C.ink} opacity={0.35} />

      {/* white coat torso */}
      <path
        d="M1812 718 q-8 -98 28 -126 q26 -20 60 -20 q34 0 60 20 q36 28 28 126 Z"
        {...INK} fill={C.coat}
      />
      {/* lapels */}
      <path d="M1872 574 l28 36 l28 -36" {...INK_THIN} fill={C.glass} opacity={0.5} />
      <path d="M1872 574 l28 36 l-14 108" {...INK_THIN} />
      <path d="M1928 574 l-28 36 l14 108" {...INK_THIN} />
      {/* shirt + tie hint */}
      <path d="M1886 586 l14 20 l14 -20 l-6 -14 l-16 0 Z" fill={C.scrub} />

      {/* stethoscope around the neck */}
      <path d="M1872 566 q-18 54 -6 96" stroke={C.tealDeep} strokeWidth={5.5} fill="none" strokeLinecap="round" />
      <path d="M1928 566 q18 54 6 96" stroke={C.tealDeep} strokeWidth={5.5} fill="none" strokeLinecap="round" />
      <circle cx={1934} cy={668} r={11} {...INK_THIN} fill={C.mint} />

      {/* left arm resting on the desk */}
      <path d="M1836 600 q-34 44 -18 84 q8 18 30 18" stroke={C.coat} strokeWidth={28} fill="none" strokeLinecap="round" />
      <path d="M1836 600 q-34 44 -18 84 q8 18 30 18" {...INK_THIN} />
      <ellipse cx={1854} cy={706} rx={16} ry={11} {...INK_THIN} fill={C.skin} />

      {/* right arm folded up, hand to chin */}
      <path d="M1948 606 q26 40 2 62 q-12 11 -26 4" stroke={C.coat} strokeWidth={28} fill="none" strokeLinecap="round" />
      <path d="M1948 606 q26 40 2 62 q-12 11 -26 4" {...INK_THIN} />
      <ellipse cx={1918} cy={660} rx={15} ry={12} {...INK_THIN} fill={C.skin} />

      {/* neck + head */}
      <rect x={1888} y={520} width={26} height={28} rx={10} fill={C.skinShade} />
      <ellipse cx={1901} cy={486} rx={41} ry={45} {...INK} fill={C.skin} />
      {/* hair */}
      <path d="M1860 478 q4 -50 41 -50 q37 0 41 50 q-14 -28 -41 -28 q-27 0 -41 28 Z" {...INK_THIN} fill={C.hair} />
      {/* beard */}
      <path d="M1872 498 q6 40 29 40 q23 0 29 -40 q-10 22 -29 22 q-19 0 -29 -22 Z" {...INK_THIN} fill={C.hair} opacity={0.9} />
      {/* glasses */}
      <circle cx={1884} cy={488} r={14} {...INK_THIN} fill={C.glass} opacity={0.55} />
      <circle cx={1920} cy={488} r={14} {...INK_THIN} fill={C.glass} opacity={0.55} />
      <line x1={1898} y1={488} x2={1906} y2={488} {...INK_THIN} />
      {/* brows */}
      <path d="M1874 470 q10 -6 20 -2" {...INK_THIN} />
      <path d="M1910 468 q10 -4 20 2" {...INK_THIN} />
    </g>
  );
}

/** A visitor armchair, seen from behind. */
function VisitorChair({ x, flip = false }: { x: number; flip?: boolean }) {
  return (
    <g transform={flip ? `translate(${2 * x},0) scale(-1,1)` : undefined}>
      {/* seat */}
      <path d={`M${x - 74} 790 q0 -34 32 -36 l84 0 q32 2 32 36 l0 34 l-148 0 Z`} {...INK} fill={C.scrub} />
      {/* back */}
      <path d={`M${x - 70} 790 q-14 -112 12 -128 q58 -16 116 0 q26 16 12 128 Z`} {...INK} fill={C.scrub} />
      <path d={`M${x - 58} 672 q58 -12 116 0`} {...INK_THIN} />
      {/* shading */}
      <path d={`M${x + 20} 668 q30 14 18 122 l-18 0 Z`} fill={C.scrubDark} opacity={0.45} />
      {/* legs */}
      <line x1={x - 56} y1={824} x2={x - 62} y2={872} {...INK} />
      <line x1={x + 56} y1={824} x2={x + 62} y2={872} {...INK} />
    </g>
  );
}

/** Examination couch glimpsed at the back of the room. */
function ExamCouch({ x, y }: { x: number; y: number }) {
  return (
    <g opacity={0.95}>
      <rect x={x} y={y} width={200} height={34} rx={12} {...INK} fill={C.scrub} />
      <path d={`M${x + 150} ${y} q50 -4 50 18`} {...INK_THIN} fill={C.scrub} />
      <rect x={x + 10} y={y + 34} width={11} height={52} fill={C.inkSoft} />
      <rect x={x + 178} y={y + 34} width={11} height={52} fill={C.inkSoft} />
      <rect x={x + 16} y={y - 8} width={168} height={9} rx={4} {...INK_THIN} fill={C.paper} />
    </g>
  );
}

/**
 * Layer 3b — the doctor's office: timber desk, physician, seating and
 * equipment. Screens are DOM overlays anchored on top of the monitor shells.
 */
export default function DoctorOffice() {
  return (
    <g id="layer-doctor">
      {/* examination couch behind the glass, far left of the zone */}
      <ExamCouch x={1408} y={664} />

      {/* low credenza under the window */}
      <g>
        <rect x={2032} y={620} width={330} height={FLOOR_Y - 620} {...INK} fill={C.timberLight} />
        <rect x={2032} y={606} width={330} height={18} rx={5} {...INK} fill={C.timber} />
        <line x1={2198} y1={624} x2={2198} y2={FLOOR_Y} {...INK_THIN} />
        <rect x={2096} y={686} width={48} height={7} rx={3} fill={C.ivory} opacity={0.6} />
        <rect x={2252} y={686} width={48} height={7} rx={3} fill={C.ivory} opacity={0.6} />
      </g>

      <Doctor />

      {/* desktop equipment — placed before the desk front so they sit on it */}
      <Monitor x={1724} y={608} w={256} h={168} />
      <Keyboard x={1636} y={726} w={186} />
      <Mouse x={1868} y={722} />
      <PenCup x={1554} y={706} />
      <Mug x={2004} y={716} />
      <Stethoscope x={1962} y={714} scale={0.9} />
      {/* a couple of books */}
      <g>
        <rect x={1510} y={690} width={92} height={13} rx={3} {...INK_THIN} fill={C.teal} />
        <rect x={1516} y={678} width={82} height={12} rx={3} {...INK_THIN} fill={C.timberPale} />
      </g>

      {/* ================= the timber desk ================= */}
      <g>
        {/* worktop */}
        <path d="M1442 742 l612 -34 q30 -2 30 24 l0 10 l-642 36 Z" {...INK} fill={C.timber} />
        <path d="M1442 742 l612 -34 q30 -2 30 24 l-642 36 Z" fill={C.timberLight} />
        {/* front panel */}
        <path d={`M1442 ${742 + 36} l642 -36 l0 118 q0 16 -18 16 l-606 0 q-18 0 -18 -16 Z`} {...INK} fill={C.timber} />
        {/* drawer unit on the right */}
        <g>
          <rect x={1950} y={766} width={120} height={104} rx={6} {...INK_THIN} fill={C.timberLight} />
          {[0, 1].map((i) => (
            <g key={i}>
              <rect x={1960} y={776 + i * 44} width={100} height={34} rx={4} {...INK_THIN} fill={C.timberPale} />
              <rect x={1994} y={790 + i * 44} width={32} height={6} rx={3} fill={C.inkSoft} />
            </g>
          ))}
        </g>
        {/* left leg panel */}
        <path d="M1452 790 l0 92 l20 0 l0 -94 Z" fill={C.timber} opacity={0.6} />
      </g>

      {/* visitor seating in front of the desk */}
      <VisitorChair x={1560} />
      <VisitorChair x={1760} />

      {/* rug under the seating */}
      <ellipse cx={1690} cy={898} rx={330} ry={62} fill={C.mintPale} opacity={0.75} />
      <ellipse cx={1690} cy={898} rx={330} ry={62} fill="none" stroke={C.mint} strokeWidth={4} />

      {/* planting */}
      <PottedPlant x={2300} y={FLOOR_Y + 112} scale={1.05} />
    </g>
  );
}
