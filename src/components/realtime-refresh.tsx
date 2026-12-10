"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { createClient } from "@/lib/supabase/client";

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
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(() => router.refresh(), 400);
    };

    const sub = supabase
      .channel(channel)
      .on("postgres_changes", { event: "*", schema: "public", table: "tickets" }, schedule)
      .subscribe();

    return () => {
      clearTimeout(timer);
      void supabase.removeChannel(sub);
    };
  }, [channel, router]);

  return null;
}
