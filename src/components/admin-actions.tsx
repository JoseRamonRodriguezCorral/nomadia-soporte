"use client";

import Link from "next/link";
import { useActionState, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  continueClassification,
  createTicketAction,
  deleteAllTicketsAction,
  importEmailsAction,
  retryAllFailed,
  type CreateTicketState,
} from "@/app/actions/tickets";

type Result = { ok: true; message?: string; remaining?: number } | { ok: false; error: string };

export function AdminActions({ hasFailed, hasPending, ticketCount }: { hasFailed: boolean; hasPending: boolean; ticketCount: number }) {
  const [pending, start] = useTransition();
  const [confirming, setConfirming] = useState(false);
  const [word, setWord] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const router = useRouter();

  // Ejecuta la acción y, mientras queden tickets en cola (límite de peticiones o
  // tiempo máximo de la función), sigue llamando hasta terminar.
  function run(fn: () => Promise<Result>) {
    setMsg(null);
    start(async () => {
      let r = await fn();
      for (let round = 0; r.ok && r.remaining && round < 30; round++) {
        setMsg({ ok: true, text: `${r.message ?? ""} — continuando…` });
        router.refresh();
        r = await continueClassification();
      }
      setMsg(r.ok ? { ok: true, text: r.message ?? "Hecho" } : { ok: false, text: r.error });
      router.refresh();
    });
  }

  function deleteAll() {
    setMsg(null);
    start(async () => {
      const r = await deleteAllTicketsAction(word);
      setMsg(r.ok ? { ok: true, text: r.message ?? "Hecho" } : { ok: false, text: r.error });
      if (r.ok) {
        setConfirming(false);
        setWord("");
      }
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex gap-2 text-sm">
        {hasPending && (
          <button disabled={pending} onClick={() => run(continueClassification)}
            className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 hover:bg-zinc-50 disabled:opacity-60">
            Continuar clasificación
          </button>
        )}
        {hasFailed && (
          <button disabled={pending} onClick={() => run(retryAllFailed)}
            className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 hover:bg-zinc-50 disabled:opacity-60">
            Reintentar sin clasificar
          </button>
        )}
        <button disabled={pending} onClick={() => run(importEmailsAction)}
          className="rounded-lg bg-teal-700 px-3 py-1.5 font-medium text-white hover:bg-teal-800 disabled:opacity-60">
          {pending ? "Procesando…" : "Importar correos"}
        </button>
        {ticketCount > 0 && !confirming && (
          <button disabled={pending} onClick={() => setConfirming(true)}
            className="rounded-lg border border-red-300 bg-white px-3 py-1.5 text-red-700 hover:bg-red-50 disabled:opacity-60">
            Borrar todos los tickets
          </button>
        )}
      </div>
      {confirming && (
        <div className="flex max-w-md flex-col items-end gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm">
          <p className="text-red-800">
            Se borrarán los {ticketCount} tickets y su historial. No se puede deshacer. Escribe <b>BORRAR</b> para confirmar.
          </p>
          <div className="flex gap-2">
            <input value={word} onChange={(e) => setWord(e.target.value)} placeholder="BORRAR" autoFocus
              className="w-28 rounded-lg border border-red-300 bg-white px-2 py-1" />
            <button disabled={pending || word.trim().toUpperCase() !== "BORRAR"} onClick={deleteAll}
              className="rounded-lg bg-red-600 px-3 py-1 font-medium text-white hover:bg-red-700 disabled:opacity-50">
              {pending ? "Borrando…" : "Borrar definitivamente"}
            </button>
            <button disabled={pending} onClick={() => { setConfirming(false); setWord(""); }}
              className="rounded-lg border border-zinc-300 bg-white px-3 py-1 hover:bg-zinc-50">
              Cancelar
            </button>
          </div>
        </div>
      )}
      {msg && <p className={`text-sm ${msg.ok ? "text-emerald-700" : "text-red-600"}`}>{msg.text}</p>}
    </div>
  );
}

const initial: CreateTicketState = { ok: false, message: null };

export function NewTicketForm() {
  const [state, action, pending] = useActionState(createTicketAction, initial);
  return (
    <section id="nuevo-ticket" className="scroll-mt-6 rounded-xl border border-zinc-200 bg-white p-5">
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
