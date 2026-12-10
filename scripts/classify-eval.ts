/**
 * Evaluación del clasificador SIN escribir en la base de datos.
 * Lee las categorías de Supabase (igual que la app) y clasifica los correos
 * de data/emails.json uno a uno, mostrando categoría, confianza y motivo.
 *
 * Uso:
 *   npm run classify:eval                          -> los 50 correos
 *   npm run classify:eval -- --only=MAIL-017,MAIL-021
 *   npm run classify:eval -- --model=gemini-3.5-flash-lite
 * Variables: EVAL_DELAY_MS (pausa entre llamadas, por defecto 500 ms).
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { classifyEmail, getModelChain } from "../src/lib/classifier/classify";
import type { CategoryDef } from "../src/lib/classifier/schema";
import { PROMPT_VERSION } from "../src/lib/classifier/prompt";

type RawEmail = {
  id: string;
  received_at: string;
  from_name: string;
  from_email: string;
  subject: string;
  body: string;
};

// Silenciar avisos del SDK en la evaluación (la salida debe ser legible)
(globalThis as { AI_SDK_LOG_WARNINGS?: boolean }).AI_SDK_LOG_WARNINGS = false;

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, ...v] = a.replace(/^--/, "").split("=");
    return [k, v.join("=")];
  }),
);
if (args.model) process.env.LLM_MODEL = args.model;

const delayMs = Number(process.env.EVAL_DELAY_MS ?? 500);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function loadCategories(): Promise<CategoryDef[]> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error("Faltan variables de Supabase en .env.local");
  const supabase = createClient(url, key, { auth: { persistSession: false } });
  const { data, error } = await supabase
    .from("categories")
    .select("id, name, description")
    .order("sort_order");
  if (error) throw new Error(`categories: ${error.message}`);
  return data;
}

async function main() {
  if (!process.env.AI_GATEWAY_API_KEY && !process.env.VERCEL_OIDC_TOKEN) {
    throw new Error("Falta AI_GATEWAY_API_KEY en .env.local");
  }
  const categories = await loadCategories();
  let emails: RawEmail[] = JSON.parse(readFileSync("data/emails.json", "utf8"));
  if (args.only) {
    const only = new Set(args.only.split(",").map((s) => s.trim().toUpperCase()));
    emails = emails.filter((e) => only.has(e.id));
  }

  // Etiquetas esperadas propias (opcional) para medir aciertos
  const expectedPath = "eval/expected.json";
  const expected: Record<string, string> = existsSync(expectedPath)
    ? JSON.parse(readFileSync(expectedPath, "utf8"))
    : {};

  const model = getModelChain().join("+");
  console.log(`Modelo: ${model} · prompt ${PROMPT_VERSION} · ${emails.length} correos\n`);

  const results: Array<Record<string, unknown>> = [];
  let hits = 0;
  let compared = 0;

  for (const [i, e] of emails.entries()) {
    const t0 = Date.now();
    const r = await classifyEmail(
      { fromName: e.from_name, fromEmail: e.from_email, subject: e.subject, body: e.body },
      categories,
    );
    const ms = Date.now() - t0;

    if (r.ok) {
      const exp = expected[e.id];
      const mark = exp ? (exp === r.data.categoryId ? "OK " : `X(${exp})`) : "   ";
      if (exp) {
        compared++;
        if (exp === r.data.categoryId) hits++;
      }
      console.log(
        `${e.id} ${mark} ${r.data.categoryId.padEnd(12)} ${r.data.confidence.toFixed(2)}` +
          `${r.data.alternativeCategoryId ? ` (alt: ${r.data.alternativeCategoryId})` : ""}` +
          `${r.data.injectionSuspected ? " [INYECCIÓN]" : ""}  ${e.subject}\n` +
          `          motivo: ${r.data.reason}`,
      );
      results.push({ id: e.id, subject: e.subject, ...r.data, ms });
      if (r.data.model !== getModelChain()[0]) console.log(`          (respaldo: ${r.data.model})`);
    } else {
      console.log(`${e.id} ERROR  ${r.error}`);
      results.push({ id: e.id, subject: e.subject, error: r.error, ms });
    }

    if (i < emails.length - 1) await sleep(delayMs);
  }

  const errors = results.filter((r) => "error" in r).length;
  const low = results.filter((r) => typeof r.confidence === "number" && r.confidence < 0.7).length;
  console.log(`\nResumen: ${results.length - errors} clasificados · ${errors} errores · ${low} con confianza < 0.70`);
  if (compared) console.log(`Aciertos frente a eval/expected.json: ${hits}/${compared} (${Math.round((hits / compared) * 100)}%)`);

  mkdirSync("eval/results", { recursive: true });
  const out = `eval/results/${model.replace(/[\/+]/g, "_")}-${PROMPT_VERSION}.json`;
  writeFileSync(out, JSON.stringify({ model, prompt: PROMPT_VERSION, date: new Date().toISOString(), results }, null, 2));
  console.log(`Resultados guardados en ${out}`);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
