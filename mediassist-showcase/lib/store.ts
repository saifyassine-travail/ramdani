"use client";

import { create } from "zustand";
import type { ZoneId } from "./stage";

/** Storytelling hotspots spread across the two zones. */
export type HotspotId =
  | "rendezvous"
  | "patients"
  | "planning"
  | "consultation"
  | "dossiers"
  | "ordonnances"
  | "ocr"
  | "ia";

export type Phase =
  | "intro" // opening reveal
  | "clinic" // free navigation
  | "entering" // zooming into the doctor's monitor
  | "app" // the MediAssist showcase is open
  | "leaving"; // returning to the clinic

type Store = {
  phase: Phase;
  setPhase: (p: Phase) => void;

  zone: ZoneId;
  setZone: (z: ZoneId) => void;

  hotspot: HotspotId | null;
  setHotspot: (h: HotspotId | null) => void;

  hovered: HotspotId | "monitor" | null;
  setHovered: (h: HotspotId | "monitor" | null) => void;

  reduced: boolean;
  setReduced: (v: boolean) => void;

  mobile: boolean;
  setMobile: (v: boolean) => void;
};

export const useClinic = create<Store>((set) => ({
  phase: "intro",
  setPhase: (phase) => set({ phase }),

  zone: "overview",
  setZone: (zone) => set({ zone }),

  hotspot: null,
  setHotspot: (hotspot) => set({ hotspot }),

  hovered: null,
  setHovered: (hovered) => set({ hovered }),

  reduced: false,
  setReduced: (reduced) => set({ reduced }),

  mobile: false,
  setMobile: (mobile) => set({ mobile }),
}));
