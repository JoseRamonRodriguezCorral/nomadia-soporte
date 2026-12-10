"use client";

import Link from "next/link";
import { useActionState, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createTicketAction, importEmailsAction, retryAllFailed, type CreateTicketState } from "@/app/actions/tickets";

export function AdminActions({ hasFailed }: { hasFailed: boolean }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const router = useRouter();

  function run(fn: () => Promise<{ ok: true; message?: string } | { ok: false; error: string }>) {
    setMsg(null);
    start(async () => {
      const r = await fn();
      setMsg(r.ok ? { ok: true, text: r.message ?? "Hecho" } : { ok: false, text: r.error });
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex gap-2 text-sm">
        {hasFailed && (
          <button disabled={pending} onClick={() => run(retryAllFailed)}
            className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 hover:bg-zinc-50 disabled:opacity-60">
            Reintentar sin clasificar
          </button>
        )}
        <button disabled={pending} onClick={() => run(importEmailsAction)}
          className="rounded-lg bg-teal-700 px-3 py-1.5 font-medium text-white hover:bg-teal-800 disabled:opacity-60">
          {pending ? "Procesando… (puede tardar ~1 min)" : "Importar correos"}
        </button>
      </div>
      {msg && <p className={`text-sm ${msg.ok ? "text-emerald-700" : "text-red-600"}`}>{msg.text}</p>}
    </div>
  );
}

const initial: CreateTicketState = { ok: false, message: null };

export function NewTicketForm() {
  const [state, action, pending] = useActionState(createTicketAction, initial);
  return (
    <section className="rounded-xl border border-zinc-200 bg-white p-5">
      <h2 className="font-semibold">Nuevo ticket</h2>
      <p className="text-sm text-zinc-500">Se clasifica con el LLM y se asigna al responsable, igual que un correo.</p>
      <form action={action} className="mt-4 grid gap-3 text-sm md:grid-cols-2">
        <label className="block">
          <span className="text-zinc-500">Nombre del remitente</span>
          <input name="fromName" className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-1.5" />
        </label>
        <label className="block">
          <span className="text-zinc-500">Email del remitente *</span>
          <input name="fromEmail" type="email" required className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-1.5" />
        </label>
        <label className="block md:col-span-2">
          <span className="text-zinc-500">Asunto *</span>
          <input name="subject" required className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-1.5" />
        </label>
        <label className="block md:col-span-2">
          <span className="text-zinc-500">Cuerpo *</span>
          <textarea name="body" required rows={5} className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-1.5" />
        </label>
        <div className="flex items-center gap-3 md:col-span-2">
          <button disabled={pending} className="rounded-lg bg-teal-700 px-4 py-1.5 font-medium text-white hover:bg-teal-800 disabled:opacity-60">
            {pending ? "Clasificando…" : "Crear ticket"}
          </button>
          {state.message && (
            <span className={state.ok ? "text-emerald-700" : "text-red-600"}>
              {state.message}{" "}
              {state.ticketId && <Link className="underline" href={`/tickets/${state.ticketId}`}>Ver ticket</Link>}
            </span>
          )}
        </div>
      </form>
    </section>
  );
}
