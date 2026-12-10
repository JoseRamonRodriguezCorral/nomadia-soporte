import { createAdminClient } from "@/lib/supabase/admin";
import { classifyEmail } from "@/lib/classifier/classify";
import type { CategoryDef } from "@/lib/classifier/schema";
import emails from "../../../data/emails.json";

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

/** Llamadas simultáneas al LLM: evita superar el tiempo máximo de una función. */
const CLASSIFY_CONCURRENCY = 6;

async function loadCategories(): Promise<CategoryDef[]> {
  const db = createAdminClient();
  const { data, error } = await db.from("categories").select("id, name, description").order("sort_order");
  if (error) throw new Error(`No se pudieron leer las categorías: ${error.message}`);
  return data as CategoryDef[];
}

/** Ejecuta `fn` sobre `items` con un máximo de `limit` tareas en paralelo. */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/**
 * Clasifica un ticket y guarda el resultado. El responsable lo asigna el
 * trigger de la BD a partir de la categoría. Solo actúa sobre tickets
 * pendientes o fallidos: nunca pisa una corrección hecha por el admin.
 */
export async function classifyTicket(
  ticketId: string,
  categories?: CategoryDef[],
): Promise<{ ok: boolean; error?: string }> {
  const db = createAdminClient();
  const cats = categories ?? (await loadCategories());

  const { data: ticket, error } = await db
    .from("tickets")
    .select("id, from_name, from_email, subject, body, classification_status")
    .eq("id", ticketId)
    .single();
  if (error || !ticket) return { ok: false, error: "Ticket no encontrado" };
  if (ticket.classification_status === "classified") return { ok: true };

  const result = await classifyEmail(
    { fromName: ticket.from_name, fromEmail: ticket.from_email, subject: ticket.subject, body: ticket.body },
    cats,
  );

  if (!result.ok) {
    await db
      .from("tickets")
      .update({ classification_status: "failed", classification_error: result.error.slice(0, 1000) })
      .eq("id", ticketId);
    return { ok: false, error: result.error };
  }

  const c = result.data;
  const { error: upErr } = await db
    .from("tickets")
    .update({
      classification_status: "classified",
      category_id: c.categoryId,
      ai_category_id: c.categoryId,
      ai_confidence: c.confidence,
      ai_reason: c.reason,
      ai_model: c.model,
      ai_injection_suspected: c.injectionSuspected,
      ai_alternative_category_id: c.alternativeCategoryId,
      classification_error: null,
      classified_at: new Date().toISOString(),
    })
    .eq("id", ticketId)
    .neq("classification_status", "classified"); // evita carreras entre dos reintentos
  if (upErr) return { ok: false, error: upErr.message };
  return { ok: true };
}

/** Clasifica todos los tickets pendientes o fallidos (o los indicados). */
export async function classifyPending(onlyIds?: string[]) {
  const db = createAdminClient();
  let query = db.from("tickets").select("id").in("classification_status", ["pending", "failed"]);
  if (onlyIds) query = query.in("id", onlyIds);
  const { data, error } = await query;
  if (error) throw new Error(error.message);

  const categories = await loadCategories();
  const results = await mapLimit(data ?? [], CLASSIFY_CONCURRENCY, (t) => classifyTicket(t.id, categories));
  return {
    total: results.length,
    classified: results.filter((r) => r.ok).length,
    failed: results.filter((r) => !r.ok).length,
  };
}

/**
 * Importa los correos de data/emails.json. Idempotente:
 * - `external_id` es UNIQUE y usamos ON CONFLICT DO NOTHING => no duplica.
 * - Después clasifica lo que esté pendiente o haya fallado.
 */
export async function importEmails() {
  const db = createAdminClient();
  const rows = (emails as RawEmail[]).map((e) => ({
    external_id: e.id,
    source: "email" as const,
    from_name: e.from_name,
    from_email: e.from_email,
    subject: e.subject,
    body: e.body,
    received_at: e.received_at,
  }));

  const { data: inserted, error } = await db
    .from("tickets")
    .upsert(rows, { onConflict: "external_id", ignoreDuplicates: true })
    .select("id");
  if (error) throw new Error(`Error al importar: ${error.message}`);

  const classification = await classifyPending();
  return { inserted: inserted?.length ?? 0, skipped: rows.length - (inserted?.length ?? 0), ...classification };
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
