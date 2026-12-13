"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { MAX_IMPORT_BYTES, parseEmailsFile } from "@/lib/tickets/import-file";
import { TICKET_STATUSES, type TicketStatus } from "@/lib/types";
import {
  CLASSIFY_BUDGET_MS,
  classifyPending,
  classifyTicket,
  createManualTicket,
  deleteAllTickets,
  deleteTicket,
  importEmails,
  type ClassifyRunResult,
} from "@/lib/tickets/service";

type ActionResult = { ok: true; message?: string; remaining?: number } | { ok: false; error: string };

function progressMessage(r: ClassifyRunResult, prefix = ""): string {
  const parts = [`${prefix}Clasificados ${r.classified}`];
  if (r.remaining) parts.push(`quedan ${r.remaining} en cola (límite de peticiones, se continúa solo)`);
  if (r.failed) parts.push(`${r.failed} sin clasificar tras varios intentos`);
  return parts.join(" · ");
}

/** Resumen de una importación: nuevos, ya existentes y (si los hay) correos con id repetido pero contenido distinto. */
function importSummary(r: { inserted: number; skipped: number; conflicts: string[] }): string {
  const base = `${r.inserted} nuevos (${r.skipped} ya existían)`;
  if (!r.conflicts.length) return base;
  const ids = r.conflicts.slice(0, 3).join(", ") + (r.conflicts.length > 3 ? "…" : "");
  return `${base} · ${r.conflicts.length} NO importados: su id ya existe con otro contenido (${ids})`;
}

function refresh(ticketId?: string) {
  revalidatePath("/board");
  revalidatePath("/admin");
  if (ticketId) revalidatePath(`/tickets/${ticketId}`);
}

/**
 * Mover un ticket de columna. Se hace con la SESIÓN DEL USUARIO:
 * RLS garantiza que un responsable solo puede mover sus propios tickets
 * y el trigger registra el cambio en ticket_events con su id.
 */
export async function moveTicket(ticketId: string, status: TicketStatus): Promise<ActionResult> {
  await requireUser();
  if (!TICKET_STATUSES.includes(status)) return { ok: false, error: "Estado no válido" };

  const supabase = await createClient();
  const { data, error } = await supabase.from("tickets").update({ status }).eq("id", ticketId).select("id");
  if (error) return { ok: false, error: error.message };
  if (!data?.length) return { ok: false, error: "No tienes permiso sobre este ticket" };
  refresh(ticketId);
  return { ok: true };
}

/** Corrección de categoría por el admin. El responsable cambia con ella (trigger). */
export async function changeCategory(ticketId: string, categoryId: string): Promise<ActionResult> {
  await requireAdmin();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("tickets")
    .update({ category_id: categoryId })
    .eq("id", ticketId)
    .select("id");
  if (error) return { ok: false, error: error.message };
  if (!data?.length) return { ok: false, error: "Ticket no encontrado" };
  refresh(ticketId);
  return { ok: true, message: "Categoría actualizada" };
}

/**
 * Cambio de responsable de una categoría (opcional del enunciado). Con la sesión del admin:
 * RLS y el grant de columna solo le permiten tocar owner_id. La BD valida que el nuevo
 * responsable tenga rol "owner" y reasigna todos los tickets de la categoría (trigger).
 */
export async function changeCategoryOwner(categoryId: string, ownerId: string): Promise<ActionResult> {
  await requireAdmin();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("categories")
    .update({ owner_id: ownerId })
    .eq("id", categoryId)
    .select("id");
  if (error) return { ok: false, error: error.message };
  if (!data?.length) return { ok: false, error: "Categoría no encontrada" };
  refresh();
  return { ok: true, message: "Responsable actualizado y tickets reasignados" };
}

export async function retryClassification(ticketId: string): Promise<ActionResult> {
  await requireAdmin();
  const r = await classifyTicket(ticketId);
  refresh(ticketId);
  if (r.ok) return { ok: true, message: "Ticket clasificado" };
  return r.queued ? { ok: true, message: "En cola por límite de peticiones", remaining: 1 } : { ok: false, error: r.error ?? "Error al clasificar" };
}

export async function retryAllFailed(): Promise<ActionResult> {
  await requireAdmin();
  const r = await classifyPending({ includeFailed: true, budgetMs: CLASSIFY_BUDGET_MS });
  refresh();
  return { ok: true, message: progressMessage(r), remaining: r.remaining };
}

/**
 * Continúa la clasificación de los pendientes. La vista de admin la llama en bucle
 * mientras queden tickets en cola, así una importación grande nunca depende de que
 * todo quepa en una sola ejecución de la función (máx. 300 s en Vercel).
 */
