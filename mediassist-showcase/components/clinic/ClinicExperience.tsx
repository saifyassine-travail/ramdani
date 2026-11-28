"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import gsap from "gsap";
import { motion } from "framer-motion";
import { ArrowRight, MousePointerClick } from "lucide-react";

import ClinicStage from "./ClinicStage";
import Hotspot2D, { type HotspotDef } from "./Hotspot2D";
import FeaturePanel from "./FeaturePanel";
import { ClinicHeader, ZoneNav } from "./ClinicNav";
import DoctorScreen from "./screens/DoctorScreen";
import ReceptionScreen from "./screens/ReceptionScreen";
import Showcase from "@/components/showcase/Showcase";
import { useClinic } from "@/lib/store";
import {
  DOCTOR_SCREEN,
  RECEPTION_SCREEN,
  TARGETS,
  TARGETS_MOBILE,
  isMobileViewport,
  prefersReducedMotion,
  type Camera,
  type ZoneId,
} from "@/lib/stage";

const ease = [0.16, 1, 0.3, 1] as const;

/** Hotspot anchors, in stage coordinates. */
const HOTSPOTS: HotspotDef[] = [
  { id: "rendezvous", zone: "accueil", x: 614, y: 556, label: "Rendez-vous" },
  { id: "patients", zone: "accueil", x: 286, y: 648, label: "Enregistrement patients" },
  { id: "planning", zone: "accueil", x: 842, y: 620, label: "Planning & rappels" },
  { id: "consultation", zone: "medecin", x: 1886, y: 452, label: "Consultation" },
  { id: "dossiers", zone: "medecin", x: 1500, y: 606, label: "Dossiers médicaux" },
  { id: "ordonnances", zone: "medecin", x: 2060, y: 640, label: "Ordonnances" },
  { id: "ocr", zone: "medecin", x: 1560, y: 760, label: "OCR CIN" },
  { id: "ia", zone: "medecin", x: 1980, y: 540, label: "IA médicale" },
];

