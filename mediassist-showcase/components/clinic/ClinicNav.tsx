"use client";

import { motion } from "framer-motion";
import { ArrowRight, ChevronLeft, ChevronRight, MousePointer2 } from "lucide-react";
import type { ZoneId } from "@/lib/stage";

const ease = [0.16, 1, 0.3, 1] as const;

function Logo() {
  return (
    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0D9488]">
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 12h4l2-5 3 10 2-5h5" />
      </svg>
    </span>
  );
}

/** Top navigation bar. */
export function ClinicHeader({
  onOpenApp,
  dimmed,
}: {
  onOpenApp: (anchor?: string) => void;
  dimmed: boolean;
}) {
  const links: { label: string; anchor: string }[] = [
    { label: "Fonctionnalités", anchor: "fonctionnalites" },
    { label: "Technologie", anchor: "automatisation" },
    { label: "À propos", anchor: "presentation" },
  ];
  return (
    <motion.header
      initial={{ opacity: 0, y: -14 }}
      animate={{ opacity: dimmed ? 0 : 1, y: 0 }}
      transition={{ duration: 0.7, ease, delay: 0.1 }}
      className="pointer-events-none absolute inset-x-0 top-0 z-30 px-4 pt-4 sm:px-6 sm:pt-5"
    >
      <nav className="pointer-events-auto mx-auto flex max-w-6xl items-center justify-between rounded-full border border-white/70 bg-white/85 px-3 py-2 shadow-[0_8px_30px_-14px_rgba(20,40,60,.45)] backdrop-blur-xl sm:px-4">
        <button
          onClick={() => onOpenApp()}
          className="focus-ring flex items-center gap-2.5 rounded-full pr-2"
          aria-label="MediAssist — explorer l'application"
        >
          <Logo />
          <span className="font-display text-[15px] font-extrabold tracking-tight text-[#14283C]">
            MediAssist
          </span>
        </button>

        <div className="hidden items-center gap-1 md:flex">
          {links.map((l) => (
            <button
              key={l.anchor}
              onClick={() => onOpenApp(l.anchor)}
              className="focus-ring rounded-full px-3.5 py-2 text-[13px] font-medium text-[#14283C]/65 transition-colors hover:bg-[#14283C]/5 hover:text-[#14283C]"
            >
              {l.label}
            </button>
          ))}
        </div>

        <button
          onClick={() => onOpenApp()}
          className="focus-ring inline-flex items-center gap-1.5 rounded-full bg-[#0D9488] px-4 py-2 text-[13px] font-semibold text-white transition-colors hover:bg-[#0B6F6A]"
        >
          Explorer l'application
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </nav>
    </motion.header>
  );
}

/**
 * Zone navigation: the arrow controls that move the virtual camera between
 * reception and the consulting room, plus the breadcrumb and the hint.
 */
export function ZoneNav({
  zone,
  onZone,
  visible,
}: {
  zone: ZoneId;
  onZone: (z: ZoneId) => void;
  visible: boolean;
}) {
  const steps: { id: ZoneId; label: string }[] = [
    { id: "accueil", label: "Accueil" },
    { id: "overview", label: "Vue d'ensemble" },
    { id: "medecin", label: "Espace médecin" },
  ];

  return (
    <motion.div
      initial={false}
      animate={{ opacity: visible ? 1 : 0 }}
      transition={{ duration: 0.4 }}
      className="pointer-events-none absolute inset-x-0 bottom-0 z-30 px-4 pb-5 sm:px-6 sm:pb-7"
      style={{ pointerEvents: visible ? undefined : "none" }}
    >
      {/* side arrows */}
      <button
        onClick={() => onZone("accueil")}
        aria-label="Aller à l'accueil"
        disabled={zone === "accueil"}
        className="focus-ring pointer-events-auto absolute left-4 top-1/2 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-white/70 bg-white/90 text-[#14283C] shadow-lg backdrop-blur transition hover:bg-white disabled:pointer-events-none disabled:opacity-0 sm:flex"
        style={{ bottom: "auto", top: "-38vh" }}
      >
        <ChevronLeft className="h-5 w-5" />
      </button>
      <button
        onClick={() => onZone("medecin")}
        aria-label="Aller à l'espace médecin"
        disabled={zone === "medecin"}
        className="focus-ring pointer-events-auto absolute right-4 hidden h-11 w-11 items-center justify-center rounded-full border border-white/70 bg-white/90 text-[#14283C] shadow-lg backdrop-blur transition hover:bg-white disabled:pointer-events-none disabled:opacity-0 sm:flex"
        style={{ top: "-38vh" }}
      >
        <ChevronRight className="h-5 w-5" />
      </button>

      <div className="mx-auto flex max-w-6xl flex-col items-center gap-2.5 sm:flex-row sm:justify-between">
        {/* breadcrumb */}
        <div className="pointer-events-auto flex items-center gap-1 rounded-full border border-white/70 bg-white/88 p-1 shadow-[0_8px_26px_-14px_rgba(20,40,60,.5)] backdrop-blur-xl">
          {steps.map((s) => (
            <button
              key={s.id}
              onClick={() => onZone(s.id)}
              aria-current={zone === s.id}
              className={`focus-ring rounded-full px-3.5 py-1.5 text-[12.5px] font-semibold transition-colors ${
                zone === s.id ? "bg-[#0D9488] text-white" : "text-[#14283C]/70 hover:bg-[#14283C]/5"
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        {/* hint */}
        <div className="pointer-events-none hidden items-center gap-2 rounded-full border border-white/70 bg-white/85 px-3.5 py-2 shadow-sm backdrop-blur-xl sm:flex">
          <MousePointer2 className="h-3.5 w-3.5 text-[#0D9488]" />
          <span className="text-[11.5px] leading-tight text-[#14283C]/70">
            <span className="font-semibold text-[#14283C]">Naviguez dans le cabinet</span>
            <span className="mx-1.5 opacity-40">·</span>
            cliquez sur un repère pour l'explorer
          </span>
        </div>
      </div>
    </motion.div>
  );
}
