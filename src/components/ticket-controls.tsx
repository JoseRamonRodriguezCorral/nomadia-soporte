"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { changeCategory, moveTicket, retryClassification } from "@/app/actions/tickets";
import { STATUS_LABELS, TICKET_STATUSES, type TicketStatus } from "@/lib/types";

export function StatusSelect({ ticketId, status }: { ticketId: string; status: TicketStatus }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  return (
    <label className="block text-sm">
      <span className="text-zinc-500">Estado</span>
      <select
        defaultValue={status}
        disabled={pending}
        onChange={(e) => {
          const next = e.target.value as TicketStatus;
          start(async () => {
            const r = await moveTicket(ticketId, next);
            setError(r.ok ? null : r.error);
            router.refresh();
          });
        }}
        className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-2 py-1.5"
      >
        {TICKET_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
      </select>
      {error && <span className="mt-1 block text-xs text-red-600">{error}</span>}
    </label>
  );
}

export function AdminTicketControls({
  ticketId, categoryId, categories, canRetry,
}: {
  ticketId: string;
  categoryId: string | null;
  categories: { id: string; name: string }[];
  canRetry: boolean;
}) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const router = useRouter();

  return (
    <div className="space-y-3 text-sm">
      <label className="block">
        <span className="text-zinc-500">Corregir categoría</span>
        <select
          defaultValue={categoryId ?? ""}
          disabled={pending}
          onChange={(e) => {
            const next = e.target.value;
            if (!next) return;
            start(async () => {
              const r = await changeCategory(ticketId, next);
              setMsg(r.ok ? { ok: true, text: r.message ?? "Guardado" } : { ok: false, text: r.error });
              router.refresh();
            });
          }}
          className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-2 py-1.5"
        >
          <option value="" disabled>Elegir…</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </label>
      {canRetry && (
        <button
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await retryClassification(ticketId);
              setMsg(r.ok ? { ok: true, text: r.message ?? "Clasificado" } : { ok: false, text: r.error });
              router.refresh();
            })
          }
          className="w-full rounded-lg bg-teal-700 px-3 py-1.5 font-medium text-white hover:bg-teal-800 disabled:opacity-60"
        >
          {pending ? "Clasificando…" : "Reintentar clasificación"}
        </button>
      )}
      {msg && <p className={msg.ok ? "text-emerald-700" : "text-red-600"}>{msg.text}</p>}
    </div>
  );
}
