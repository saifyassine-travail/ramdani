"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";
import {
  CalendarClock, ScanLine, Sparkles, X, ArrowRight, Check,
  Users, BellRing, Stethoscope, FolderOpen, FileText,
} from "lucide-react";
import type { HotspotId } from "@/lib/store";

const ease = [0.16, 1, 0.3, 1] as const;

const META: Record<HotspotId, { icon: typeof CalendarClock; eyebrow: string; title: string; body: string; anchor: string }> = {
  rendezvous: {
    icon: CalendarClock,
    eyebrow: "Rendez-vous",
    title: "Une journée qui s'organise toute seule",
    body: "Créez, déplacez et reportez un rendez-vous en quelques gestes. L'agenda et le tableau de bord restent synchronisés.",
    anchor: "appointments",
  },
  ocr: {
    icon: ScanLine,
    eyebrow: "OCR de la CIN",
    title: "La carte d'identité devient une fiche patient",
    body: "L'OCR lit la CIN et pré-remplit l'état civil. Le praticien vérifie, corrige si besoin, puis valide.",
    anchor: "cin-ocr",
  },
  ia: {
    icon: Sparkles,
    eyebrow: "IA médicale",
    title: "L'essentiel du dossier, en un coup d'œil",
    body: "Une synthèse des antécédents et traitements en cours, pour lire un dossier riche en quelques secondes.",
    anchor: "ai-summary",
  },
  patients: {
    icon: Users,
    eyebrow: "Enregistrement des patients",
    title: "L'accueil crée la fiche en quelques secondes",
    body: "Le secrétariat enregistre le patient, vérifie ses informations et l'oriente vers la bonne consultation.",
    anchor: "patients",
  },
  planning: {
    icon: BellRing,
    eyebrow: "Planning & rappels",
    title: "Des rappels qui réduisent les absences",
    body: "Rappels de la veille par SMS ou WhatsApp, confirmations et replanification en un geste.",
    anchor: "whatsapp",
  },
  consultation: {
    icon: Stethoscope,
    eyebrow: "Consultation",
    title: "De l'examen à la conduite à tenir",
    body: "Constantes, motif, examen clinique et conclusion réunis dans un même écran de consultation.",
    anchor: "consultations",
  },
  dossiers: {
    icon: FolderOpen,
    eyebrow: "Dossiers médicaux",
    title: "Tout l'historique du patient, structuré",
    body: "Antécédents, consultations passées, documents et prescriptions accessibles instantanément.",
    anchor: "patients",
  },
  ordonnances: {
    icon: FileText,
    eyebrow: "Ordonnances",
    title: "Prescrire et imprimer sans friction",
    body: "Ordonnances, certificats et lettres générés depuis la consultation, prêts à imprimer.",
    anchor: "consultations",
  },
};

/* ------------------------------------------------------------------ */
/*  Demo 1 — appointment scheduling                                    */
/* ------------------------------------------------------------------ */
const DAYS = ["L", "M", "M", "J", "V", "S"];
const SLOTS = [
  { t: "09:00", n: "BENNANI Zineb", k: "Consultation", c: "#087f8c" },
  { t: "09:30", n: "EL AMRANI Nabil", k: "Contrôle", c: "#3f7fa6" },
  { t: "10:15", n: "SQALLI Meryem", k: "Consultation", c: "#087f8c" },
  { t: "11:00", n: "LAHLOU Hicham", k: "Suivi", c: "#6a8f7a" },
];

