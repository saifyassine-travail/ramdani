/**
 * The virtual 2.5D stage.
 *
 * One continuous horizontal world drawn in scene units. Every layer, hotspot
 * and screen overlay is positioned in these coordinates, so nothing can drift
 * when the camera pans, zooms or the viewport changes size.
 */
export const STAGE_W = 2400;
export const STAGE_H = 1200;

/** Key architectural lines, shared by every scene layer. */
export const FLOOR_Y = 812;
export const CEIL_Y = 118;

export type ZoneId = "overview" | "accueil" | "medecin";

/** A camera target: a focal point in scene units plus a zoom multiplier. */
export type CameraTarget = { x: number; y: number; zoom: number };

export const TARGETS: Record<ZoneId | "monitor", CameraTarget> = {
  overview: { x: 1205, y: 556, zoom: 1.07 },
  accueil: { x: 556, y: 584, zoom: 1.95 },
  medecin: { x: 1800, y: 640, zoom: 2.0 },
  monitor: { x: 1724, y: 608, zoom: 5.4 },
};

/** Mobile (portrait) framing — tighter, never just a shrunken panorama. */
export const TARGETS_MOBILE: Record<ZoneId | "monitor", CameraTarget> = {
  // Portrait leads with the doctor's desk: the monitor is the way in.
  overview: { x: 1712, y: 524, zoom: 1.0 },
  accueil: { x: 540, y: 516, zoom: 1.12 },
  medecin: { x: 1742, y: 528, zoom: 1.12 },
  monitor: { x: 1724, y: 608, zoom: 2.75 },
};

/**
 * Where the doctor's monitor screen lives, in scene units. The DOM screen
 * overlay is anchored here, and the "enter the computer" transition grows this
 * exact rectangle to fullscreen.
 */
// = Monitor(1724, 608, 256, 168) inner recess, inset by 8.
export const DOCTOR_SCREEN = { x: 1604, y: 532, w: 240, h: 152 };
/** The reception monitor screen. */
// = Monitor(452, 500, 182, 126) inner recess, inset by 8.
export const RECEPTION_SCREEN = { x: 492, y: 445, w: 166, h: 110 };

/** Parallax depth per layer. 1 = the plane the furniture sits on. */
export const DEPTH = {
  view: 0.68, // what is seen through the windows
  backdrop: 0.84, // walls, floor, ceiling
  midground: 0.93, // partitions, wall decor
  furniture: 1, // desks, characters, screens
  foreground: 1.14, // edge planting
  light: 0.78, // sun shafts
} as const;

export type Camera = { x: number; y: number; zoom: number };

/**
 * Resolves a camera state into concrete CSS transform values.
 * `cover` scaling guarantees the stage always fills the viewport, and the
 * translation is clamped so no empty gutter can ever appear at the edges.
 */
export function solveCamera(cam: Camera, vw: number, vh: number) {
  // Wide viewports "contain" the world so the whole clinic reads at a glance.
  // Tall/portrait viewports instead "cover": a panorama shrunk to fit a phone
  // would be an unreadable sliver, so mobile gets its own tighter framing.
  const aspect = vw / vh;
  const base =
    aspect < 1.2
      ? Math.max(vw / STAGE_W, vh / STAGE_H)
      : Math.min(vw / STAGE_W, vh / STAGE_H);
  const scale = base * cam.zoom;

  const tx = vw / 2 - cam.x * scale;
  const ty = vh / 2 - cam.y * scale;

  return { scale, tx, ty };
}

/**
 * Per-layer parallax offset in scene units. Layers nearer than the base plane
 * travel further than the camera, layers behind it travel less — which is what
 * actually produces depth. These are genuinely independent SVG groups.
 */
export function parallaxOffset(cam: Camera, depth: number) {
  const k = 1 - depth;
  return {
    x: (STAGE_W / 2 - cam.x) * k,
    y: (620 - cam.y) * k * 0.6,
  };
}

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function isMobileViewport(w: number, h: number) {
  return w < 760 || h > w;
}
