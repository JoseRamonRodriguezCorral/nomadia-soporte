import { generateText, NoObjectGeneratedError, Output, APICallError, RetryError } from "ai";
import {
  buildClassificationSchema,
  type CategoryDef,
  type Classification,
  type ClassificationOutput,
  type ClassifyResult,
  type EmailInput,
} from "./schema";
import { buildInstructions, buildUserPrompt } from "./prompt";

/**
 * Proveedor: Vercel AI Gateway. Con un id "proveedor/modelo" el AI SDK enruta
 * automáticamente por el Gateway (clave AI_GATEWAY_API_KEY en local; en Vercel
 * se autentica solo con OIDC). Así el modelo principal y el de respaldo pueden
 * ser de PROVEEDORES DISTINTOS: si uno cae, responde el otro.
 */
export const DEFAULT_MODEL = "openai/gpt-6-luna";
export const DEFAULT_FALLBACK_MODEL = "anthropic/claude-haiku-5.5,alibaba/qwen3.7-flash";

/** Si el modelo ve una alternativa plausible, la confianza no puede ser "de caso claro". */
export const AMBIGUOUS_CONFIDENCE_CAP = 0.8;

/**
 * Los modelos de razonamiento (OpenAI gpt-5 y posteriores, o-series) no admiten `temperature`.
 * A esos les pedimos esfuerzo de razonamiento bajo: clasificar en 4 categorías
 * no necesita más, y así la respuesta es más rápida y barata.
 */
export function isReasoningModel(modelId: string): boolean {
  return /^openai\/(gpt-([5-9]|\d{2})|o\d)/.test(modelId);
}

export function getModelId(): string {
  return process.env.LLM_MODEL?.trim() || DEFAULT_MODEL;
}

/** Principal + respaldo(s). LLM_FALLBACK_MODEL admite varios separados por comas. */
export function getModelChain(): string[] {
  const primary = getModelId();
  const raw = process.env.LLM_FALLBACK_MODEL ?? DEFAULT_FALLBACK_MODEL;
  const fallbacks = raw.split(",").map((m) => m.trim()).filter((m) => m && m !== primary);
  return [primary, ...new Set(fallbacks)];
}

/**
 * Modelos en "enfriamiento" por límite de peticiones (429): mientras dure, no se les
 * manda nada (no se malgastan peticiones) y se va directo al siguiente de la cadena.
 * Vive en memoria del proceso: sirve dentro de una importación, que es donde importa.
 */
const cooldownUntil = new Map<string, number>();

/**
 * Tope del enfriamiento. El proveedor suele pedir ~60 s, pero su límite es una ventana
 * deslizante y a menudo vuelve a admitir peticiones antes: con un tope corto "tanteamos"
 * cada pocos segundos. Si aún está saturado, cuesta un 429 rápido (sin tokens) y otra espera.
 */
export const MAX_COOLDOWN_MS = 15_000;

export function resetRateLimitState() {
  cooldownUntil.clear();
}

/** Si el error es un límite de peticiones, cuánto esperar (ms); si no, null. */
export function rateLimitRetryAfterMs(error: unknown): number | null {
  if (RetryError.isInstance(error)) return rateLimitRetryAfterMs(error.lastError);
  if (!APICallError.isInstance(error) || error.statusCode !== 429) return null;

  const header = error.responseHeaders?.["retry-after"];
  let seconds = header !== undefined ? Number(header) : NaN;
  if (!Number.isFinite(seconds)) {
    const m = /retry after (\d+)\s*s/i.exec(error.message);
    seconds = m ? Number(m[1]) : 30;
  }
  return Math.min(Math.max(seconds, 1), 65) * 1000;
}

/**
 * Clasifica un correo con el LLM (Vercel AI SDK).
 * Prueba el modelo principal y, si falla, el de respaldo.
 * Nunca lanza: devuelve { ok:false, error } para que el ticket quede "Sin clasificar".
 */
