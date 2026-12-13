import { createAdminClient } from "@/lib/supabase/admin";
import { classifyEmail } from "@/lib/classifier/classify";
import type { CategoryDef } from "@/lib/classifier/schema";
import { runQueue, type JobOutcome } from "@/lib/tickets/queue";
import emails from "../../../data/emails.json";
import type { ImportEmail } from "@/lib/tickets/import-file";

/**
 * Lógica de negocio de tickets que necesita la secret key (se salta RLS).
 * Quien llame a estas funciones DEBE haber comprobado antes que es admin
 * (las Server Actions lo hacen con requireAdmin()).
 */

type RawEmail = {
  id: string;
  received_at: string;
  from_name: string;
  from_email: string;
  subject: string;
  body: string;
};

/**
 * Llamadas simultáneas al LLM. Con el Gateway de pago no hay cupo de 5 peticiones/minuto, así que
 * por defecto se lanzan los 50 correos a la vez (CLASSIFY_CONCURRENCY lo cambia sin tocar código).
 * Si el proveedor devolviese 429, la cola sigue pausándose y reintentando (queue.ts).
 */
const CLASSIFY_CONCURRENCY = Math.max(1, Number(process.env.CLASSIFY_CONCURRENCY) || 50);

async function loadCategories(): Promise<CategoryDef[]> {
  const db = createAdminClient();
  const { data, error } = await db.from("categories").select("id, name, description").order("sort_order");
  if (error) throw new Error(`No se pudieron leer las categorías: ${error.message}`);
  return data as CategoryDef[];
}

type TicketRow = {
  id: string;
  from_name: string | null;
  from_email: string;
  subject: string;
  body: string;
  classification_status: string;
};

/** Tiempo de trabajo por llamada en el servidor (Vercel corta la función a los 300 s). */
export const CLASSIFY_BUDGET_MS = 200_000;

/**
 * Un intento de clasificación de un ticket. Si va bien, guarda el resultado (el
 * responsable lo asigna el trigger de la BD). Si falla, NO escribe nada: decide la cola
 * (límite de peticiones → esperar y repetir; otro error → repetir al final).
 */
async function attemptClassification(ticket: TicketRow, cats: CategoryDef[]): Promise<JobOutcome> {
  const result = await classifyEmail(
    { fromName: ticket.from_name, fromEmail: ticket.from_email, subject: ticket.subject, body: ticket.body },
    cats,
  );
  if (!result.ok) {
    return result.retryAfterMs !== undefined
      ? { kind: "rate_limited", error: result.error, retryAfterMs: result.retryAfterMs }
      : { kind: "failed", error: result.error };
  }

  const c = result.data;
  const db = createAdminClient();
  const { error } = await db
    .from("tickets")
    .update({
      classification_status: "classified",
      category_id: c.categoryId,
      ai_category_id: c.categoryId,
      ai_confidence: c.confidence,
      ai_reason: c.reason,
      ai_summary: c.summary,
      ai_model: c.model,
      ai_injection_suspected: c.injectionSuspected,
      ai_alternative_category_id: c.alternativeCategoryId,
      classification_error: null,
      classified_at: new Date().toISOString(),
    })
    .eq("id", ticket.id)
    .neq("classification_status", "classified"); // nunca pisa una clasificación/corrección previa
  return error ? { kind: "failed", error: error.message } : { kind: "done" };
}

/** Solo tras agotar los reintentos el ticket queda «Sin clasificar» (con botón de reintentar). */
async function markFailed(ticket: TicketRow, error: string) {
  await createAdminClient()
    .from("tickets")
    .update({ classification_status: "failed", classification_error: error.slice(0, 1000) })
    .eq("id", ticket.id)
    // Si otra ejecución en paralelo (p. ej. «Reintentar» + «Continuar») ya lo clasificó, no se pisa.
    .neq("classification_status", "classified");
}

export type ClassifyRunResult = { total: number; classified: number; failed: number; remaining: number; retries: number };

/**
 * Clasifica los tickets pendientes (y, si se pide, los fallidos) en paralelo con
 * reintentos automáticos. Con `budgetMs`, para de empezar trabajos nuevos al agotarlo
 * y devuelve cuántos quedan (siguen «pendientes») para continuar en otra llamada.
 */
export async function classifyPending(opts: { includeFailed?: boolean; onlyIds?: string[]; budgetMs?: number } = {}): Promise<ClassifyRunResult> {
  const db = createAdminClient();
  let query = db
    .from("tickets")
    .select("id, from_name, from_email, subject, body, classification_status")
    .in("classification_status", opts.includeFailed ? ["pending", "failed"] : ["pending"])
    .order("received_at");
  if (opts.onlyIds) query = query.in("id", opts.onlyIds);
  const { data, error } = await query;
  if (error) throw new Error(error.message);

  const tickets = (data ?? []) as TicketRow[];
  const categories = await loadCategories();
  const r = await runQueue(tickets, (t) => attemptClassification(t, categories), {
    concurrency: CLASSIFY_CONCURRENCY,
    deadline: opts.budgetMs ? Date.now() + opts.budgetMs : undefined,
    onFinalFailure: markFailed,
  });
  return { total: tickets.length, classified: r.done, failed: r.failed, remaining: r.remaining.length, retries: r.retries };
}

