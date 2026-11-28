"use client";

import { useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  ScanLine,
  Sparkles,
  MessageCircle,
  ShieldCheck,
  Activity,
  ChevronDown,
} from "lucide-react";
import { FEATURES } from "@/lib/features";
import FeatureSection from "./FeatureSection";
import ShowcaseNav from "./ShowcaseNav";
import Footer from "./Footer";
import BrowserFrame from "@/components/ui/BrowserFrame";
import Lightbox from "@/components/ui/Lightbox";

type Shot = { src: string; caption: string };
const ease = [0.16, 1, 0.3, 1] as const;

const HERO_STATS = [
  { k: "9", v: "modules métiers" },
  { k: "3", v: "rôles d'accès" },
  { k: "100%", v: "en français" },
];

const AUTOMATION = [
  {
    icon: ScanLine,
    title: "OCR de la CIN",
    desc: "La carte d'identité pré-remplit la fiche patient. Vérification humaine, saisie minimale.",
    color: "#0d9488",
  },
  {
    icon: Sparkles,
    title: "Résumé IA du dossier",
    desc: "Une synthèse des antécédents et traitements pour lire un dossier riche en un instant.",
    color: "#14b8a6",
  },
  {
    icon: MessageCircle,
    title: "Assistant WhatsApp",
    desc: "Rappels et confirmations de rendez-vous, là où les patients échangent au quotidien.",
    color: "#2b74bd",
  },
];