function CalendarDemo() {
  const [active, setActive] = useState(3);
  useEffect(() => {
    const id = setInterval(() => setActive((d) => (d === 3 ? 4 : 3)), 2600);
    return () => clearInterval(id);
  }, []);

  return (
    <div>
      <div className="mb-3 flex gap-1.5">
        {DAYS.map((d, i) => (
          <button
            key={i}
            onClick={() => setActive(i)}
            className={`focus-ring flex h-11 flex-1 flex-col items-center justify-center rounded-lg border text-[10px] transition-colors ${
              i === active
                ? "border-[#087f8c] bg-[#087f8c] text-white"
                : "border-black/8 bg-white text-slate-500 hover:border-[#087f8c]/40"
            }`}
          >
            <span className="opacity-70">{d}</span>
            <span className="text-[13px] font-semibold">{22 + i}</span>
          </button>
        ))}
      </div>
      <div className="space-y-1.5">
        {SLOTS.map((s, i) => (
          <motion.div
            key={`${active}-${s.t}`}
            initial={{ opacity: 0, x: -10 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.45, ease, delay: i * 0.07 }}
            className="flex items-center gap-2.5 rounded-lg border border-black/[0.06] bg-white px-2.5 py-2"
          >
            <span className="w-9 shrink-0 font-mono text-[11px] font-medium text-slate-500">{s.t}</span>
            <span className="h-6 w-[2px] rounded-full" style={{ background: s.c }} />
            <span className="flex-1 truncate text-[12px] font-medium text-[#15384b]">{s.n}</span>
            <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[9px] font-medium text-slate-500">
              {s.k}
            </span>
          </motion.div>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Demo 2 — CIN OCR extraction                                        */
/* ------------------------------------------------------------------ */
const FIELDS = [
  { k: "Nom", v: "BENALI" },
  { k: "Prénom", v: "Yasmine" },
  { k: "Date de naissance", v: "14/03/1991" },
  { k: "N° CIN", v: "AB123456" },
];

function OcrDemo() {
  const [step, setStep] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setStep((s) => (s >= FIELDS.length ? 0 : s + 1)), 900);
    return () => clearInterval(id);
  }, []);

  return (
    <div className="flex gap-3">
      {/* the scanned card (illustrative, not a real document) */}
      <div className="relative h-[104px] w-[150px] shrink-0 overflow-hidden rounded-lg border border-black/10 bg-gradient-to-br from-slate-100 to-slate-200">
        <div className="absolute left-2 top-2 h-[38px] w-[30px] rounded bg-slate-300" />
        <div className="absolute left-[42px] top-3 space-y-[5px]">
          {[34, 26, 30].map((w, i) => (
            <div key={i} className="h-[4px] rounded-full bg-slate-400/70" style={{ width: w }} />
          ))}
        </div>
        <div className="absolute bottom-2 left-2 right-2 space-y-[5px]">
          {[70, 52].map((w, i) => (
            <div key={i} className="h-[4px] rounded-full bg-slate-400/50" style={{ width: `${w}%` }} />
          ))}
        </div>
        {/* scanning sweep */}
        <motion.div
          aria-hidden
          initial={{ y: -20 }}
          animate={{ y: 110 }}
          transition={{ duration: 1.8, repeat: Infinity, ease: "linear" }}
          className="absolute inset-x-0 h-6"
          style={{
            background: "linear-gradient(to bottom, rgba(47,214,195,0), rgba(47,214,195,0.45), rgba(47,214,195,0))",
          }}
        />
        <div className="absolute inset-0 rounded-lg ring-1 ring-inset ring-[#2fd6c3]/40" />
        {/* corner brackets */}
        {[
          "left-1 top-1 border-l border-t",
          "right-1 top-1 border-r border-t",
          "left-1 bottom-1 border-l border-b",
          "right-1 bottom-1 border-r border-b",
        ].map((c) => (
          <span key={c} className={`absolute h-3 w-3 border-[#2fd6c3] ${c}`} />
        ))}
      </div>

      {/* recognised fields */}
      <div className="flex-1 space-y-1.5">
        {FIELDS.map((f, i) => {
          const on = i < step;
          return (
            <div
              key={f.k}
              className={`flex items-center gap-2 rounded-md border px-2 py-1.5 transition-colors duration-300 ${
                on ? "border-[#087f8c]/30 bg-[#087f8c]/[0.06]" : "border-black/[0.06] bg-white"
              }`}
            >
              <span
                className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full transition-colors ${
                  on ? "bg-[#087f8c] text-white" : "bg-slate-200"
                }`}
              >
                {on && <Check className="h-2 w-2" strokeWidth={4} />}
              </span>
              <span className="w-[86px] shrink-0 text-[9px] uppercase tracking-wide text-slate-400">
                {f.k}
              </span>
              <span
                className={`truncate font-mono text-[11px] font-medium transition-colors ${
                  on ? "text-[#15384b]" : "text-transparent"
                }`}
                style={!on ? { background: "linear-gradient(90deg,#e8edef,#e8edef)", borderRadius: 3 } : undefined}
              >
                {f.v}
              </span>
            </div>
          );
        })}
        <p className="pt-0.5 text-[9px] text-slate-400">Données d'exemple — vérification humaine requise.</p>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Demo 3 — AI record summary                                         */
/* ------------------------------------------------------------------ */
const SUMMARY = [
  "Patiente de 34 ans, suivie pour asthme léger intermittent.",
  "Traitement en cours : bronchodilatateur à la demande.",
  "Dernière consultation : 12/09 — contrôle satisfaisant, TA 118/76.",
  "Point d'attention : rappel vaccinal à programmer.",
];

function AiDemo() {
  const [n, setN] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setN((v) => (v >= SUMMARY.length ? 0 : v + 1)), 1100);
    return () => clearInterval(id);
  }, []);

  return (
    <div className="rounded-lg border border-black/[0.06] bg-white p-3">
      <div className="mb-2.5 flex items-center gap-2 border-b border-black/[0.05] pb-2">
        <span className="flex h-5 items-center gap-1 rounded-full bg-[#087f8c]/10 px-2 text-[9px] font-semibold uppercase tracking-wider text-[#087f8c]">
          <Sparkles className="h-2.5 w-2.5" />
          Synthèse IA
        </span>
        <span className="text-[10px] text-slate-400">Dossier fictif · démonstration</span>
      </div>
      <div className="space-y-2">
        {SUMMARY.map((line, i) => (
          <div key={i} className="flex gap-2">
            <span className="mt-[6px] h-1 w-1 shrink-0 rounded-full bg-[#2fd6c3]" />
            {i < n ? (
              <motion.p
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.4, ease }}
                className="text-[11.5px] leading-relaxed text-slate-600"
              >
                {line}
              </motion.p>
            ) : (
              <span className="mt-[5px] h-2 flex-1 rounded-full bg-slate-100" />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Generic preview for the remaining modules                          */
/* ------------------------------------------------------------------ */
const GENERIC: Partial<Record<HotspotId, string[]>> = {
  patients: ["Identité vérifiée", "Couverture / mutuelle", "Motif de visite", "Orientation"],
  planning: ["Rappel J-1 envoyé", "Confirmation reçue", "Créneau libéré", "Replanifié"],
  consultation: ["Constantes relevées", "Examen clinique", "Diagnostic", "Conduite à tenir"],
  dossiers: ["Antécédents", "Consultations", "Documents", "Prescriptions"],
  ordonnances: ["Médicament sélectionné", "Posologie", "Durée", "Prêt à imprimer"],
};

function GenericDemo({ id }: { id: HotspotId }) {
  const items = GENERIC[id] ?? [];
  return (
    <div className="space-y-1.5">
      {items.map((label, i) => (
        <motion.div
          key={label}
          initial={{ opacity: 0, x: -8 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.4, ease, delay: i * 0.08 }}
          className="flex items-center gap-2.5 rounded-lg border border-black/[0.06] bg-white px-3 py-2"
        >
          <span className="flex h-4 w-4 items-center justify-center rounded-full bg-[#0D9488] text-white">
            <Check className="h-2.5 w-2.5" strokeWidth={4} />
          </span>
          <span className="text-[12px] font-medium text-[#14283C]">{label}</span>
        </motion.div>
      ))}
      <p className="pt-0.5 text-[9px] text-slate-400">Parcours d'exemple — données fictives.</p>
    </div>
  );
}

/* ------------------------------------------------------------------ */

export default function FeaturePanel({
  hotspot,
  onClose,
  onOpenFeature,
}: {
  hotspot: HotspotId | null;
  onClose: () => void;
  onOpenFeature: (anchor: string) => void;
}) {
  useEffect(() => {
    if (!hotspot) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [hotspot, onClose]);

  const meta = hotspot ? META[hotspot] : null;
  const Icon = meta?.icon;

  return (
    <AnimatePresence>
      {hotspot && meta && Icon && (
        <motion.aside
          key={hotspot}
          initial={{ opacity: 0, y: 24, scale: 0.985 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 16, scale: 0.99 }}
          transition={{ duration: 0.5, ease }}
          role="dialog"
          aria-label={meta.title}
          className="pointer-events-auto absolute bottom-24 left-1/2 z-40 w-[min(25rem,calc(100vw-2rem))] -translate-x-1/2 overflow-hidden rounded-xl border border-white/70 bg-[#F8F6F1]/97 shadow-[0_24px_70px_-20px_rgba(20,40,60,0.45)] backdrop-blur-xl sm:bottom-10 sm:left-auto sm:right-8 sm:translate-x-0"
        >
          {/* teal precision rule */}
          <span className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-[#087f8c] via-[#2fd6c3] to-transparent" />

          <div className="flex items-start gap-3 px-5 pb-3 pt-4">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#15384b] text-[#2fd6c3]">
              <Icon className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[9px] font-semibold uppercase tracking-[0.2em] text-[#087f8c]">
                {meta.eyebrow}
              </p>
              <h3 className="mt-0.5 font-display text-[15px] font-bold leading-snug text-[#15384b]">
                {meta.title}
              </h3>
            </div>
            <button
              onClick={onClose}
              aria-label="Fermer"
              className="focus-ring -mr-1 -mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-black/5 hover:text-[#15384b]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <p className="px-5 pb-3 text-[12px] leading-relaxed text-slate-600">{meta.body}</p>

          <div className="px-5 pb-4">
            {hotspot === "rendezvous" && <CalendarDemo />}
            {hotspot === "ocr" && <OcrDemo />}
            {hotspot === "ia" && <AiDemo />}
            {!["rendezvous", "ocr", "ia"].includes(hotspot) && <GenericDemo id={hotspot} />}
          </div>

          <button
            onClick={() => onOpenFeature(meta.anchor)}
            className="focus-ring group flex w-full items-center justify-between border-t border-black/[0.07] bg-white/60 px-5 py-3 text-[12px] font-semibold text-[#15384b] transition-colors hover:bg-white"
          >
            Voir dans MediAssist
            <ArrowRight className="h-3.5 w-3.5 text-[#087f8c] transition-transform group-hover:translate-x-0.5" />
          </button>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
