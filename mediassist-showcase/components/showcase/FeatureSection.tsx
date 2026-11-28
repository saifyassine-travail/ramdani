"use client";

import { motion } from "framer-motion";
import { Check } from "lucide-react";
import type { Feature } from "@/lib/features";
import BrowserFrame from "@/components/ui/BrowserFrame";

type Shot = { src: string; caption: string };

const ease = [0.16, 1, 0.3, 1] as const;

export default function FeatureSection({
  feature,
  index,
  onOpenShot,
}: {
  feature: Feature;
  index: number;
  onOpenShot: (s: Shot) => void;
}) {
  const Icon = feature.icon;
  const reversed = index % 2 === 1;
  const [main, ...rest] = feature.shots;

  return (
    <section
      id={feature.id}
      className="scroll-mt-24 border-t border-black/[0.04] py-20 sm:py-28"
      aria-labelledby={`${feature.id}-title`}
    >
      <div className="mx-auto grid max-w-6xl items-center gap-12 px-6 lg:grid-cols-2 lg:gap-16">
        {/* Text column */}
        <motion.div
          initial={{ opacity: 0, x: reversed ? 30 : -30 }}
          whileInView={{ opacity: 1, x: 0 }}
          viewport={{ once: true, margin: "-80px" }}
          transition={{ duration: 0.7, ease }}
          className={reversed ? "lg:order-2" : ""}
        >
          <div className="mb-5 flex items-center gap-3">
            <span
              className="flex h-11 w-11 items-center justify-center rounded-xl text-white shadow-soft"
              style={{ backgroundColor: feature.accent }}
            >
              <Icon className="h-5 w-5" />
            </span>
            <span
              className="rounded-full px-3 py-1 text-xs font-semibold"
              style={{ backgroundColor: `${feature.accent}14`, color: feature.accent }}
            >
              {feature.label}
            </span>
          </div>

          <h3
            id={`${feature.id}-title`}
            className="font-display text-2xl font-bold tracking-tight text-navy sm:text-3xl"
          >
            {feature.title}
          </h3>
          <p className="mt-2 text-lg font-medium text-clinic-600">{feature.tagline}</p>
          <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-slate-600">
            {feature.description}
          </p>

          <ul className="mt-6 space-y-2.5">
            {feature.highlights.map((h) => (
              <li key={h} className="flex items-start gap-2.5 text-[15px] text-slate-700">
                <span
                  className="mt-0.5 flex h-5 w-5 flex-none items-center justify-center rounded-full"
                  style={{ backgroundColor: `${feature.accent}1f`, color: feature.accent }}
                >
                  <Check className="h-3 w-3" strokeWidth={3} />
                </span>
                {h}
              </li>
            ))}
          </ul>
        </motion.div>

        {/* Visual column */}
        <motion.div
          initial={{ opacity: 0, y: 36 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-80px" }}
          transition={{ duration: 0.8, ease, delay: 0.05 }}
          className={reversed ? "lg:order-1" : ""}
        >
          <div className="relative">
            {/* glow */}
            <div
              aria-hidden
              className="absolute -inset-6 -z-10 rounded-[2rem] opacity-60 blur-2xl"
              style={{
                background: `radial-gradient(60% 60% at 50% 40%, ${feature.accent}33, transparent 70%)`,
              }}
            />
            <BrowserFrame
              onClick={() => onOpenShot(main)}
              label={`Agrandir : ${main.caption}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={main.src}
                alt={main.caption}
                loading="lazy"
                className="aspect-[16/10] w-full object-cover object-top"
              />
            </BrowserFrame>

            {rest.length > 0 && (
              <div className="mt-4 grid grid-cols-3 gap-3 sm:grid-cols-4">
                {rest.map((s) => (
                  <button
                    key={s.src}
                    type="button"
                    onClick={() => onOpenShot(s)}
                    aria-label={`Agrandir : ${s.caption}`}
                    className="focus-ring group overflow-hidden rounded-lg border border-black/5 bg-white shadow-soft transition-transform hover:-translate-y-0.5"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={s.src}
                      alt={s.caption}
                      loading="lazy"
                      className="aspect-[16/11] w-full object-cover object-top transition-transform duration-500 group-hover:scale-105"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>
        </motion.div>
      </div>
    </section>
  );
}