export default function Showcase({ onBack }: { onBack: () => void }) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [shot, setShot] = useState<Shot | null>(null);

  return (
    <div
      ref={scrollRef}
      className="scroll-elegant absolute inset-0 z-40 overflow-y-auto overflow-x-hidden bg-ivory text-navy"
    >
      <ShowcaseNav onBack={onBack} scrollContainer={scrollRef} />

      {/* ===================== HERO / APERÇU ===================== */}
      <section id="apercu" className="relative overflow-hidden scroll-mt-20">
        {/* background */}
        <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
          <div className="absolute inset-0 bg-gradient-to-b from-clinic-50 via-ivory to-ivory" />
          <div className="absolute -left-40 -top-24 h-[30rem] w-[30rem] rounded-full bg-clinic-300/30 blur-3xl" />
          <div className="absolute -right-40 top-20 h-[26rem] w-[26rem] rounded-full bg-teal-400/20 blur-3xl" />
          <div className="absolute inset-0 bg-grid-clinic [background-size:40px_40px] opacity-[0.4]" />
        </div>

        <div className="mx-auto max-w-6xl px-6 pb-16 pt-14 sm:pt-20">
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, ease }}
            className="mx-auto max-w-3xl text-center"
          >
            <span className="inline-flex items-center gap-2 rounded-full border border-clinic-200 bg-white/70 px-4 py-1.5 text-xs font-semibold text-clinic-700 shadow-soft">
              <Activity className="h-4 w-4 text-teal-500" />
              Plateforme de gestion de cabinet médical
            </span>
            <h1 className="mt-6 font-display text-4xl font-extrabold leading-[1.08] tracking-tight text-navy sm:text-6xl">
              Tout le cabinet,
              <br />
              <span className="text-gradient">dans une seule interface</span>
            </h1>
            <p className="mx-auto mt-6 max-w-2xl text-lg text-slate-600">
              Dossiers patients, rendez-vous, consultations, médicaments et analyses. MediAssist
              réunit le quotidien du praticien dans un environnement clair, rapide et sécurisé.
            </p>

            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <a
                href="#fonctionnalites"
                className="focus-ring inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-clinic-500 to-teal-500 px-6 py-3 text-sm font-semibold text-white shadow-float transition-transform hover:scale-[1.03]"
              >
                Explorer les fonctionnalités
                <ArrowRight className="h-4 w-4" />
              </a>
              <button
                onClick={onBack}
                className="focus-ring inline-flex items-center gap-2 rounded-full border border-clinic-200 bg-white/70 px-6 py-3 text-sm font-semibold text-clinic-700 transition-colors hover:bg-white"
              >
                <ArrowLeft className="h-4 w-4" />
                Retour au cabinet
              </button>
            </div>

            <div className="mt-10 flex items-center justify-center gap-8">
              {HERO_STATS.map((s) => (
                <div key={s.v} className="text-center">
                  <div className="font-display text-3xl font-bold text-navy">{s.k}</div>
                  <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
                    {s.v}
                  </div>
                </div>
              ))}
            </div>
          </motion.div>

          {/* Hero dashboard */}
          <motion.div
            initial={{ opacity: 0, y: 48, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.9, ease, delay: 0.15 }}
            className="relative mx-auto mt-14 max-w-5xl"
          >
            <div
              aria-hidden
              className="absolute -inset-8 -z-10 rounded-[2.5rem] bg-gradient-to-tr from-clinic-400/30 to-teal-400/30 blur-3xl"
            />
            <BrowserFrame
              onClick={() => setShot({ src: "/captures/accueil.webp", caption: "Tableau de bord — journée en cours" })}
              label="Agrandir le tableau de bord"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/captures/accueil.webp"
                alt="Tableau de bord MediAssist"
                className="w-full object-cover object-top"
              />
            </BrowserFrame>
          </motion.div>

          <div className="mt-10 flex justify-center">
            <a
              href="#fonctionnalites"
              aria-label="Descendre vers les fonctionnalités"
              className="focus-ring flex h-10 w-10 items-center justify-center rounded-full border border-clinic-200 bg-white/70 text-clinic-500"
            >
              <ChevronDown className="h-5 w-5 animate-bounce" />
            </a>
          </div>
        </div>
      </section>

      {/* ===================== FONCTIONNALITÉS INTRO ===================== */}
      <section id="fonctionnalites" className="scroll-mt-20 bg-white py-16">
        <div className="mx-auto max-w-6xl px-6 text-center">
          <h2 className="font-display text-3xl font-bold tracking-tight text-navy sm:text-4xl">
            Neuf modules, un seul flux de travail
          </h2>
          <p className="mx-auto mt-4 max-w-2xl text-slate-600">
            Chaque module s'intègre aux autres : un rendez-vous devient une consultation, qui génère
            une ordonnance et met à jour le dossier du patient.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-2.5">
            {FEATURES.map((f) => {
              const Icon = f.icon;
              return (
                <a
                  key={f.id}
                  href={`#${f.id}`}
                  className="focus-ring inline-flex items-center gap-2 rounded-full border border-black/5 bg-ivory px-4 py-2 text-sm font-medium text-slate-700 shadow-soft transition-colors hover:border-clinic-200 hover:text-clinic-700"
                >
                  <Icon className="h-4 w-4" style={{ color: f.accent }} />
                  {f.label}
                </a>
              );
            })}
          </div>
        </div>
      </section>

      {/* ===================== FEATURE SECTIONS ===================== */}
      <div className="bg-white">
        {FEATURES.map((f, i) => (
          <FeatureSection key={f.id} feature={f} index={i} onOpenShot={setShot} />
        ))}
      </div>

      {/* ===================== AUTOMATISATION ===================== */}
      <section
        id="automatisation"
        className="scroll-mt-20 bg-navy-deep py-24 text-white"
        aria-labelledby="automatisation-title"
      >
        <div className="mx-auto max-w-6xl px-6">
          <div className="mx-auto max-w-2xl text-center">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-4 py-1.5 text-xs font-semibold text-teal-300">
              <Sparkles className="h-4 w-4" />
              Automatisation intelligente
            </span>
            <h2
              id="automatisation-title"
              className="mt-5 font-display text-3xl font-bold sm:text-4xl"
            >
              Moins de saisie, plus de temps médical
            </h2>
            <p className="mt-4 text-clinic-100/70">
              MediAssist automatise les tâches répétitives et laisse toujours la décision au
              praticien.
            </p>
          </div>

          <div className="mt-14 grid gap-6 md:grid-cols-3">
            {AUTOMATION.map((a, i) => {
              const Icon = a.icon;
              return (
                <motion.div
                  key={a.title}
                  initial={{ opacity: 0, y: 28 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, margin: "-60px" }}
                  transition={{ duration: 0.6, ease, delay: i * 0.08 }}
                  className="glass-dark rounded-2xl p-6"
                >
                  <span
                    className="flex h-12 w-12 items-center justify-center rounded-xl text-white"
                    style={{ backgroundColor: a.color }}
                  >
                    <Icon className="h-6 w-6" />
                  </span>
                  <h3 className="mt-5 font-display text-lg font-semibold text-white">{a.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-clinic-100/70">{a.desc}</p>
                </motion.div>
              );
            })}
          </div>
        </div>
      </section>

      {/* ===================== SÉCURITÉ BANNER ===================== */}
      <section className="bg-white py-20">
        <div className="mx-auto grid max-w-6xl items-center gap-10 px-6 lg:grid-cols-[1fr_1.1fr]">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full bg-clinic-50 px-4 py-1.5 text-xs font-semibold text-clinic-700">
              <ShieldCheck className="h-4 w-4" />
              Sécurité & fiabilité
            </span>
            <h2 className="mt-5 font-display text-3xl font-bold tracking-tight text-navy sm:text-4xl">
              Des accès maîtrisés, une activité tracée
            </h2>
            <p className="mt-4 max-w-xl text-slate-600">
              L'administrateur, le médecin et le secrétariat disposent chacun de permissions
              adaptées. Les actions sensibles sont journalisées et la connexion est protégée.
            </p>
            <ul className="mt-6 grid gap-3 sm:grid-cols-2">
              {[
                "Accès par rôles",
                "Journal d'activité",
                "Connexion sécurisée",
                "Gestion des comptes",
              ].map((x) => (
                <li
                  key={x}
                  className="flex items-center gap-2.5 rounded-xl border border-black/5 bg-ivory px-4 py-3 text-sm font-medium text-slate-700 shadow-soft"
                >
                  <ShieldCheck className="h-4 w-4 flex-none text-teal-500" />
                  {x}
                </li>
              ))}
            </ul>
          </div>
          <BrowserFrame
            onClick={() =>
              setShot({ src: "/captures/utilisateurs.webp", caption: "Gestion des utilisateurs et rôles" })
            }
            label="Agrandir la gestion des utilisateurs"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/captures/utilisateurs.webp"
              alt="Gestion des utilisateurs"
              loading="lazy"
              className="aspect-[16/10] w-full object-cover object-top"
            />
          </BrowserFrame>
        </div>
      </section>

      {/* ===================== PRÉSENTATION / CTA ===================== */}
      <section
        id="presentation"
        className="scroll-mt-20 bg-gradient-to-br from-clinic-600 via-clinic-700 to-navy py-24 text-white"
      >
        <div className="mx-auto max-w-4xl px-6 text-center">
          <h2 className="font-display text-3xl font-bold sm:text-5xl">
            MediAssist, le cabinet médical réinventé
          </h2>
          <p className="mx-auto mt-5 max-w-2xl text-lg text-clinic-100/80">
            Une expérience produit complète, du poste de pilotage à la prescription, pensée pour la
            pratique quotidienne.
          </p>
          <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
            <button
              onClick={onBack}
              className="focus-ring inline-flex items-center gap-2 rounded-full bg-white px-7 py-3.5 text-sm font-semibold text-navy shadow-float transition-transform hover:scale-[1.03]"
            >
              <ArrowLeft className="h-4 w-4" />
              Revenir au cabinet
            </button>
            <a
              href="#apercu"
              className="focus-ring inline-flex items-center gap-2 rounded-full border border-white/25 px-7 py-3.5 text-sm font-semibold text-white transition-colors hover:bg-white/10"
            >
              Revoir l'aperçu
            </a>
          </div>

          <div className="mt-12 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs font-medium text-clinic-100/60">
            {["Next.js", "React Three Fiber", "Three.js", "GSAP", "Framer Motion", "Tailwind CSS"].map(
              (t) => (
                <span key={t}>{t}</span>
              )
            )}
          </div>
        </div>
      </section>

      <Footer onBack={onBack} />

      <Lightbox shot={shot} onClose={() => setShot(null)} />
    </div>
  );
}
