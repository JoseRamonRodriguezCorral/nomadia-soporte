"use client";

import gsap from "gsap";
import { usePathname, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef } from "react";

/**
 * Barra de progreso de navegación (GSAP). Da respuesta inmediata al hacer clic:
 * las páginas leen de Supabase en el servidor y tardan unos cientos de ms.
 * - Arranca al pulsar un enlace interno o enviar un formulario GET (filtros).
 * - Avanza rápido al principio y se frena (nunca llega sola al 100%).
 * - Se completa y desaparece cuando cambia la URL.
 * Un avión recorre la barra (Nomadia es una empresa de viajes).
 */
export function NavProgress() {
  const wrap = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const active = useRef(false);
  const safety = useRef<gsap.core.Tween | null>(null);
  const pathname = usePathname();
  const search = useSearchParams();

  const finish = useCallback(() => {
    safety.current?.kill();
    if (!active.current || !bar.current || !wrap.current) return;
    active.current = false;
    gsap.killTweensOf(bar.current);
    gsap
      .timeline()
      .to(bar.current, { width: "100%", duration: 0.25, ease: "power2.out" })
      .to(wrap.current, { autoAlpha: 0, duration: 0.3, delay: 0.1 });
  }, []);

  const start = useCallback(() => {
    if (!bar.current || !wrap.current) return;
    active.current = true;
    gsap.killTweensOf([bar.current, wrap.current]);
    gsap.set(wrap.current, { autoAlpha: 1 });
    gsap.set(bar.current, { width: "0%" });
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      gsap.set(bar.current, { width: "70%" });
    } else {
      gsap
        .timeline()
        .to(bar.current, { width: "35%", duration: 0.35, ease: "power3.out" })
        .to(bar.current, { width: "88%", duration: 8, ease: "power1.out" });
    }
    // Si la navegación no llega (error, misma URL), no dejar la barra colgada.
    safety.current?.kill();
    safety.current = gsap.delayedCall(12, finish);
  }, [finish]);

  // Cambió la URL: la navegación terminó.
  useEffect(() => {
    finish();
  }, [pathname, search, finish]);

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as HTMLElement | null)?.closest("a");
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      start();
    }
    function onSubmit(e: SubmitEvent) {
      const form = e.target as HTMLFormElement | null;
      if (form && form.method.toLowerCase() === "get") start();
    }
    document.addEventListener("click", onClick, true);
    document.addEventListener("submit", onSubmit, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("submit", onSubmit, true);
    };
  }, [start]);

  return (
    <div ref={wrap} className="pointer-events-none invisible fixed inset-x-0 top-0 z-50 opacity-0" aria-hidden="true">
      <div ref={bar} className="relative h-[3px] w-0 bg-gradient-to-r from-teal-400 via-teal-600 to-sky-500 shadow-[0_0_10px_rgba(13,148,136,0.7)]">
        <svg
          viewBox="0 0 24 24"
          className="absolute -right-2 -top-[7px] h-4 w-4 rotate-45 fill-teal-700 drop-shadow"
        >
          <path d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5z" />
        </svg>
      </div>
    </div>
  );
}
