/**
 * Rellena el resumen de una línea (ai_summary) de los tickets que ya estaban
 * clasificados antes de existir ese campo.
 *
 * SOLO escribe ai_summary: no toca la categoría, la confianza ni el responsable,
 * así que no pisa correcciones del admin ni cambia lo que ya estaba asignado.
 * Es idempotente: solo procesa los tickets con ai_summary vacío.
 *
 * Uso: npm run backfill:summaries
 */
import { createClient } from "@supabase/supabase-js";
import { classifyEmail } from "../src/lib/classifier/classify";
import type { CategoryDef } from "../src/lib/classifier/schema";
import { runQueue } from "../src/lib/tickets/queue";

(globalThis as { AI_SDK_LOG_WARNINGS?: boolean }).AI_SDK_LOG_WARNINGS = false;

const CONCURRENCY = Math.max(1, Number(process.env.CLASSIFY_CONCURRENCY) || 50);

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error("Faltan variables de Supabase en .env.local");
  const db = createClient(url, key, { auth: { persistSession: false } });

  const { data: cats, error: catErr } = await db.from("categories").select("id, name, description").order("sort_order");
  if (catErr) throw new Error(catErr.message);

  const { data: tickets, error } = await db
    .from("tickets")
    .select("id, external_id, from_name, from_email, subject, body")
    .eq("classification_status", "classified")
    .is("ai_summary", null);
  if (error) throw new Error(error.message);

  const pending = tickets ?? [];
  console.log(`Tickets sin resumen: ${pending.length}`);
  // Misma cola que la app: en paralelo y con reintentos automáticos (429 → esperar y repetir).
  const r = await runQueue(
    pending,
    async (t) => {
      const res = await classifyEmail(
        { fromName: t.from_name, fromEmail: t.from_email, subject: t.subject, body: t.body },
        cats as CategoryDef[],
      );
      if (!res.ok) {
        return res.retryAfterMs !== undefined
          ? { kind: "rate_limited" as const, error: res.error, retryAfterMs: res.retryAfterMs }
          : { kind: "failed" as const, error: res.error };
      }
      const { error: upErr } = await db.from("tickets").update({ ai_summary: res.data.summary }).eq("id", t.id).is("ai_summary", null);
      if (upErr) return { kind: "failed" as const, error: upErr.message };
      console.log(`${t.external_id ?? t.id} ${res.data.summary}`);
      return { kind: "done" as const };
    },
    {
      concurrency: CONCURRENCY,
      onFinalFailure: async (t, error) => console.log(`${t.external_id ?? t.id} ERROR ${error}`),
    },
  );
  const ok = r.done;
  const failed = r.failed;
  if (r.retries) console.log(`(${r.retries} reintentos automáticos)`);
  console.log(`\nResúmenes guardados: ${ok} · fallidos: ${failed}`);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
