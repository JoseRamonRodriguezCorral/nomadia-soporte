import Link from "next/link";
import { Suspense } from "react";
import { AppHeader } from "@/components/app-header";
import { AdminActions, NewTicketForm } from "@/components/admin-actions";
import { CategoryOwners } from "@/components/category-owners";
import { SmoothTicketsScroll } from "@/components/smooth-tickets-scroll";
import { DeleteTicketButton } from "@/components/delete-ticket-button";
import { RealtimeRefresh } from "@/components/realtime-refresh";
import { ClassificationBadge, ConfidenceBadge, ReviewBadge, StatusBadge, formatDate } from "@/components/badges";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { STATUS_LABELS, TICKET_STATUSES, needsReview, type Category, type Profile, type Ticket } from "@/lib/types";

// La importación clasifica decenas de correos: damos margen a la función en Vercel.
export const maxDuration = 300;

/**
 * Solo las columnas que pinta la lista: sin el cuerpo del correo (hasta 20.000 caracteres por
 * ticket) ni los textos largos del modelo, que solo hacen falta en el detalle.
 */
const LIST_COLUMNS =
  "id, external_id, subject, ai_summary, from_name, from_email, received_at, status, category_id, assignee_id, " +
  "classification_status, ai_category_id, ai_alternative_category_id, ai_confidence, ai_injection_suspected";
type ListTicket = Pick<
  Ticket,
  | "id" | "external_id" | "subject" | "ai_summary" | "from_name" | "from_email" | "received_at" | "status"
  | "category_id" | "assignee_id" | "classification_status" | "ai_category_id" | "ai_alternative_category_id"
  | "ai_confidence" | "ai_injection_suspected"
