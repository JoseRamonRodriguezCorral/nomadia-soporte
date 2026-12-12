"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";

const TARGET = "#tickets";

/**
 * Hace que los botones de filtro de /admin (Nuevos, Revisar, responsables, Limpiar…) lleven a la
 * lista con un scroll suave en vez de "teletransportar".
 * Next salta al ancla de golpe al terminar la navegación, así que:
 *  1) interceptamos los enlaces/formularios que apuntan a #tickets y navegamos con scroll:false;
 *  2) cuando llegan los datos nuevos (cambia la query), hacemos scrollIntoView suave.
 */
export function SmoothTicketsScroll() {
  const router = useRouter();
  const search = useSearchParams().toString();
  const pending = useRef(false);

  const scrollToList = () => {
    const el = document.getElementById("tickets");
    if (!el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  };

  // Llegaron los datos de la nueva navegación: ahora sí, deslizar hasta la lista.
  useEffect(() => {
    if (!pending.current) return;
    pending.current = false;
    requestAnimationFrame(scrollToList);
  }, [search]);

  useEffect(() => {
    const go = (url: URL) => {
      if (url.search === window.location.search) {
        scrollToList(); // mismo filtro: no hay navegación, solo deslizar
        return;
      }
      pending.current = true;
      router.push(url.pathname + url.search + url.hash, { scroll: false });
    };

    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as HTMLElement | null)?.closest("a");
      if (!a || a.target === "_blank") return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin || url.pathname !== window.location.pathname) return;
      if (url.hash !== TARGET) return;
      e.preventDefault();
      go(url);
    };

    const onSubmit = (e: SubmitEvent) => {
      const form = e.target as HTMLFormElement | null;
      if (!form || form.method.toLowerCase() !== "get") return;
      const action = new URL(form.getAttribute("action") ?? "", window.location.href);
      if (action.pathname !== window.location.pathname || action.hash !== TARGET) return;
      e.preventDefault();
      const params = new URLSearchParams();
      new FormData(form).forEach((v, k) => {
        if (typeof v === "string" && v !== "") params.set(k, v);
      });
      const qs = params.toString();
      go(new URL(`${action.pathname}${qs ? `?${qs}` : ""}${TARGET}`, window.location.origin));
    };

    document.addEventListener("click", onClick);
    document.addEventListener("submit", onSubmit);
    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("submit", onSubmit);
    };
  }, [router]);

  return null;
}
