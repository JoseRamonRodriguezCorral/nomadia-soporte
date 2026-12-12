"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { createClient } from "@/lib/supabase/client";

/**
 * Espera tras el último cambio antes de recargar. Una importación genera decenas de cambios
 * seguidos (uno por ticket clasificado): así se agrupan en pocas recargas en vez de una por cada uno.
 */
const REFRESH_DEBOUNCE_MS = 1200;
/** Aunque sigan llegando cambios, como mucho se espera esto: la vista nunca se queda congelada. */
const REFRESH_MAX_WAIT_MS = 4000;

/**
 * Tiempo real (opcional del enunciado): escucha los cambios de la tabla tickets con
 * Supabase Realtime y vuelve a pedir la página al servidor (router.refresh), que lee
 * los datos con RLS. Así no duplicamos lógica en el cliente: la fuente de verdad sigue
 * siendo el Server Component. Varios eventos seguidos (p. ej. una importación) se
 * agrupan en un solo refresco.
 */
export function RealtimeRefresh({ channel }: { channel: string }) {
  const router = useRouter();

  useEffect(() => {
    const supabase = createClient();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let missed = false;
    let firstPendingAt = 0;
    const refresh = () => {
      firstPendingAt = 0;
      router.refresh();
    };

    // Con la pestaña oculta no se recarga nada: se apunta y se refresca una sola vez al volver.
    const schedule = () => {
      if (document.visibilityState === "hidden") {
        missed = true;
        return;
      }
      clearTimeout(timer);
      const now = Date.now();
      if (!firstPendingAt) firstPendingAt = now;
      const wait = Math.min(REFRESH_DEBOUNCE_MS, Math.max(0, firstPendingAt + REFRESH_MAX_WAIT_MS - now));
      timer = setTimeout(refresh, wait);
    };
    const onVisible = () => {
      if (document.visibilityState === "visible" && missed) {
        missed = false;
        refresh();
      }
    };
    document.addEventListener("visibilitychange", onVisible);

    const sub = supabase
      .channel(channel)
      .on("postgres_changes", { event: "*", schema: "public", table: "tickets" }, schedule)
      .subscribe();

    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      void supabase.removeChannel(sub);
    };
  }, [channel, router]);

  return null;
}
