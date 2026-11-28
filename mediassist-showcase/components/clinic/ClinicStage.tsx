"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import {
  DEPTH,
  STAGE_H,
  STAGE_W,
  parallaxOffset,
  solveCamera,
  type Camera,
} from "@/lib/stage";

import Backdrop from "./scene/Backdrop";
import Midground from "./scene/Midground";
import Reception from "./scene/Reception";
import DoctorOffice from "./scene/DoctorOffice";
import Foreground, { LightOverlay } from "./scene/Foreground";

type Props = {
  /** Live camera, mutated by GSAP. Read every frame — never React state. */
  camRef: React.MutableRefObject<Camera>;
  /** Children are rendered in stage coordinates (hotspots, screens). */
  children?: ReactNode;
  /** Receives the current scale so overlays can counter-scale their UI. */
  onScale?: (scale: number) => void;
};

/**
 * The 2.5D camera rig.
 *
 * A single oversized SVG "world" is transformed as one unit (pan + zoom), and
 * each illustrated layer carries an additional, independent parallax offset.
 * Because the layers are separate SVG groups with their own transforms, the
 * depth separation is real — not a cropped flat image.
 *
 * Hotspots and screen overlays live in the same coordinate space, so they can
 * never drift away from the artwork at any zoom level or viewport size.
 */
export default function ClinicStage({ camRef, children, onScale }: Props) {
  const viewport = useRef<HTMLDivElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const layers = useRef<Record<string, SVGGElement | null>>({});
  const overlay = useRef<HTMLDivElement>(null);
  const size = useRef({ w: 0, h: 0 });
  const raf = useRef<number | null>(null);
  const lastScale = useRef(0);

  const setLayer = (key: string) => (el: SVGGElement | null) => {
    layers.current[key] = el;
  };

  /** Applies the current camera to the DOM. Cheap enough to run every frame. */
  const apply = useCallback(() => {
    const { w, h } = size.current;
    if (!w || !h || !world.current) return;

    const cam = camRef.current;
    const { scale, tx, ty } = solveCamera(cam, w, h);

    world.current.style.transform = `translate3d(${tx}px, ${ty}px, 0) scale(${scale})`;

    // independent per-layer parallax
    for (const [key, depth] of Object.entries(DEPTH)) {
      const el = layers.current[key];
      if (!el) continue;
      const o = parallaxOffset(cam, depth);
      el.setAttribute("transform", `translate(${o.x} ${o.y})`);
    }

    // overlays (hotspots, screens) follow the furniture plane exactly
    if (overlay.current) {
      const o = parallaxOffset(cam, DEPTH.furniture);
      overlay.current.style.transform = `translate(${o.x}px, ${o.y}px)`;
    }

    if (onScale && Math.abs(scale - lastScale.current) > 0.0005) {
      lastScale.current = scale;
      onScale(scale);
    }
  }, [camRef, onScale]);

  /** Drive the transform from rAF so GSAP tweens of camRef are reflected. */
  useLayoutEffect(() => {
    const loop = () => {
      apply();
      raf.current = requestAnimationFrame(loop);
    };
    raf.current = requestAnimationFrame(loop);
    return () => {
      if (raf.current) cancelAnimationFrame(raf.current);
    };
  }, [apply]);

  /** Track the viewport with a ResizeObserver (handles orientation change). */
  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      size.current = { w: r.width, h: r.height };
      apply();
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener("orientationchange", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("orientationchange", measure);
    };
  }, [apply]);

  return (
    <div ref={viewport} className="absolute inset-0 overflow-hidden bg-[#F1EBE0]">
      <div
        ref={world}
        style={{
          width: STAGE_W,
          height: STAGE_H,
          transformOrigin: "0 0",
          willChange: "transform",
          position: "absolute",
          top: 0,
          left: 0,
        }}
      >
        <svg
          width={STAGE_W}
          height={STAGE_H}
          viewBox={`0 0 ${STAGE_W} ${STAGE_H}`}
          className="absolute inset-0 block"
          aria-hidden
          shapeRendering="geometricPrecision"
        >
          {/* every group below is an independently transformed layer */}
          <g ref={setLayer("view")} />
          <g ref={setLayer("backdrop")}>
            <Backdrop />
          </g>
          <g ref={setLayer("midground")}>
            <Midground />
          </g>
          <g ref={setLayer("furniture")}>
            <Reception />
            <DoctorOffice />
          </g>
          <g ref={setLayer("light")}>
            <LightOverlay />
          </g>
          <g ref={setLayer("foreground")}>
            <Foreground />
          </g>
        </svg>

        {/* DOM overlays pinned to stage coordinates */}
        <div
          ref={overlay}
          className="absolute inset-0"
          style={{ width: STAGE_W, height: STAGE_H, willChange: "transform" }}
        >
          {children}
        </div>
      </div>
    </div>
  );
}
