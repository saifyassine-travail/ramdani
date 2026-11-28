"use client";

import { C, INK, INK_THIN } from "../palette";
import { FLOOR_Y } from "@/lib/stage";
import { PottedPlant, Monitor, Keyboard } from "./props";

/** Seated receptionist in scrubs, three-quarter view, working at the desk. */
function Nurse() {
  return (
    <g id="nurse">
      {/* chair back peeking behind */}
      <rect x={236} y={508} width={88} height={120} rx={16} {...INK_THIN} fill={C.inkSoft} opacity={0.85} />

      {/* torso in scrubs */}
      <path
        d="M300 700 q-6 -92 26 -118 q24 -19 56 -19 q32 0 56 19 q32 26 26 118 Z"
        {...INK} fill={C.scrub}
      />
      {/* v-neck */}
      <path d="M358 566 l24 30 l24 -30" {...INK_THIN} fill={C.skin} />
      {/* shoulder shading */}
      <path d="M300 700 q-4 -62 14 -96 q-10 52 -6 96 Z" fill={C.scrubDark} opacity={0.5} />
      {/* name badge */}
      <rect x={408} y={600} width={22} height={15} rx={3} {...INK_THIN} fill={C.paper} />

      {/* arms reaching to the keyboard */}
      <path d="M322 596 q-28 46 -8 84 q8 14 26 14" stroke={C.scrub} strokeWidth={26} fill="none" strokeLinecap="round" />
      <path d="M322 596 q-28 46 -8 84 q8 14 26 14" {...INK_THIN} />
      <path d="M442 594 q28 46 10 84 q-8 14 -26 14" stroke={C.scrub} strokeWidth={26} fill="none" strokeLinecap="round" />
      <path d="M442 594 q28 46 10 84 q-8 14 -26 14" {...INK_THIN} />
      {/* hands */}
      <ellipse cx={348} cy={696} rx={15} ry={11} {...INK_THIN} fill={C.skin} />
      <ellipse cx={422} cy={696} rx={15} ry={11} {...INK_THIN} fill={C.skin} />

      {/* neck + head */}
      <rect x={370} y={528} width={26} height={26} rx={10} fill={C.skinShade} />
      <ellipse cx={383} cy={492} rx={40} ry={44} {...INK} fill={C.skin} />
      {/* hair: tied back bun */}
      <path d="M343 486 q2 -50 40 -50 q38 0 40 50 q-12 -26 -40 -26 q-28 0 -40 26 Z" {...INK_THIN} fill={C.hair} />
      <circle cx={428} cy={486} r={16} {...INK_THIN} fill={C.hair} />
      {/* features */}
      <path d="M369 492 q5 -5 10 0" {...INK_THIN} />
      <path d="M392 492 q5 -5 10 0" {...INK_THIN} />
      <path d="M377 512 q8 7 16 0" {...INK_THIN} />
    </g>
  );
}

/** Compact desktop printer. */
function Printer({ x, y }: { x: number; y: number }) {
  return (
    <g>
      <rect x={x} y={y} width={118} height={74} rx={9} {...INK} fill={C.paper} />
      <rect x={x + 12} y={y + 16} width={94} height={10} rx={5} {...INK_THIN} fill={C.glass} />
      <rect x={x + 18} y={y - 16} width={82} height={18} rx={4} {...INK_THIN} fill={C.paper} />
      <circle cx={x + 100} cy={y + 50} r={5} fill={C.teal} />
      <rect x={x + 14} y={y + 44} width={52} height={7} rx={3} {...INK_THIN} fill={C.ivoryWarm} />
    </g>
  );
}