export async function continueClassification(): Promise<ActionResult> {
  await requireAdmin();
  const r = await classifyPending({ budgetMs: CLASSIFY_BUDGET_MS });
  refresh();
  return { ok: true, message: progressMessage(r), remaining: r.remaining };
}

export async function importEmailsAction(): Promise<ActionResult> {
  await requireAdmin();
  try {
    const r = await importEmails({ budgetMs: CLASSIFY_BUDGET_MS });
    refresh();
    return {
      ok: true,
      message: progressMessage(r, `Importados ${importSummary(r)} · `),
      remaining: r.remaining,
    };
  } catch (e: unknown) {
    return { ok: false, error: e instanceof Error ? e.message : "Error al importar" };
  }
}

/**
 * Borrado masivo: solo admin (se comprueba en el servidor, no en el botón) y con una palabra de
 * confirmación para que no se pueda disparar por accidente. El historial se borra en cascada.
 */
export async function deleteAllTicketsAction(confirmation: string): Promise<ActionResult> {
  await requireAdmin();
  if (confirmation.trim().toUpperCase() !== "BORRAR") return { ok: false, error: "Escribe BORRAR para confirmar" };
  try {
    const { deleted } = await deleteAllTickets();
    refresh();
    return { ok: true, message: `Borrados ${deleted} tickets. «Importar correos» los vuelve a cargar.` };
  } catch (e: unknown) {
    return { ok: false, error: e instanceof Error ? e.message : "Error al borrar" };
  }
}

/** Elimina un ticket concreto. Solo admin (se comprueba aquí, no en el botón); el id se valida como UUID. */
export async function deleteTicketAction(ticketId: string): Promise<ActionResult> {
  await requireAdmin();
  const id = z.uuid().safeParse(ticketId);
  if (!id.success) return { ok: false, error: "Identificador de ticket no válido" };
  try {
    const existed = await deleteTicket(id.data);
    if (!existed) return { ok: false, error: "El ticket ya no existe" };
    refresh();
    return { ok: true, message: "Ticket eliminado" };
  } catch (e: unknown) {
    return { ok: false, error: e instanceof Error ? e.message : "Error al eliminar" };
  }
}

/**
 * Importar correos desde un archivo JSON elegido por el admin (mismo formato que data/emails.json).
 * Seguridad: solo admin; tamaño máximo; el contenido se valida con Zod antes de tocar la base de datos.
 * Idempotente igual que la importación de ejemplo: el `id` de cada correo es su `external_id`.
 */
export async function importFileAction(formData: FormData): Promise<ActionResult> {
  await requireAdmin();
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "Elige un archivo .json" };
  if (file.size > MAX_IMPORT_BYTES) return { ok: false, error: "El archivo pesa más de 1 MB" };

  const parsed = parseEmailsFile(await file.text());
  if (!parsed.ok) return { ok: false, error: parsed.error };
  try {
    const r = await importEmails({ budgetMs: CLASSIFY_BUDGET_MS, emails: parsed.emails });
    refresh();
    return {
      ok: true,
      message: progressMessage(r, `Archivo «${file.name}»: ${importSummary(r)} · `),
      remaining: r.remaining,
    };
  } catch (e: unknown) {
    return { ok: false, error: e instanceof Error ? e.message : "Error al importar el archivo" };
  }
}

const manualTicketSchema = z.object({
  fromName: z.string().trim().max(120).optional(),
  fromEmail: z.email("Email del remitente no válido"),
  subject: z.string().trim().min(1, "El asunto es obligatorio").max(300),
  body: z.string().trim().min(1, "El cuerpo es obligatorio").max(20000),
});

export type CreateTicketState = { ok: boolean; message: string | null; ticketId?: string };

export async function createTicketAction(_prev: CreateTicketState, formData: FormData): Promise<CreateTicketState> {
  await requireAdmin();
  const parsed = manualTicketSchema.safeParse({
    fromName: formData.get("fromName") || undefined,
    fromEmail: formData.get("fromEmail"),
    subject: formData.get("subject"),
    body: formData.get("body"),
  });
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Datos no válidos" };

  try {
    const r = await createManualTicket({ ...parsed.data, fromName: parsed.data.fromName ?? null });
    refresh(r.id);
    return r.ok
      ? { ok: true, message: "Ticket creado y clasificado", ticketId: r.id }
      : r.queued
        ? { ok: true, message: "Ticket creado; en cola por límite de peticiones (pulsa «Continuar clasificación»)", ticketId: r.id }
        : { ok: true, message: "Ticket creado, pero quedó sin clasificar (puedes reintentarlo)", ticketId: r.id };
  } catch (e: unknown) {
    return { ok: false, message: e instanceof Error ? e.message : "Error al crear el ticket" };
  }
}
