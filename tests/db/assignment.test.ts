/**
 * Integración contra Supabase: la asignación y los permisos viven en la BD
 * (triggers + RLS), así que se prueban ahí. Crea UN ticket temporal "[TEST]"
 * y lo borra al terminar (sus eventos se borran en cascada).
 *
 * Uso: npm run test:db   (necesita .env.local y los usuarios demo de seed:users)
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const secret = process.env.SUPABASE_SECRET_KEY!;
const publishable = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
const password = process.env.DEMO_PASSWORD ?? "Nomadia2026!";

const admin = createClient(url, secret, { auth: { persistSession: false } });

async function signIn(email: string): Promise<SupabaseClient> {
  const c = createClient(url, publishable, { auth: { persistSession: false } });
  const { error } = await c.auth.signInWithPassword({ email, password });
  if (error) throw new Error(`login ${email}: ${error.message}`);
  return c;
}

let ticketId = "";
let owners: Record<string, string> = {};

beforeAll(async () => {
  const { data: cats, error } = await admin.from("categories").select("id, owner_id");
  if (error) throw new Error(error.message);
  owners = Object.fromEntries(cats.map((c) => [c.id, c.owner_id as string]));

  const { data, error: insErr } = await admin
    .from("tickets")
    .insert({
      source: "manual",
      from_email: "test@nomadia.test",
      subject: "[TEST] ticket temporal de pruebas automáticas",
      body: "Se borra al terminar el test.",
      received_at: new Date().toISOString(),
      category_id: "billing",
    })
    .select("id, assignee_id, status")
    .single();
  if (insErr) throw new Error(insErr.message);
  ticketId = data.id;
});

afterAll(async () => {
  if (ticketId) await admin.from("tickets").delete().eq("id", ticketId);
});

describe("asignación (triggers)", () => {
  it("al crear un ticket con categoría, se asigna al responsable de esa categoría y entra como «Nuevo»", async () => {
    const { data } = await admin.from("tickets").select("assignee_id, status").eq("id", ticketId).single();
    expect(data?.assignee_id).toBe(owners.billing);
    expect(data?.status).toBe("new");
  });

  it("si cambia la categoría, cambia el responsable y queda en el historial", async () => {
    await admin.from("tickets").update({ category_id: "tech_support" }).eq("id", ticketId);
    const { data } = await admin.from("tickets").select("assignee_id").eq("id", ticketId).single();
    expect(data?.assignee_id).toBe(owners.tech_support);

    const { data: events } = await admin
      .from("ticket_events")
      .select("event_type, from_value, to_value")
      .eq("ticket_id", ticketId);
    expect(events).toContainEqual({ event_type: "category_changed", from_value: "billing", to_value: "tech_support" });
  });
});

describe("permisos (RLS)", () => {
  it("un responsable NO ve ni mueve tickets de otro", async () => {
    const lucia = await signIn("lucia.ferrer@nomadia.test"); // reservas
    const { data: seen } = await lucia.from("tickets").select("id").eq("id", ticketId);
    expect(seen).toEqual([]);
    const { data: moved } = await lucia.from("tickets").update({ status: "resolved" }).eq("id", ticketId).select("id");
    expect(moved).toEqual([]);
  });

  it("su responsable lo ve y lo mueve, pero no puede cambiarle la categoría", async () => {
    const dani = await signIn("dani.pons@nomadia.test"); // soporte técnico
    const { data: moved } = await dani.from("tickets").update({ status: "in_progress" }).eq("id", ticketId).select("status");
    expect(moved).toEqual([{ status: "in_progress" }]);

    const { error } = await dani.from("tickets").update({ category_id: "billing" }).eq("id", ticketId);
    expect(error?.message).toContain("Solo el administrador");
  });

  it("un responsable no puede tocar los campos de la IA (grants por columna)", async () => {
    const dani = await signIn("dani.pons@nomadia.test");
    const { error } = await dani.from("tickets").update({ ai_confidence: 1 }).eq("id", ticketId);
    expect(error).not.toBeNull();
  });

  it("un responsable no puede cambiar el responsable de una categoría", async () => {
    const dani = await signIn("dani.pons@nomadia.test");
    const { data } = await dani.from("categories").update({ owner_id: owners.billing }).eq("id", "tech_support").select("id");
    expect(data ?? []).toEqual([]);
    const { data: still } = await admin.from("categories").select("owner_id").eq("id", "tech_support").single();
    expect(still?.owner_id).toBe(owners.tech_support);
  });
});
