"use client";

import { useEffect } from "react";
import { RotateCcw, HeartPulse } from "lucide-react";

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Surface the error for debugging without crashing the whole app.
    console.error("Experience error:", error);
  }, [error]);

  return (
    <main className="flex min-h-[100svh] flex-col items-center justify-center bg-navy-deep px-6 text-center text-white">
      <span className="mb-6 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-teal-400 to-clinic-500">
        <HeartPulse className="h-7 w-7" />
      </span>
      <h1 className="font-display text-2xl font-bold">Une erreur est survenue</h1>
      <p className="mt-3 max-w-md text-sm text-clinic-100/70">
        L'expérience n'a pas pu se charger correctement. Vous pouvez réessayer — vos données ne sont
        pas affectées.
      </p>
      <button
        onClick={reset}
        className="focus-ring mt-7 inline-flex items-center gap-2 rounded-full bg-white px-6 py-3 text-sm font-semibold text-navy transition-transform hover:scale-[1.03]"
      >
        <RotateCcw className="h-4 w-4" />
        Réessayer
      </button>
    </main>
  );
}