export default function ClinicExperience() {
  const phase = useClinic((s) => s.phase);
  const setPhase = useClinic((s) => s.setPhase);
  const zone = useClinic((s) => s.zone);
  const setZone = useClinic((s) => s.setZone);
  const hotspot = useClinic((s) => s.hotspot);
  const setHotspot = useClinic((s) => s.setHotspot);
  const reduced = useClinic((s) => s.reduced);
  const mobile = useClinic((s) => s.mobile);

  const [scale, setScale] = useState(1);
  const [ready, setReady] = useState(false);

  const camRef = useRef<Camera>({ ...TARGETS.overview });
  const tl = useRef<gsap.core.Timeline | null>(null);
  const screenRef = useRef<HTMLDivElement>(null);
  const appRef = useRef<HTMLDivElement>(null);
  const pendingAnchor = useRef<string | undefined>(undefined);

  const targets = mobile ? TARGETS_MOBILE : TARGETS;
  const inClinic = phase === "clinic";

  /* -------------------- capabilities -------------------- */
  useEffect(() => {
    const st = useClinic.getState();
    st.setReduced(prefersReducedMotion());
    st.setMobile(isMobileViewport(window.innerWidth, window.innerHeight));
    document.body.classList.add("experience-locked");
    setReady(true);
    const onResize = () =>
      useClinic.getState().setMobile(isMobileViewport(window.innerWidth, window.innerHeight));
    window.addEventListener("resize", onResize);
    return () => {
      document.body.classList.remove("experience-locked");
      window.removeEventListener("resize", onResize);
    };
  }, []);

  useLayoutEffect(() => {
    if (appRef.current) gsap.set(appRef.current, { autoAlpha: 0 });
  }, [ready]);

  useEffect(() => () => void tl.current?.kill(), []);

  /* -------------------- opening reveal -------------------- */
  useEffect(() => {
    if (!ready || phase !== "intro") return;
    const t0 = mobile ? TARGETS_MOBILE.overview : TARGETS.overview;

    if (reduced) {
      camRef.current = { ...t0 };
      setPhase("clinic");
      return;
    }

    // start a touch wider and drift in — a gentle, non-disorienting entrance
    camRef.current = { x: t0.x, y: t0.y - 10, zoom: t0.zoom * 0.92 };
    const t = gsap.timeline({ onComplete: () => setPhase("clinic") });
    t.to(camRef.current, { x: t0.x, y: t0.y, zoom: t0.zoom, duration: 2.4, ease: "power2.out" });
    tl.current = t;
    return () => void t.kill();
  }, [ready, phase, reduced, mobile, setPhase]);

  /* -------------------- camera moves between zones -------------------- */
  const flyTo = useCallback(
    (z: ZoneId, duration?: number) => {
      const t = targets[z];
      tl.current?.kill();
      if (reduced) {
        camRef.current.x = t.x;
        camRef.current.y = t.y;
        camRef.current.zoom = t.zoom;
        return;
      }
      // a longer, eased travel when crossing the corridor
      const far = (zone === "accueil" && z === "medecin") || (zone === "medecin" && z === "accueil");
      tl.current = gsap.timeline().to(camRef.current, {
        x: t.x,
        y: t.y,
        zoom: t.zoom,
        duration: duration ?? (far ? 1.65 : 1.1),
        ease: "power2.inOut",
      });
    },
    [targets, reduced, zone]
  );

  const goZone = useCallback(
    (z: ZoneId) => {
      if (useClinic.getState().phase !== "clinic") return;
      setHotspot(null);
      setZone(z);
      flyTo(z);
    },
    [flyTo, setZone, setHotspot]
  );

  /* -------------------- signature: enter the computer -------------------- */
  const openApp = useCallback(
    (anchor?: unknown) => {
      const st = useClinic.getState();
      if (st.phase !== "clinic") return;
      pendingAnchor.current = typeof anchor === "string" ? anchor : undefined;
      st.setHotspot(null);
      st.setPhase("entering");
    },
    []
  );

  const closeApp = useCallback(() => {
    const st = useClinic.getState();
    if (st.phase === "app") st.setPhase("leaving");
  }, []);

  useEffect(() => {
    const screen = screenRef.current;
    const app = appRef.current;

    if (phase === "entering") {
      tl.current?.kill();
      const t = targets.monitor;

      if (reduced) {
        camRef.current = { ...t };
        if (app) gsap.set(app, { autoAlpha: 1 });
        setPhase("app");
        return;
      }

      const tm = gsap.timeline({ onComplete: () => setPhase("app") });
      // 1. dolly precisely onto the doctor's display
      tm.to(camRef.current, { x: t.x, y: t.y, zoom: t.zoom, duration: 1.45, ease: "power2.inOut" }, 0);
      // 2. the screen's own frame opens up as we arrive
      if (screen) tm.to(screen, { borderRadius: 0, duration: 0.6, ease: "power2.out" }, 0.75);
      // 3. crossfade into the real product showcase with faithful continuity
      if (app) tm.to(app, { autoAlpha: 1, duration: 0.6, ease: "power2.out" }, 1.0);
      tl.current = tm;
      return;
    }

    if (phase === "leaving") {
      tl.current?.kill();
      const back = targets[useClinic.getState().zone === "overview" ? "medecin" : useClinic.getState().zone];

      if (reduced) {
        camRef.current = { ...back };
        if (app) gsap.set(app, { autoAlpha: 0 });
        setPhase("clinic");
        return;
      }

      const tm = gsap.timeline({ onComplete: () => setPhase("clinic") });
      if (app) tm.to(app, { autoAlpha: 0, duration: 0.45, ease: "power2.in" }, 0);
      if (screen) tm.to(screen, { borderRadius: 3, duration: 0.5 }, 0);
      tm.to(camRef.current, { x: back.x, y: back.y, zoom: back.zoom, duration: 1.5, ease: "power2.inOut" }, 0.2);
      tl.current = tm;
    }
  }, [phase, reduced, targets, setPhase]);

  /* -------------------- land on a section after opening -------------------- */
  useEffect(() => {
    if (phase !== "app" || !appRef.current) return;
    const scroller = appRef.current.firstElementChild as HTMLElement | null;
    if (!scroller) return;
    const a = pendingAnchor.current;
    pendingAnchor.current = undefined;
    if (a) {
      const el = scroller.querySelector(`#${a}`);
      if (el) {
        el.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
        return;
      }
    }
    scroller.scrollTo?.({ top: 0 });
  }, [phase, reduced]);

  /* -------------------- keyboard: escape + arrows -------------------- */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const st = useClinic.getState();
      if (e.key === "Escape") {
        if (st.hotspot) st.setHotspot(null);
        else if (st.phase === "app") closeApp();
        return;
      }
      if (st.phase !== "clinic" || st.hotspot) return;
      if (e.key === "ArrowLeft") goZone(st.zone === "medecin" ? "overview" : "accueil");
      if (e.key === "ArrowRight") goZone(st.zone === "accueil" ? "overview" : "medecin");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [goZone, closeApp]);

  const inv = scale > 0 ? 1 / scale : 1;
  const showHotspots = inClinic && !hotspot;

  return (
    <main className="fixed inset-0 overflow-hidden bg-[#F1EBE0]">
      <ClinicStage camRef={camRef} onScale={setScale}>
        {/* ---------- live screens, anchored to the monitors ---------- */}
        <div
          className="absolute overflow-hidden"
          style={{
            left: RECEPTION_SCREEN.x,
            top: RECEPTION_SCREEN.y,
            width: RECEPTION_SCREEN.w,
            height: RECEPTION_SCREEN.h,
            borderRadius: 3,
          }}
        >
          <ReceptionScreen w={RECEPTION_SCREEN.w} h={RECEPTION_SCREEN.h} />
        </div>

        <div
          ref={screenRef}
          className="absolute overflow-hidden"
          style={{
            left: DOCTOR_SCREEN.x,
            top: DOCTOR_SCREEN.y,
            width: DOCTOR_SCREEN.w,
            height: DOCTOR_SCREEN.h,
            borderRadius: 3,
          }}
        >
          <DoctorScreen w={DOCTOR_SCREEN.w} h={DOCTOR_SCREEN.h} />
        </div>

        {/* the monitor is the signature interaction */}
        <button
          onClick={() => openApp()}
          aria-label="Ouvrir MediAssist depuis l'ordinateur du médecin"
          className="focus-ring group absolute"
          style={{
            left: DOCTOR_SCREEN.x,
            top: DOCTOR_SCREEN.y,
            width: DOCTOR_SCREEN.w,
            height: DOCTOR_SCREEN.h,
            pointerEvents: showHotspots ? "auto" : "none",
          }}
        >
          <span className="absolute inset-0 rounded-[3px] ring-0 ring-[#0D9488] transition-all duration-300 group-hover:ring-[3px]" />
          <span
            className="absolute left-1/2 flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-full bg-[#14283C] px-3 py-1.5 font-semibold text-white opacity-0 shadow-lg transition-opacity duration-300 group-hover:opacity-100 group-focus-visible:opacity-100"
            style={{ top: -14 * inv, fontSize: 12 * inv, transform: `translateX(-50%) scale(${inv})` }}
          >
            <MousePointerClick className="h-3.5 w-3.5 text-[#2FD6C3]" />
            Ouvrir MediAssist
          </span>
        </button>

        {/* ---------- hotspots ---------- */}
        {HOTSPOTS.map((h) => (
          <Hotspot2D key={h.id} def={h} scale={scale} visible={showHotspots} />
        ))}
      </ClinicStage>

      {/* ---------- UI ---------- */}
      <ClinicHeader onOpenApp={openApp} dimmed={phase === "entering" || phase === "app"} />

      {/* hero, shown while the whole clinic is in view */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: inClinic && zone === "overview" && !hotspot ? 1 : 0 }}
        transition={{ duration: 0.6, ease }}
        className="pointer-events-none absolute inset-x-0 top-0 z-20 px-4 pt-[4.5rem] sm:px-10 sm:pt-24"
      >
        <div className="mx-auto max-w-6xl">
          <div
            className="relative max-w-[23rem] rounded-2xl p-4 sm:p-5"
            style={{
              background:
                "radial-gradient(120% 108% at 12% 28%, rgba(248,246,241,0.97) 0%, rgba(248,246,241,0.9) 48%, rgba(248,246,241,0) 100%)",
            }}
          >
            <h1 className="font-display text-[1.5rem] font-extrabold leading-[1.06] tracking-[-0.03em] text-[#14283C] sm:text-[2.5rem]">
              Le cabinet médical,
              <br />
              <span className="text-[#0D9488]">réinventé.</span>
            </h1>
            <p className="mt-2 max-w-sm text-[13px] leading-relaxed text-[#14283C]/70 sm:mt-3 sm:text-[14px]">
              Une solution intelligente pour simplifier la gestion de votre cabinet médical.
            </p>
            <div className="pointer-events-auto mt-3.5 flex flex-wrap gap-2.5 sm:mt-5">
              <button
                onClick={() => openApp()}
                className="focus-ring inline-flex items-center gap-2 rounded-full bg-[#0D9488] px-5 py-2.5 text-[13px] font-semibold text-white shadow-[0_10px_26px_-10px_rgba(13,148,136,.8)] transition hover:bg-[#0B6F6A]"
              >
                Découvrir MediAssist
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={() => goZone("accueil")}
                className="focus-ring inline-flex items-center gap-2 rounded-full border border-[#14283C]/15 bg-white/85 px-5 py-2.5 text-[13px] font-semibold text-[#14283C] transition hover:bg-white"
              >
                Voir le parcours
              </button>
            </div>
          </div>
        </div>
      </motion.div>

      <ZoneNav zone={zone} onZone={goZone} visible={inClinic && !hotspot} />

      <FeaturePanel
        hotspot={inClinic ? hotspot : null}
        onClose={() => setHotspot(null)}
        onOpenFeature={(a) => {
          setHotspot(null);
          openApp(a);
        }}
      />

      {/* skip the opening */}
      {phase === "intro" && (
        <button
          onClick={() => {
            tl.current?.kill();
            camRef.current = { ...targets.overview };
            setPhase("clinic");
          }}
          className="focus-ring absolute bottom-6 right-6 z-30 rounded-full border border-[#14283C]/15 bg-white/90 px-4 py-2 text-xs font-medium text-[#14283C] shadow backdrop-blur transition hover:bg-white"
        >
          Passer l&apos;intro →
        </button>
      )}

      {/* ---------- the real MediAssist showcase ---------- */}
      <div
        ref={appRef}
        className="absolute inset-0 z-40"
        style={{ pointerEvents: phase === "app" ? "auto" : "none" }}
      >
        <Showcase onBack={closeApp} />
      </div>
    </main>
  );
}
