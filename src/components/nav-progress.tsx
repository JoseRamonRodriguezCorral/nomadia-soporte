"use client";

import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { usePathname, useSearchParams } from "next/navigation";
import { useRef } from "react";

gsap.registerPlugin(useGSAP);

/**
 * Barra de progreso de navegación (GSAP). Da respuesta inmediata al hacer clic: las páginas
 * leen de Supabase en el servidor y tardan unos cientos de ms.
 * - Arranca al pulsar un enlace interno o enviar un formulario GET (filtros).
 * - Avanza rápido al principio y se frena (nunca llega sola al 100 %).
 * - Se completa y desaparece cuando cambia la URL.
 * Un avión recorre la barra (Nomadia es una empresa de viajes).
 *
 * Según las skills oficiales de GSAP (gsap-react / gsap-performance):
 * - useGSAP + scope + contextSafe: los listeners crean animaciones DESPUÉS del montaje, así que
 *   van envueltos en contextSafe para que se limpien al desmontar.
 * - Solo transform y opacidad: la barra crece con scaleX (no width) y el avión con x.
 */
export function NavProgress() {
  const wrap = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const plane = useRef<HTMLDivElement>(null);
  const progress = useRef({ p: 0 }); // proxy: un solo valor mueve barra y avión
  const active = useRef(false);
  const safety = useRef<gsap.core.Tween | null>(null);
  const finishRef = useRef<() => void>(() => {});
  const pathname = usePathname();
  const search = useSearchParams();

  useGSAP(
    (_ctx, contextSafe) => {
      if (!contextSafe) return;

      const render = () => {
        const p = progress.current.p;
        gsap.set(bar.current, { scaleX: p });
        gsap.set(plane.current, { x: p * (wrap.current?.offsetWidth ?? 0) });
      };

      const finish = contextSafe(() => {
        safety.current?.kill();
        if (!active.current) return;
        active.current = false;
        gsap.killTweensOf(progress.current);
        gsap
          .timeline()
          .to(progress.current, { p: 1, duration: 0.25, ease: "power2.out", onUpdate: render })
          .to(wrap.current, { autoAlpha: 0, duration: 0.3, delay: 0.1 });
      });
      finishRef.current = finish;

      const start = contextSafe(() => {
        active.current = true;
        gsap.killTweensOf([progress.current, wrap.current]);
        progress.current.p = 0;
        gsap.set(wrap.current, { autoAlpha: 1 });
        render();
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
          progress.current.p = 0.7;
          render();
        } else {
          gsap
            .timeline()
            .to(progress.current, { p: 0.35, duration: 0.35, ease: "power3.out", onUpdate: render })
            .to(progress.current, { p: 0.88, duration: 8, ease: "power1.out", onUpdate: render });
        }
        // Si la navegación no llega (error, misma URL), no dejar la barra colgada.
        safety.current?.kill();
        safety.current = gsap.delayedCall(12, finish);
      });

      const onClick = (e: MouseEvent) => {
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        const a = (e.target as HTMLElement | null)?.closest("a");
        if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
        const url = new URL(a.href, window.location.href);
        if (url.origin !== window.location.origin) return;
        if (url.pathname === window.location.pathname && url.search === window.location.search) return;
        start();
      };
      const onSubmit = (e: SubmitEvent) => {
        const form = e.target as HTMLFormElement | null;
        if (form && form.method.toLowerCase() === "get") start();
      };
      document.addEventListener("click", onClick, true);
      document.addEventListener("submit", onSubmit, true);
      return () => {
        document.removeEventListener("click", onClick, true);
        document.removeEventListener("submit", onSubmit, true);
      };
    },
    { scope: wrap },
  );

  // Cambió la URL: la navegación terminó.
  useGSAP(
    () => {
      finishRef.current();
    },
    { dependencies: [pathname, search], scope: wrap },
  );

  return (
    <div ref={wrap} className="pointer-events-none invisible fixed inset-x-0 top-0 z-50 opacity-0" aria-hidden="true">
      <div
        ref={bar}
        className="h-[3px] origin-left scale-x-0 bg-gradient-to-r from-teal-400 via-teal-600 to-sky-500 shadow-[0_0_10px_rgba(13,148,136,0.7)] will-change-transform"
      />
      <div ref={plane} className="absolute -top-[6px] left-0 -ml-3 will-change-transform">
        <svg viewBox="0 0 24 24" className="h-4 w-4 rotate-45 fill-teal-700 drop-shadow">
          <path d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5z" />
        </svg>
      </div>
    </div>
  );
}
