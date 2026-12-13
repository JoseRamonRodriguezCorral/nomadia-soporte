/**
 * Integración contra Supabase: la importación es idempotente y no pierde correos en silencio.
 * Usa `insertEmails` (solo la parte de BD, SIN llamar al LLM). Crea tickets con id "TEST-IMPORT-…"
 * y los borra al terminar. NO prueba el borrado masivo: contra la BD real borraría los datos de verdad.
 *
 * Uso: npm run test:db
 */
import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { insertEmails } from "@/lib/tickets/service";

const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
  auth: { persistSession: false },
});

const run = Date.now().toString(36);
const mail = (n: number, over: Record<string, string> = {}) => ({
  id: `TEST-IMPORT-${run}-${n}`,
  received_at: "2026-02-02T08:58:00+01:00",
  from_name: "Test",
  from_email: "test@nomadia.test",
  subject: `[TEST] importación ${n}`,
  body: `Cuerpo de prueba ${n}`,
  ...over,
});

const cleanup = () => admin.from("tickets").delete().like("external_id", `TEST-IMPORT-${run}-%`);
beforeAll(async () => void (await cleanup()));
afterAll(async () => void (await cleanup()));

const count = async () => {
  const { count: c } = await admin.from("tickets").select("id", { count: "exact", head: true }).like("external_id", `TEST-IMPORT-${run}-%`);
  return c ?? 0;
};

describe("insertEmails", () => {
  it("importar dos veces lo mismo NO duplica tickets", async () => {
    const batch = [mail(1), mail(2)];
    const first = await insertEmails(batch);
    expect(first).toEqual({ inserted: 2, skipped: 0, conflicts: [] });
    const second = await insertEmails(batch);
    expect(second).toEqual({ inserted: 0, skipped: 2, conflicts: [] });
    expect(await count()).toBe(2);
  });

  it("mezcla de nuevos y ya existentes: solo inserta los nuevos", async () => {
    const r = await insertEmails([mail(1), mail(3)]);
    expect(r).toEqual({ inserted: 1, skipped: 1, conflicts: [] });
    expect(await count()).toBe(3);
  });

  it("un correo nuevo con el id de otro ya importado pero distinto contenido se avisa y no pisa al original", async () => {
    const r = await insertEmails([mail(1, { subject: "[TEST] otro asunto", body: "Otro cuerpo" })]);
    expect(r.inserted).toBe(0);
    expect(r.conflicts).toEqual([`TEST-IMPORT-${run}-1`]);
    const { data } = await admin.from("tickets").select("subject").eq("external_id", `TEST-IMPORT-${run}-1`).single();
    expect(data?.subject).toBe("[TEST] importación 1");
    expect(await count()).toBe(3);
  });
});
