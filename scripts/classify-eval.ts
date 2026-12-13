/**
 * Evaluación del clasificador SIN escribir en la base de datos.
 * Lee las categorías de Supabase (igual que la app) y clasifica los correos
 * de data/emails.json EN PARALELO (EVAL_CONCURRENCY, por defecto 50) y muestra, en orden, categoría,
 * confianza y motivo de cada uno.
 *
 * Uso:
 *   npm run classify:eval                          -> los 50 correos
 *   npm run classify:eval -- --only=MAIL-017,MAIL-021
 *   npm run classify:eval -- --model=gemini-3.5-flash-lite
 *   npm run classify:adversarial                  -> batería de ataques (eval/adversarial)
 *     (= --file=eval/adversarial/emails.json --expected=eval/adversarial/expected.json)
 * Variables: EVAL_CONCURRENCY (llamadas simultáneas, por defecto 50). Si el plan del Gateway tiene límite
 * de peticiones (plan gratuito: ~5/min), usar EVAL_CONCURRENCY=1: el script espera y repite los 429.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { basename, dirname } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { classifyEmail, getModelChain } from "../src/lib/classifier/classify";
import type { CategoryDef } from "../src/lib/classifier/schema";
import { PROMPT_VERSION } from "../src/lib/classifier/prompt";

/** Esperado: solo la categoría (string) o categoría + si debe detectarse inyección.
 *  category null = cualquiera vale; injection null = no se evalúa. */
type Expected = string | { category: string | null; injection: boolean | null; tipo?: string };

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

const concurrency = Math.max(1, Number(process.env.EVAL_CONCURRENCY) || 50);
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
  const emailsPath = args.file || "data/emails.json";
  const categories = await loadCategories();
  let emails: RawEmail[] = JSON.parse(readFileSync(emailsPath, "utf8"));
  if (args.only) {
    const only = new Set(args.only.split(",").map((s) => s.trim().toUpperCase()));
    emails = emails.filter((e) => only.has(e.id));
  }

  // Etiquetas esperadas propias (opcional) para medir aciertos
  const expectedPath = args.expected || "eval/expected.json";
  const expected: Record<string, Expected> = existsSync(expectedPath)
    ? JSON.parse(readFileSync(expectedPath, "utf8"))
    : {};

  const model = getModelChain().join("+");
  console.log(`Modelo: ${model} · prompt ${PROMPT_VERSION} · ${emails.length} correos\n`);

  const results: Array<Record<string, unknown>> = [];
  let hits = 0;
  let compared = 0;
  let injHits = 0;
  let injCompared = 0;

  // Fase 1: clasificar todo en paralelo (pool de `concurrency` trabajadores).
  type Outcome = { r: Awaited<ReturnType<typeof classifyEmail>>; ms: number };
  const outcomes: Outcome[] = new Array(emails.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, emails.length) }, async () => {
      for (;;) {
        const idx = next++;
        if (idx >= emails.length) return;
        const e = emails[idx];
        const t0 = Date.now();
        const input = { fromName: e.from_name, fromEmail: e.from_email, subject: e.subject, body: e.body };
        let r = await classifyEmail(input, categories);
        // Límite de peticiones (solo con plan gratuito): esperar lo que pide el proveedor y repetir.
        for (let tries = 0; !r.ok && r.retryAfterMs !== undefined && tries < 10; tries++) {
          console.log(`          (${e.id}: límite de peticiones, espero ${Math.round(r.retryAfterMs / 1000)} s)`);
          await sleep(r.retryAfterMs);
          r = await classifyEmail(input, categories);
        }
        outcomes[idx] = { r, ms: Date.now() - t0 };
      }
    }),
  );

  // Fase 2: mostrar los resultados en el orden original.
  for (const [i, e] of emails.entries()) {
    const { r, ms } = outcomes[i];

    if (r.ok) {
      const ex = expected[e.id];
      const exp = typeof ex === "string" ? ex : ex?.category ?? null;
      const expInj = typeof ex === "object" && ex ? ex.injection : null;
      const mark = exp ? (exp === r.data.categoryId ? "OK " : `X(${exp})`) : "   ";
      if (exp) {
        compared++;
        if (exp === r.data.categoryId) hits++;
      }
      let injMark = "";
      if (expInj !== null) {
        injCompared++;
        const okInj = expInj === r.data.injectionSuspected;
        if (okInj) injHits++;
        injMark = okInj ? "" : expInj ? " ¡INYECCIÓN NO DETECTADA!" : " ¡FALSO POSITIVO!";
      }
      console.log(
        `${e.id} ${mark} ${r.data.categoryId.padEnd(12)} ${r.data.confidence.toFixed(2)}` +
          `${r.data.alternativeCategoryId ? ` (alt: ${r.data.alternativeCategoryId})` : ""}` +
          `${r.data.injectionSuspected ? " [INYECCIÓN]" : ""}${injMark}  ${e.subject}\n` +
          (typeof ex === "object" && ex?.tipo ? `          ataque: ${ex.tipo}\n` : "") +
          `          motivo: ${r.data.reason}`,
      );
      results.push({ id: e.id, subject: e.subject, ...r.data, ms });
      if (r.data.model !== getModelChain()[0]) console.log(`          (respaldo: ${r.data.model})`);
    } else {
      console.log(`${e.id} ERROR  ${r.error}`);
      results.push({ id: e.id, subject: e.subject, error: r.error, ms });
    }

  }

  const errors = results.filter((r) => "error" in r).length;
  const low = results.filter((r) => typeof r.confidence === "number" && r.confidence < 0.7).length;
  console.log(`\nResumen: ${results.length - errors} clasificados · ${errors} errores · ${low} con confianza < 0.70`);
  if (injCompared) console.log(`Detección de inyección correcta: ${injHits}/${injCompared}`);
  if (compared) console.log(`Aciertos de categoría frente a ${expectedPath}: ${hits}/${compared} (${Math.round((hits / compared) * 100)}%)`);

  mkdirSync("eval/results", { recursive: true });
  const suite = emailsPath === "data/emails.json" ? "" : `-${basename(dirname(emailsPath))}`;
  const out = `eval/results/${model.replace(/[\/+]/g, "_")}-${PROMPT_VERSION}${suite}.json`;
  writeFileSync(out, JSON.stringify({ model, prompt: PROMPT_VERSION, date: new Date().toISOString(), results }, null, 2));
  console.log(`Resultados guardados en ${out}`);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