/** Desk phone. */
function Phone({ x, y }: { x: number; y: number }) {
  return (
    <g>
      <rect x={x} y={y} width={56} height={34} rx={6} {...INK_THIN} fill={C.ink} />
      <rect x={x - 6} y={y - 12} width={68} height={16} rx={8} {...INK} fill={C.inkSoft} />
      {[0, 1, 2].map((r) =>
        [0, 1, 2].map((c) => (
          <rect key={`${r}-${c}`} x={x + 10 + c * 13} y={y + 8 + r * 7} width={8} height={4} rx={2} fill={C.ivory} opacity={0.75} />
        ))
      )}
    </g>
  );
}

/** Stack of patient folders. */
function Folders({ x, y }: { x: number; y: number }) {
  return (
    <g>
      {[C.mint, C.paper, C.timberPale].map((c, i) => (
        <rect key={i} x={x - i * 3} y={y - i * 9} width={84} height={11} rx={3} {...INK_THIN} fill={c} />
      ))}
      <rect x={x + 48} y={y - 30} width={26} height={12} rx={3} {...INK_THIN} fill={C.teal} />
    </g>
  );
}

/**
 * Layer 3a — the reception / accueil zone: curved desk, nurse, equipment.
 */
export default function Reception() {
  return (
    <g id="layer-reception">
      {/* back counter with cabinets */}
      <g>
        <rect x={120} y={612} width={330} height={FLOOR_Y - 612} {...INK} fill={C.ivoryWarm} />
        <rect x={120} y={600} width={330} height={18} rx={5} {...INK} fill={C.timberLight} />
        <line x1={285} y1={618} x2={285} y2={FLOOR_Y} {...INK_THIN} />
        <rect x={196} y={680} width={46} height={7} rx={3} fill={C.inkSoft} opacity={0.5} />
        <rect x={330} y={680} width={46} height={7} rx={3} fill={C.inkSoft} opacity={0.5} />
      </g>

      <Printer x={138} y={520} />
      <Folders x={330} y={588} />

      <Nurse />

      {/* reception monitor + keyboard (screen content is a DOM overlay) */}
      <Monitor x={575} y={500} w={182} h={126} />
      <Keyboard x={330} y={714} w={150} />
      <Phone x={676} y={686} />

      {/* ============ the curved reception desk (front piece) ============ */}
      <g>
        <path
          d={`M150 ${FLOOR_Y + 112} L150 700 q0 -26 28 -30 l560 -42 q34 -3 34 30 l0 ${FLOOR_Y - 548} Z`}
          {...INK} fill={C.paper}
        />
        {/* teal fascia band */}
        <path
          d={`M150 ${FLOOR_Y + 112} L150 ${FLOOR_Y + 40} l622 -46 l0 ${72} Z`}
          fill={C.teal}
          opacity={0.92}
        />
        {/* worktop */}
        <path d="M150 700 q0 -26 28 -30 l560 -42 q34 -3 34 30 l-622 46 Z" {...INK} fill={C.timberPale} />
        {/* brand lockup on the fascia */}
        <g transform="translate(300, 782)">
          <circle cx={0} cy={0} r={27} fill={C.paper} opacity={0.95} />
          <path d="M-15 1 h8 l4 -9 l5 16 l5 -10 h9" stroke={C.teal} strokeWidth={3.4} fill="none" strokeLinecap="round" strokeLinejoin="round" />
          <rect x={44} y={-16} width={168} height={15} rx={7} fill={C.paper} opacity={0.95} />
          <rect x={44} y={6} width={116} height={11} rx={5} fill={C.mint} opacity={0.9} />
        </g>
      </g>

      {/* planting */}
      <PottedPlant x={800} y={FLOOR_Y + 86} scale={1.15} />
      <PottedPlant x={92} y={FLOOR_Y + 70} scale={0.78} />

      {/* visitor stool */}
      <g>
        <ellipse cx={866} cy={690} rx={34} ry={13} {...INK_THIN} fill={C.scrub} />
        <line x1={866} y1={700} x2={866} y2={762} {...INK} />
        <path d="M842 772 h48" {...INK} />
      </g>
    </g>
  );
}