>;

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function AdminPage({ searchParams }: { searchParams: SearchParams }) {
  const profile = await requireAdmin();
  const sp = await searchParams;
  const f = {
    status: typeof sp.status === "string" ? sp.status : "",
    category: typeof sp.category === "string" ? sp.category : "",
    assignee: typeof sp.assignee === "string" ? sp.assignee : "",
    flag: typeof sp.flag === "string" ? sp.flag : "",
  };

  const supabase = await createClient();
  const [{ data: ticketRows }, { data: catRows }, { data: profileRows }] = await Promise.all([
    supabase.from("tickets").select(LIST_COLUMNS).order("received_at", { ascending: false }),
    supabase.from("categories").select("*").order("sort_order"),
    supabase.from("profiles").select("id, full_name, email, role").order("full_name"),
  ]);
  const tickets = (ticketRows ?? []) as unknown as ListTicket[];
  const categories = (catRows ?? []) as Category[];
  const owners = ((profileRows ?? []) as Profile[]).filter((p) => p.role === "owner");
  const catName = (id: string | null) => categories.find((c) => c.id === id)?.name ?? "—";
  const ownerName = (id: string | null) => owners.find((o) => o.id === id)?.full_name ?? "—";

  // ----- Resumen (sobre todos los tickets, sin filtros) -----
  const byStatus = Object.fromEntries(TICKET_STATUSES.map((s) => [s, tickets.filter((t) => t.status === s && t.assignee_id).length]));
  const unclassified = tickets.filter((t) => t.classification_status !== "classified").length;
  const toReview = tickets.filter(needsReview).length;
  // Clasificados cuya categoría no tiene responsable: no salen en ningún tablero. Se avisan aquí y
  // se reparten solos en cuanto se asigna un responsable a la categoría (trigger de la BD).
  const isUnassigned = (t: ListTicket) => t.classification_status === "classified" && !t.assignee_id;
  const unassigned = tickets.filter(isUnassigned).length;
  const classified = tickets.filter((t) => t.classification_status === "classified");
  const corrected = classified.filter((t) => t.ai_category_id && t.category_id !== t.ai_category_id).length;
  const withAlternative = tickets.filter((t) => t.classification_status === "classified" && t.ai_alternative_category_id).length;

  // ----- Lista filtrada -----
  const filtered = tickets.filter((t) =>
    (!f.status || (t.status === f.status && t.assignee_id)) &&
    (!f.category || t.category_id === f.category) &&
    (!f.assignee || t.assignee_id === f.assignee) &&
    (!f.flag ||
      (f.flag === "review" && needsReview(t)) ||
      (f.flag === "unclassified" && t.classification_status !== "classified") ||
      (f.flag === "unassigned" && isUnassigned(t)) ||
      (f.flag === "alternative" && t.classification_status === "classified" && !!t.ai_alternative_category_id) ||
      (f.flag === "corrected" && !!t.ai_category_id && t.category_id !== t.ai_category_id)),
  );

  return (
    <>
      <AppHeader profile={profile} />
      <main className="mx-auto w-full max-w-7xl flex-1 space-y-6 px-6 py-6">
        <RealtimeRefresh channel="admin-tickets" />
        <Suspense fallback={null}>
          <SmoothTicketsScroll />
        </Suspense>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold">Administración</h1>
            <p className="text-sm text-zinc-500">Todos los tickets, su estado y quién los tiene.</p>
          </div>
          <div className="flex flex-wrap items-start gap-2">
            <a
              href="#nuevo-ticket"
              className="rounded-lg border border-teal-700 bg-white px-3 py-1.5 text-sm font-medium text-teal-800 hover:bg-teal-50"
            >
              + Añadir correo a mano
            </a>
            <AdminActions
              hasFailed={tickets.some((t) => t.classification_status === "failed")}
              hasPending={tickets.some((t) => t.classification_status === "pending")}
              ticketCount={tickets.length}
            />
          </div>
        </div>

        {/* Resumen */}
        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-8">
          {TICKET_STATUSES.map((s) => (
            <Stat key={s} label={STATUS_LABELS[s]} value={byStatus[s]} href={`/admin?status=${s}#tickets`} />
          ))}
          <Stat label="Sin clasificar" value={unclassified} href="/admin?flag=unclassified#tickets" tone={unclassified ? "red" : undefined} />
          {unassigned > 0 && (
            <Stat label="Sin responsable" value={unassigned} hint="su categoría no tiene responsable" href="/admin?flag=unassigned#tickets" tone="red" />
          )}
          <Stat label="A revisar" value={toReview} href="/admin?flag=review#tickets" tone={toReview ? "orange" : undefined} />
          <Stat label="Con alternativa" value={withAlternative} hint="dudosos entre dos categorías" href="/admin?flag=alternative#tickets" />
          <Stat
            label="Corregidos por el admin"
            value={corrected}
            hint={`de ${classified.length} clasificados por la IA`}
            href="/admin?flag=corrected#tickets"
          />
        </section>

        <section className="overflow-x-auto rounded-xl border border-zinc-200 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-zinc-50 text-left text-xs text-zinc-500">
              <tr>
                <th className="px-4 py-2 font-medium">Responsable</th>
                <th className="px-4 py-2 font-medium">Categoría</th>
                {TICKET_STATUSES.map((s) => <th key={s} className="px-4 py-2 text-right font-medium">{STATUS_LABELS[s]}</th>)}
                <th className="px-4 py-2 text-right font-medium">Total</th>
              </tr>
            </thead>
            <tbody>
              {owners.map((o) => {
                const mine = tickets.filter((t) => t.assignee_id === o.id);
                return (
                  <tr key={o.id} className="border-t border-zinc-100">
                    <td className="px-4 py-2"><Link className="hover:text-teal-700" href={`/admin?assignee=${o.id}#tickets`}>{o.full_name}</Link></td>
                    <td className="px-4 py-2 text-zinc-500">{categories.filter((c) => c.owner_id === o.id).map((c) => c.name).join(", ") || "—"}</td>
                    {TICKET_STATUSES.map((s) => <td key={s} className="px-4 py-2 text-right tabular-nums">{mine.filter((t) => t.status === s).length}</td>)}
                    <td className="px-4 py-2 text-right font-medium tabular-nums">{mine.length}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>

        <CategoryOwners
          rows={categories.map((c) => ({
            id: c.id,
            name: c.name,
            ownerId: c.owner_id,
            tickets: tickets.filter((t) => t.category_id === c.id).length,
          }))}
          owners={owners.map((o) => ({ id: o.id, name: o.full_name }))}
        />

        {/* Filtros (formulario GET: los filtros quedan en la URL) */}
        <form id="tickets" action="/admin#tickets" className="scroll-mt-6 flex flex-wrap items-end gap-3 rounded-xl border border-zinc-200 bg-white p-4 text-sm">
          <Select name="status" label="Estado" value={f.status} options={TICKET_STATUSES.map((s) => [s, STATUS_LABELS[s]])} />
          <Select name="category" label="Categoría" value={f.category} options={categories.map((c) => [c.id, c.name])} />
          <Select name="assignee" label="Responsable" value={f.assignee} options={owners.map((o) => [o.id, o.full_name])} />
          <Select name="flag" label="Marcas" value={f.flag}
            options={[["review", "A revisar"], ["alternative", "Con alternativa (dudosos)"], ["unclassified", "Sin clasificar"], ["unassigned", "Sin responsable"], ["corrected", "Corregidos por admin"]]} />
          <button className="rounded-lg bg-zinc-900 px-4 py-1.5 font-medium text-white">Filtrar</button>
          <Link href="/admin#tickets" className="px-2 py-1.5 text-zinc-500 hover:text-zinc-900">Limpiar</Link>
          <span className="ml-auto text-zinc-500">{filtered.length} de {tickets.length} tickets</span>
        </form>

        {/* Lista */}
        <section className="overflow-x-auto rounded-xl border border-zinc-200 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-zinc-50 text-left text-xs text-zinc-500">
              <tr>
                <th className="px-4 py-2 font-medium">Ticket</th>
                <th className="px-4 py-2 font-medium">Remitente</th>
                <th className="px-4 py-2 font-medium">Recibido</th>
                <th className="px-4 py-2 font-medium">Categoría</th>
                <th className="px-4 py-2 font-medium">Responsable</th>
                <th className="px-4 py-2 font-medium">Estado</th>
                <th className="px-4 py-2 font-medium">Confianza</th>
                <th className="px-4 py-2 font-medium"><span className="sr-only">Acciones</span></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((t) => (
                <tr key={t.id} className="border-t border-zinc-100 align-top hover:bg-zinc-50">
                  <td className="px-4 py-2">
                    <Link href={`/tickets/${t.id}`} className="font-medium hover:text-teal-700">{t.subject}</Link>
                    {t.ai_summary && <div className="text-xs text-zinc-600">{t.ai_summary}</div>}
                    <div className="text-xs text-zinc-400">{t.external_id ?? "Alta manual"}</div>
                  </td>
                  <td className="px-4 py-2 text-zinc-600">{t.from_name ?? t.from_email}</td>
                  <td className="whitespace-nowrap px-4 py-2 text-zinc-500">{formatDate(t.received_at)}</td>
                  <td className="px-4 py-2">
                    {catName(t.category_id)}
                    {t.ai_category_id && t.category_id !== t.ai_category_id && (
                      <div className="text-xs text-sky-700">IA: {catName(t.ai_category_id)}</div>
                    )}
                    {t.ai_alternative_category_id && t.category_id === t.ai_category_id && (
                      <div className="text-xs text-zinc-400">alt.: {catName(t.ai_alternative_category_id)}</div>
                    )}
                  </td>
                  <td className="px-4 py-2">{ownerName(t.assignee_id)}</td>
                  <td className="px-4 py-2">{t.assignee_id ? (
                      <StatusBadge status={t.status} />
                    ) : isUnassigned(t) ? (
                      <span className="inline-flex rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700 ring-1 ring-red-200">Sin responsable</span>
                    ) : (
                      <ClassificationBadge ticket={t} />
                    )}</td>
                  <td className="px-4 py-2">
                    <span className="flex flex-wrap gap-1">
                      <ConfidenceBadge value={t.ai_confidence} />
                      {needsReview(t) && <ReviewBadge />}
                    </span>
                  </td>
                  <td className="px-4 py-2 text-right">
                    <DeleteTicketButton ticketId={t.id} subject={t.subject} />
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr><td colSpan={8} className="px-4 py-10 text-center text-zinc-400">
                  {tickets.length === 0 ? "Aún no hay tickets. Pulsa «Importar correos»." : "Ningún ticket coincide con los filtros."}
                </td></tr>
              )}
            </tbody>
          </table>
        </section>

        <NewTicketForm />
      </main>
    </>
  );
}

function Stat({ label, value, hint, href, tone }: { label: string; value: number | string; hint?: string; href: string; tone?: "red" | "orange" }) {
  const color = tone === "red" ? "text-red-700" : tone === "orange" ? "text-orange-700" : "text-zinc-900";
  return (
    <Link href={href} className="rounded-xl border border-zinc-200 bg-white p-4 hover:border-teal-600">
      {/* Etiqueta con altura fija de 2 líneas: así todos los números quedan a la misma altura */}
      <p className="h-8 text-xs leading-4 text-zinc-500">{label}</p>
      <p className={`mt-1 text-3xl font-semibold leading-none tabular-nums ${color}`}>{value}</p>
      {hint && <p className="mt-2 text-xs leading-4 text-zinc-400">{hint}</p>}
    </Link>
  );
}

function Select({ name, label, value, options }: { name: string; label: string; value: string; options: [string, string][] }) {
  return (
    <label className="block">
      <span className="text-xs text-zinc-500">{label}</span>
      <select name={name} defaultValue={value} className="mt-1 block rounded-lg border border-zinc-300 bg-white px-2 py-1.5">
        <option value="">Todos</option>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </label>
  );
}
