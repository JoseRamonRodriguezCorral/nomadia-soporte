"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { changeCategoryOwner } from "@/app/actions/tickets";

type Row = { id: string; name: string; ownerId: string | null; tickets: number };

/** Vista de admin: quién es responsable de cada categoría, con opción de cambiarlo. */
export function CategoryOwners({ rows, owners }: { rows: Row[]; owners: { id: string; name: string }[] }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const router = useRouter();

  return (
    <section className="rounded-xl border border-zinc-200 bg-white p-4 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-semibold">Responsables por categoría</h2>
        <p className="text-xs text-zinc-500">Al cambiarlo, todos los tickets de la categoría pasan al nuevo responsable.</p>
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {rows.map((r) => (
          <label key={r.id} className="block rounded-lg border border-zinc-100 p-3">
            <span className="block font-medium">{r.name}</span>
            <span className="text-xs text-zinc-400">{r.tickets} tickets</span>
            <select
              defaultValue={r.ownerId ?? ""}
              disabled={pending}
              onChange={(e) => {
                const next = e.target.value;
                if (!next || next === r.ownerId) return;
                const who = owners.find((o) => o.id === next)?.name ?? "el nuevo responsable";
                if (!window.confirm(`¿Pasar la categoría «${r.name}» y sus ${r.tickets} tickets a ${who}?`)) {
                  e.target.value = r.ownerId ?? "";
                  return;
                }
                start(async () => {
                  const res = await changeCategoryOwner(r.id, next);
                  setMsg(res.ok ? { ok: true, text: res.message ?? "Guardado" } : { ok: false, text: res.error });
                  router.refresh();
                });
              }}
              className="mt-2 w-full rounded-lg border border-zinc-300 bg-white px-2 py-1.5"
            >
              <option value="" disabled>Sin responsable</option>
              {owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          </label>
        ))}
      </div>
      {msg && <p className={`mt-3 text-xs ${msg.ok ? "text-emerald-700" : "text-red-700"}`}>{msg.text}</p>}
    </section>
  );
}