export async function classifyEmail(
  email: EmailInput,
  categories: CategoryDef[],
): Promise<ClassifyResult> {
  if (categories.length === 0) {
    return { ok: false, error: "No hay categorías configuradas" };
  }
  const ids = categories.map((c) => c.id) as [string, ...string[]];
  const schema = buildClassificationSchema(ids);
  const instructions = buildInstructions(categories);
  const prompt = buildUserPrompt(email);

  const errors: string[] = [];
  const chain = getModelChain();
  const available = chain.filter((m) => (cooldownUntil.get(m) ?? 0) <= Date.now());
  if (available.length === 0) {
    return { ok: false, error: "Límite de peticiones en todos los modelos", retryAfterMs: msUntilFirstModelFree(chain) };
  }
  let rateLimited = 0;

  for (const modelId of available) {
    try {
      const { output } = await generateText({
        model: modelId, // "proveedor/modelo" => Vercel AI Gateway
        instructions,
        prompt,
        output: Output.object({ schema, name: "ticket_classification" }),
        ...(isReasoningModel(modelId)
          ? { providerOptions: { openai: { reasoningEffort: "low" } } }
          : { temperature: 0 }),
        maxRetries: 1, // un reintento rápido para fallos de red/5xx; los 429 los gestiona la cola
      });

      // Doble validación: no entra en la BD nada que no haya pasado por Zod.
      const parsed = schema.safeParse(output);
      if (!parsed.success) {
        errors.push(`${modelId}: respuesta fuera de esquema`);
        continue;
      }

      return { ok: true, data: normalizeClassification(parsed.data, modelId) };
    } catch (error: unknown) {
      const retryAfter = rateLimitRetryAfterMs(error);
      if (retryAfter !== null) {
        rateLimited++;
        cooldownUntil.set(modelId, Date.now() + Math.min(retryAfter, MAX_COOLDOWN_MS));
      }
      errors.push(`${modelId}: ${describeError(error)}`);
    }
  }

  // Si TODOS los intentos fueron límite de peticiones, es una espera, no un fallo.
  return rateLimited === available.length
    ? { ok: false, error: errors.join(" | "), retryAfterMs: msUntilFirstModelFree(chain) }
    : { ok: false, error: errors.join(" | ") };
}

function msUntilFirstModelFree(chain: string[]): number {
  const now = Date.now();
  return Math.max(1000, Math.min(...chain.map((m) => (cooldownUntil.get(m) ?? now) - now)));
}

/**
 * Convierte la salida validada del modelo en lo que guardamos. Función pura (testeada).
 * Calibración: los LLM tienden a la sobreconfianza (casi todo 0.95). Si el propio
 * modelo reconoce otra categoría plausible, la confianza no puede pasar del tope.
 */
export function normalizeClassification(d: ClassificationOutput, modelId: string): Classification {
  const alternative =
    d.alternative_category !== "none" && d.alternative_category !== d.category ? d.alternative_category : null;

  let confidence = Math.round(d.confidence * 100) / 100;
  if (alternative && confidence > AMBIGUOUS_CONFIDENCE_CAP) {
    confidence = AMBIGUOUS_CONFIDENCE_CAP;
  }

  return {
    categoryId: d.category,
    confidence,
    reason: d.reason.trim(),
    summary: d.summary.trim().replace(/\s+/g, " "),
    analysis: d.analysis.trim(),
    alternativeCategoryId: alternative,
    injectionSuspected: d.injection_suspected,
    model: modelId,
  };
}

function describeError(error: unknown): string {
  if (NoObjectGeneratedError.isInstance(error)) {
    return "el modelo no devolvió una respuesta válida para el esquema";
  }
  if (RetryError.isInstance(error)) {
    return describeError(error.lastError);
  }
  if (APICallError.isInstance(error)) {
    if (error.statusCode === 429) return "límite de peticiones o cuota agotada (429)";
    if (error.statusCode === 401 || error.statusCode === 403) {
      return `sin autorización en el proveedor (${error.statusCode}): ${error.message.slice(0, 160)}`;
    }
    return `error de la API (${error.statusCode ?? "sin código"}): ${error.message.slice(0, 160)}`;
  }
  return error instanceof Error ? error.message.slice(0, 200) : String(error).slice(0, 200);
}
