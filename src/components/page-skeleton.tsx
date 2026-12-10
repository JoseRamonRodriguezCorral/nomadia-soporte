"use client";

import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { useRef } from "react";

gsap.registerPlugin(useGSAP);

type Variant = "board" | "admin" | "ticket";

/**
 * Esqueleto de carga animado con GSAP (lo muestran los loading.tsx de cada ruta
 * mientras el servidor lee de Supabase). Los bloques "respiran" en ola. Respeta prefers-reduced-motion.
 */
export function PageSkeleton({ variant }: { variant: Variant }) {
  const root = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        // Visible desde el primer instante (la espera suele ser < 1 s): sin fundido de
        // entrada, solo un leve deslizamiento y la "respiración" en ola.
        gsap.from(".sk", { y: 6, duration: 0.25, ease: "power2.out", stagger: 0.01 });
        gsap.to(".sk", {
          opacity: 0.4,
          duration: 0.6,
          ease: "sine.inOut",
          stagger: { each: 0.05, from: "start", repeat: -1, yoyo: true },
        });
      });
      return () => mm.revert();
    },
    { scope: root },
  );

  return (
    <div ref={root} className="flex-1" role="status" aria-live="polite">
      <span className="sr-only">Cargando…</span>
      <div className="border-b border-zinc-200 bg-white">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between px-6">
          <div className="sk h-5 w-40 rounded bg-zinc-200" />
          <div className="sk h-5 w-32 rounded bg-zinc-200" />
        </div>
      </div>
      <div className="mx-auto w-full max-w-7xl space-y-6 px-6 py-6">
        <div className="sk h-7 w-56 rounded-lg bg-zinc-200" />
        {variant === "board" && (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {[0, 1, 2, 3].map((c) => (
              <div key={c} className="space-y-2 rounded-xl border border-zinc-200 bg-zinc-50 p-3">
                <div className="sk h-4 w-24 rounded bg-zinc-200" />
                {[0, 1, 2].map((i) => (
                  <div key={i} className="sk h-20 rounded-lg border border-zinc-200 bg-white" />
                ))}
              </div>
            ))}
          </div>
        )}
        {variant === "admin" && (
          <>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-8">
              {Array.from({ length: 8 }, (_, i) => (
                <div key={i} className="sk h-20 rounded-xl border border-zinc-200 bg-white" />
              ))}
            </div>
            <div className="space-y-2 rounded-xl border border-zinc-200 bg-white p-4">
              {Array.from({ length: 8 }, (_, i) => (
                <div key={i} className="sk h-8 rounded bg-zinc-100" />
              ))}
            </div>
          </>
        )}
        {variant === "ticket" && (
          <div className="grid gap-6 lg:grid-cols-3">
            <div className="sk h-96 rounded-xl border border-zinc-200 bg-white lg:col-span-2" />
            <div className="space-y-6">
              <div className="sk h-40 rounded-xl border border-zinc-200 bg-white" />
              <div className="sk h-48 rounded-xl border border-zinc-200 bg-white" />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
