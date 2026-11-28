"use client";

import { ReactNode } from "react";

/**
 * A refined browser/app window chrome used to present the real MediAssist
 * screenshots as a premium product mockup.
 */
export default function BrowserFrame({
  children,
  url = "app.mediassist.ma",
  className = "",
  onClick,
  label,
}: {
  children: ReactNode;
  url?: string;
  className?: string;
  onClick?: () => void;
  label?: string;
}) {
  const Wrapper = onClick ? "button" : "div";
  return (
    <Wrapper
      {...(onClick
        ? { onClick, type: "button" as const, "aria-label": label }
        : {})}
      className={`group block w-full overflow-hidden rounded-xl border border-white/60 bg-white text-left shadow-float ring-1 ring-black/5 ${
        onClick ? "focus-ring cursor-zoom-in transition-transform hover:-translate-y-1" : ""
      } ${className}`}
    >
      <div className="flex items-center gap-2 border-b border-black/5 bg-gradient-to-b from-slate-50 to-slate-100 px-3 py-2">
        <span className="h-2.5 w-2.5 rounded-full bg-[#ff5f57]" />
        <span className="h-2.5 w-2.5 rounded-full bg-[#febc2e]" />
        <span className="h-2.5 w-2.5 rounded-full bg-[#28c840]" />
        <span className="ml-3 flex-1 truncate rounded-md bg-white/80 px-3 py-1 text-[11px] text-slate-400 ring-1 ring-black/5">
          {url}
        </span>
      </div>
      <div className="relative overflow-hidden bg-slate-100">{children}</div>
    </Wrapper>
  );
}
