"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { deleteTicketAction } from "@/app/actions/tickets";

/**
 * Eliminar UN ticket (solo admin; el servidor lo vuelve a comprobar).
 * Confirmación en dos pasos y sin diálogos nativos: primer clic -> "¿Seguro?", segundo clic -> borra.
 * - variant "row": compacto, para la lista del admin.
 * - variant "detail": botón completo, para la ficha del ticket (con `redirectTo` al terminar).
 */
export function DeleteTicketButton({
  ticketId,
  subject,
  variant = "row",
  redirectTo,
}: {
  ticketId: string;
  subject: string;
  variant?: "row" | "detail";
  redirectTo?: string;
}) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function remove() {
    setError(null);
    start(async () => {
      const r = await deleteTicketAction(ticketId);
      if (!r.ok) {
        setError(r.error);
        return;
      }
      setConfirming(false);
      if (redirectTo) router.push(redirectTo);
      else router.refresh();
    });
  }

  const base = variant === "detail" ? "px-3 py-1.5 text-sm" : "px-2 py-1 text-xs";

  if (!confirming) {
    return (
      <button
        type="button"
        onClick={() => setConfirming(true)}
        aria-label={`Eliminar el ticket «${subject}»`}
        className={`rounded-lg border border-red-200 bg-white text-red-700 hover:bg-red-50 ${base}`}
      >
        Eliminar
      </button>
    );
  }

  return (
    <span role="group" aria-label="Confirmar eliminación" className="inline-flex flex-wrap items-center gap-1.5">
      <span className={variant === "detail" ? "text-sm text-red-800" : "text-xs text-red-800"}>
        ¿Eliminar este ticket y su historial?
      </span>
      <button
        type="button"
        disabled={pending}
        onClick={remove}
        className={`rounded-lg bg-red-600 font-medium text-white hover:bg-red-700 disabled:opacity-60 ${base}`}
      >
        {pending ? "Eliminando…" : "Sí, eliminar"}
      </button>
      <button
        type="button"
        disabled={pending}
        onClick={() => { setConfirming(false); setError(null); }}
        className={`rounded-lg border border-zinc-300 bg-white hover:bg-zinc-50 ${base}`}
      >
        Cancelar
      </button>
      {error && <span role="alert" className="w-full text-xs text-red-600">{error}</span>}
    </span>
  );
}