/** Clasifica un ticket concreto (alta manual o botón «Reintentar»), con los mismos reintentos. */
export async function classifyTicket(ticketId: string): Promise<{ ok: boolean; error?: string; queued?: boolean }> {
  const db = createAdminClient();
  const { data: t } = await db.from("tickets").select("classification_status").eq("id", ticketId).single();
  if (!t) return { ok: false, error: "Ticket no encontrado" };
  if (t.classification_status === "classified") return { ok: true };

  // Si estaba «fallido», vuelve a «pendiente» para que la cola lo procese.
  if (t.classification_status === "failed") {
    await db.from("tickets").update({ classification_status: "pending", classification_error: null }).eq("id", ticketId);
  }
  const r = await classifyPending({ onlyIds: [ticketId], budgetMs: 120_000 });
  if (r.classified) return { ok: true };
  if (r.remaining) return { ok: false, queued: true, error: "En cola por límite de peticiones" };
  const { data: after } = await db.from("tickets").select("classification_error").eq("id", ticketId).single();
  return { ok: false, error: after?.classification_error ?? "Error al clasificar" };
}

export type InsertEmailsResult = { inserted: number; skipped: number; conflicts: string[] };

/**
 * Parte de BD de la importación (sin clasificar), separada para poder probarla sin gastar llamadas al LLM.
 * Idempotente: `external_id` es UNIQUE y se inserta con ON CONFLICT DO NOTHING, así que importar dos veces
 * el mismo correo no crea dos tickets.
 *
 * Ojo con un caso distinto: un correo NUEVO que reutiliza el `id` de uno ya importado pero con otro
 * contenido. No se duplica ni se sobrescribe (se omite), pero tampoco se pierde en silencio: su id se
 * devuelve en `conflicts` para avisar al admin.
 */
export async function insertEmails(source: Array<RawEmail | ImportEmail>): Promise<InsertEmailsResult> {
  const db = createAdminClient();
  const rows = source.map((e) => ({
    external_id: e.id,
    source: "email" as const,
    from_name: e.from_name ?? null,
    from_email: e.from_email,
    subject: e.subject,
    body: e.body,
    received_at: e.received_at,
  }));

  // Conflictos: mismo external_id ya guardado con otro remitente/asunto/cuerpo.
  const conflicts: string[] = [];
  const norm = (v: string) => v.trim();
  for (let i = 0; i < rows.length; i += 100) {
    const chunk = rows.slice(i, i + 100);
    const { data: existing, error: exErr } = await db
      .from("tickets")
      .select("external_id, from_email, subject, body")
      .in("external_id", chunk.map((r) => r.external_id));
    if (exErr) throw new Error(`Error al comprobar duplicados: ${exErr.message}`);
    const byId = new Map((existing ?? []).map((e) => [e.external_id as string, e]));
    for (const r of chunk) {
      const old = byId.get(r.external_id);
      if (old && (norm(old.from_email) !== norm(r.from_email) || norm(old.subject) !== norm(r.subject) || norm(old.body) !== norm(r.body))) {
        conflicts.push(r.external_id);
      }
    }
  }

  const { data: inserted, error } = await db
    .from("tickets")
    .upsert(rows, { onConflict: "external_id", ignoreDuplicates: true })
    .select("id");
  if (error) throw new Error(`Error al importar: ${error.message}`);

  const n = inserted?.length ?? 0;
  return { inserted: n, skipped: rows.length - n, conflicts };
}

/**
 * Importa los correos de ejemplo (data/emails.json) o, con `opts.emails`, los de un archivo subido,
 * y después clasifica lo que esté pendiente o haya fallado. Idempotente (ver `insertEmails`).
 */
export async function importEmails(opts: { budgetMs?: number; emails?: ImportEmail[] } = {}) {
  const ins = await insertEmails(opts.emails ?? (emails as RawEmail[]));
  const classification = await classifyPending({ includeFailed: true, budgetMs: opts.budgetMs });
  return { ...ins, ...classification };
}

export type ManualTicketInput = {
  fromName: string | null;
  fromEmail: string;
  subject: string;
  body: string;
};

/** Alta manual: sigue el mismo camino que un correo (LLM + asignación). */
export async function createManualTicket(input: ManualTicketInput) {
  const db = createAdminClient();
  const { data, error } = await db
    .from("tickets")
    .insert({
      source: "manual",
      from_name: input.fromName,
      from_email: input.fromEmail,
      subject: input.subject,
      body: input.body,
      received_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  if (error || !data) throw new Error(`No se pudo crear el ticket: ${error?.message}`);

  const result = await classifyTicket(data.id);
  return { id: data.id as string, ...result };
}

/**
 * Borra TODOS los tickets (y, por cascada, su historial). Solo la llama una acción de admin.
 * Se hace con la clave de servidor porque los usuarios no tienen permiso de DELETE sobre tickets
 * (RLS): el borrado masivo es una operación de administración, nunca de un responsable.
 */
export async function deleteAllTickets(): Promise<{ deleted: number }> {
  const { error, count } = await createAdminClient()
    .from("tickets")
    .delete({ count: "exact" })
    .not("id", "is", null);
  if (error) throw new Error(`No se pudieron borrar los tickets: ${error.message}`);
  return { deleted: count ?? 0 };
}

/** Borra un ticket (y, por cascada, su historial). Devuelve false si no existía. */
export async function deleteTicket(ticketId: string): Promise<boolean> {
  const { error, count } = await createAdminClient().from("tickets").delete({ count: "exact" }).eq("id", ticketId);
  if (error) throw new Error(`No se pudo borrar el ticket: ${error.message}`);
  return (count ?? 0) > 0;
}
