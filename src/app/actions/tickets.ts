"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { TICKET_STATUSES, type TicketStatus } from "@/lib/types";
import { classifyPending, classifyTicket, createManualTicket, importEmails } from "@/lib/tickets/service";

type ActionResult = { ok: true; message?: string } | { ok: false; error: string };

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

export async function retryClassification(ticketId: string): Promise<ActionResult> {
  await requireAdmin();
  const r = await classifyTicket(ticketId);
  refresh(ticketId);
  return r.ok ? { ok: true, message: "Ticket clasificado" } : { ok: false, error: r.error ?? "Error al clasificar" };
}

export async function retryAllFailed(): Promise<ActionResult> {
  await requireAdmin();
  const r = await classifyPending();
  refresh();
  return { ok: true, message: `Reintentados ${r.total}: ${r.classified} clasificados, ${r.failed} siguen sin clasificar` };
}

export async function importEmailsAction(): Promise<ActionResult> {
  await requireAdmin();
  try {
    const r = await importEmails();
    refresh();
    return {
      ok: true,
      message: `Importados ${r.inserted} nuevos (${r.skipped} ya existían). Clasificados ${r.classified}/${r.total}${r.failed ? `, ${r.failed} sin clasificar` : ""}.`,
    };
  } catch (e: unknown) {
    return { ok: false, error: e instanceof Error ? e.message : "Error al importar" };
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
      : { ok: true, message: "Ticket creado, pero quedó sin clasificar (puedes reintentarlo)", ticketId: r.id };
  } catch (e: unknown) {
    return { ok: false, message: e instanceof Error ? e.message : "Error al crear el ticket" };
  }
}
