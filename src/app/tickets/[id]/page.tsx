import Link from "next/link";
import { notFound } from "next/navigation";
import { AppHeader } from "@/components/app-header";
import { DeleteTicketButton } from "@/components/delete-ticket-button";
import { ClassificationBadge, ConfidenceBadge, ReviewBadge, StatusBadge, formatDate } from "@/components/badges";
import { AdminTicketControls, StatusSelect } from "@/components/ticket-controls";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { STATUS_LABELS, needsReview, type Category, type Profile, type Ticket, type TicketEvent, type TicketStatus } from "@/lib/types";

export default async function TicketPage({ params }: { params: Promise<{ id: string }> }) {
  const profile = await requireUser();
  const { id } = await params;
  const supabase = await createClient();

  // RLS: si el ticket no es suyo (y no es admin), la consulta no devuelve nada.
  const { data: ticket } = await supabase.from("tickets").select("*").eq("id", id).maybeSingle();
  if (!ticket) notFound();
  const t = ticket as Ticket;

  const [{ data: categories }, { data: profiles }, { data: events }] = await Promise.all([
    supabase.from("categories").select("*").order("sort_order"),
    supabase.from("profiles").select("id, full_name, email, role"),
    supabase.from("ticket_events").select("*").eq("ticket_id", id).order("created_at"),
  ]);
  const cats = (categories ?? []) as Category[];
  const people = (profiles ?? []) as Profile[];
  const catName = (cid: string | null) => cats.find((c) => c.id === cid)?.name ?? "—";
  const personName = (pid: string | null) => (pid ? people.find((p) => p.id === pid)?.full_name ?? "Usuario" : "Sistema");
  const isAdmin = profile.role === "admin";
  const corrected = t.ai_category_id && t.category_id !== t.ai_category_id;

  return (
    <>
      <AppHeader profile={profile} />
      <main className="mx-auto w-full max-w-5xl flex-1 px-6 py-6">
        <Link href={isAdmin ? "/admin" : "/board"} className="text-sm text-zinc-500 hover:text-zinc-900">← Volver</Link>

        <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs text-zinc-500">
              {t.external_id ?? "Alta manual"} · recibido {formatDate(t.received_at)}
            </p>
            <h1 className="mt-1 text-2xl font-semibold">{t.subject}</h1>
            {t.ai_summary && <p className="mt-1 text-sm text-zinc-600">{t.ai_summary}</p>}
          </div>
          <div className="flex items-center gap-2">
            <ClassificationBadge ticket={t} />
            {needsReview(t) && <ReviewBadge />}
            <StatusBadge status={t.status} />
          </div>
        </div>

        <div className="mt-6 grid gap-6 lg:grid-cols-3">
          {/* Correo original */}
          <section className="rounded-xl border border-zinc-200 bg-white p-5 lg:col-span-2">
            <h2 className="text-sm font-semibold text-zinc-500">Correo original</h2>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt className="text-zinc-500">De</dt>
              <dd>{t.from_name ? `${t.from_name} <${t.from_email}>` : t.from_email}</dd>
              <dt className="text-zinc-500">Asunto</dt>
              <dd>{t.subject}</dd>
              <dt className="text-zinc-500">Fecha</dt>
              <dd>{formatDate(t.received_at)}</dd>
              <dt className="text-zinc-500">Origen</dt>
              <dd>{t.source === "email" ? "Buzón de correo" : "Alta manual (admin)"}</dd>
            </dl>
            {/* El cuerpo se muestra como texto plano: React escapa el contenido (sin HTML del correo). */}
            <pre className="mt-4 whitespace-pre-wrap rounded-lg bg-zinc-50 p-4 font-sans text-sm leading-relaxed">{t.body}</pre>
          </section>

          <div className="space-y-6">
            {/* Gestión */}
            <section className="rounded-xl border border-zinc-200 bg-white p-5">
              <h2 className="text-sm font-semibold text-zinc-500">Gestión</h2>
              <p className="mt-3 text-sm"><span className="text-zinc-500">Responsable:</span> {t.assignee_id ? personName(t.assignee_id) : "—"}</p>
              <p className="mt-1 text-sm"><span className="text-zinc-500">Categoría:</span> {catName(t.category_id)}</p>
              {t.assignee_id && (isAdmin || t.assignee_id === profile.id) && (
                <div className="mt-3"><StatusSelect ticketId={t.id} status={t.status} /></div>
              )}
              {isAdmin && (
                <div className="mt-4 border-t border-zinc-100 pt-4">
                  <AdminTicketControls
                    ticketId={t.id}
                    categoryId={t.category_id}
                    categories={cats.map((c) => ({ id: c.id, name: c.name }))}
                    canRetry={t.classification_status !== "classified"}
                  />
                  <div className="mt-4 border-t border-zinc-100 pt-4">
                    <DeleteTicketButton ticketId={t.id} subject={t.subject} variant="detail" redirectTo="/admin" />
                  </div>
                </div>
              )}
            </section>

            {/* Clasificación */}
            <section className="rounded-xl border border-zinc-200 bg-white p-5">
              <h2 className="text-sm font-semibold text-zinc-500">Clasificación del modelo</h2>
              {t.classification_status === "classified" ? (
                <div className="mt-3 space-y-2 text-sm">
                  <p className="flex items-center gap-2">
                    <span className="font-medium">{catName(t.ai_category_id)}</span>
                    <ConfidenceBadge value={t.ai_confidence} />
                  </p>
                  <p className="text-zinc-700">{t.ai_reason}</p>
                  {t.ai_alternative_category_id && (
                    <p className="text-zinc-500">Alternativa plausible: {catName(t.ai_alternative_category_id)}</p>
                  )}
                  {t.ai_injection_suspected && (
                    <p className="rounded-lg bg-orange-50 px-3 py-2 text-orange-800">
                      El correo contiene instrucciones dirigidas al sistema. Se han ignorado y se ha clasificado por su contenido real.
                    </p>
                  )}
                  {corrected && (
                    <p className="rounded-lg bg-sky-50 px-3 py-2 text-sky-800">
                      Corregido por el administrador: {catName(t.ai_category_id)} → {catName(t.category_id)}
                    </p>
                  )}
                  <p className="text-xs text-zinc-400">Modelo: {t.ai_model}</p>
                </div>
              ) : t.classification_status === "failed" ? (
                <p className="mt-3 text-sm text-red-700">No se pudo clasificar: {t.classification_error}</p>
              ) : (
                <p className="mt-3 text-sm text-zinc-500">Pendiente de clasificar.</p>
              )}
            </section>

            {/* Historial */}
            <section className="rounded-xl border border-zinc-200 bg-white p-5">
              <h2 className="text-sm font-semibold text-zinc-500">Historial</h2>
              <ol className="mt-3 space-y-2 text-sm">
                {((events ?? []) as TicketEvent[]).map((e) => (
                  <li key={e.id} className="flex flex-col">
                    <span>{describeEvent(e, catName, personName)}</span>
                    <span className="text-xs text-zinc-400">{personName(e.actor_id)} · {formatDate(e.created_at)}</span>
                  </li>
                ))}
              </ol>
            </section>
          </div>
        </div>
      </main>
    </>
  );
}

function describeEvent(
  e: TicketEvent,
  catName: (id: string | null) => string,
  personName: (id: string | null) => string,
): string {
  switch (e.event_type) {
    case "created": return e.to_value === "manual" ? "Ticket creado manualmente" : "Correo importado";
    case "classified": return `Clasificado como ${catName(e.to_value)}`;
    case "classification_failed": return "Fallo al clasificar";
    case "category_changed": return `Categoría: ${catName(e.from_value)} → ${catName(e.to_value)}`;
    case "assignee_changed": return `Responsable de la categoría: ${personName(e.from_value)} → ${personName(e.to_value)}`;
    case "status_changed":
      return `Estado: ${STATUS_LABELS[e.from_value as TicketStatus] ?? e.from_value} → ${STATUS_LABELS[e.to_value as TicketStatus] ?? e.to_value}`;
  }
}
