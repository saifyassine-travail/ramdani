"use client";

import { HeartPulse, ArrowLeft } from "lucide-react";
import { FEATURES } from "@/lib/features";

export default function Footer({ onBack }: { onBack: () => void }) {
  return (
    <footer className="bg-navy-deep text-clinic-100">
      <div className="mx-auto max-w-6xl px-6 py-16">
        <div className="grid gap-10 md:grid-cols-[1.4fr_1fr_1fr]">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-teal-400 to-clinic-500 text-white">
                <HeartPulse className="h-5 w-5" />
              </span>
              <span className="leading-none">
                <span className="block font-display text-lg font-bold text-white">MediAssist</span>
                <span className="block text-[10px] font-semibold uppercase tracking-[0.25em] text-clinic-300">
                  Medical Pro
                </span>
              </span>
            </div>
            <p className="mt-4 max-w-sm text-sm text-clinic-200/70">
              La plateforme de gestion de cabinet médical : dossiers patients, rendez-vous,
              consultations, médicaments et analyses — réunis dans une interface claire et sécurisée.
            </p>
            <button
              onClick={onBack}
              className="focus-ring mt-6 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-white/10"
            >
              <ArrowLeft className="h-4 w-4" />
              Revenir au cabinet
            </button>
          </div>

          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wider text-clinic-300">Modules</h4>
            <ul className="mt-4 space-y-2 text-sm">
              {FEATURES.slice(0, 5).map((f) => (
                <li key={f.id} className="text-clinic-200/70">
                  {f.label}
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wider text-clinic-300">
              &nbsp;
            </h4>
            <ul className="mt-4 space-y-2 text-sm">
              {FEATURES.slice(5).map((f) => (
                <li key={f.id} className="text-clinic-200/70">
                  {f.label}
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="mt-12 flex flex-col items-start justify-between gap-3 border-t border-white/10 pt-6 text-xs text-clinic-300 sm:flex-row sm:items-center">
          <p>© {new Date().getFullYear()} MediAssist — Projet de démonstration.</p>
          <p className="text-clinic-300/80">
            Vitrine interactive · Données fictives, aucune donnée patient réelle.
          </p>
        </div>
      </div>
    </footer>
  );
}
