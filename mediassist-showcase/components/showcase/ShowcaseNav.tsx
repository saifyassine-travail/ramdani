"use client";

import { useEffect, useState } from "react";
import { HeartPulse, ArrowLeft, Menu, X } from "lucide-react";
import { FEATURES } from "@/lib/features";

const NAV_LINKS = [
  { id: "apercu", label: "Aperçu" },
  { id: "fonctionnalites", label: "Fonctionnalités" },
  { id: "automatisation", label: "Automatisation" },
  { id: "security", label: "Sécurité" },
  { id: "presentation", label: "Projet" },
];

export default function ShowcaseNav({
  onBack,
  scrollContainer,
}: {
  onBack: () => void;
  scrollContainer: React.RefObject<HTMLDivElement | null>;
}) {
  const [progress, setProgress] = useState(0);
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    const el = scrollContainer.current;
    if (!el) return;
    const onScroll = () => {
      const max = el.scrollHeight - el.clientHeight;
      setProgress(max > 0 ? (el.scrollTop / max) * 100 : 0);
      setScrolled(el.scrollTop > 40);
    };
    onScroll();
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [scrollContainer]);

  const go = (id: string) => {
    setMenuOpen(false);
    const el = scrollContainer.current?.querySelector(`#${id}`);
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <header
      className={`sticky top-0 z-50 transition-colors duration-300 ${
        scrolled ? "glass shadow-soft" : "bg-transparent"
      }`}
    >
      {/* scroll progress */}
      <div
        className="absolute inset-x-0 top-0 h-[3px] origin-left bg-gradient-to-r from-clinic-500 to-teal-500"
        style={{ transform: `scaleX(${progress / 100})` }}
      />

      <nav className="mx-auto flex max-w-6xl items-center justify-between px-5 py-3">
        <button
          onClick={() => go("apercu")}
          className="focus-ring flex items-center gap-2.5 rounded-lg"
          aria-label="MediAssist — aller à l'aperçu"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-teal-400 to-clinic-500 text-white shadow-soft">
            <HeartPulse className="h-5 w-5" />
          </span>
          <span className="text-left leading-none">
            <span className="block font-display text-base font-bold text-navy">MediAssist</span>
            <span className="block text-[10px] font-semibold uppercase tracking-[0.25em] text-clinic-500">
              Medical Pro
            </span>
          </span>
        </button>

        <div className="hidden items-center gap-1 lg:flex">
          {NAV_LINKS.map((l) => (
            <button
              key={l.id}
              onClick={() => go(l.id)}
              className="focus-ring rounded-lg px-3 py-2 text-sm font-medium text-slate-600 transition-colors hover:text-navy"
            >
              {l.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={onBack}
            className="focus-ring hidden items-center gap-2 rounded-full border border-clinic-200 bg-white/70 px-4 py-2 text-sm font-semibold text-clinic-700 transition-colors hover:bg-white sm:inline-flex"
          >
            <ArrowLeft className="h-4 w-4" />
            Retour au cabinet
          </button>
          <button
            onClick={() => setMenuOpen((v) => !v)}
            aria-label={menuOpen ? "Fermer le menu" : "Ouvrir le menu"}
            aria-expanded={menuOpen}
            className="focus-ring flex h-10 w-10 items-center justify-center rounded-lg text-navy lg:hidden"
          >
            {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </nav>

      {/* mobile menu */}
      {menuOpen && (
        <div className="glass border-t border-black/5 lg:hidden">
          <div className="mx-auto flex max-w-6xl flex-col px-5 py-3">
            {NAV_LINKS.map((l) => (
              <button
                key={l.id}
                onClick={() => go(l.id)}
                className="focus-ring rounded-lg px-3 py-3 text-left text-sm font-medium text-slate-700"
              >
                {l.label}
              </button>
            ))}
            <div className="my-2 h-px bg-black/5" />
            <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Modules
            </p>
            <div className="flex flex-wrap gap-2 px-1 pb-2">
              {FEATURES.map((f) => (
                <button
                  key={f.id}
                  onClick={() => go(f.id)}
                  className="focus-ring rounded-full bg-clinic-50 px-3 py-1.5 text-xs font-medium text-clinic-700"
                >
                  {f.label}
                </button>
              ))}
            </div>
            <button
              onClick={onBack}
              className="focus-ring mt-2 inline-flex items-center justify-center gap-2 rounded-full bg-navy px-4 py-3 text-sm font-semibold text-white"
            >
              <ArrowLeft className="h-4 w-4" />
              Retour au cabinet
            </button>
          </div>
        </div>
      )}
    </header>
  );
}
