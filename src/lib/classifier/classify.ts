import { generateText, NoObjectGeneratedError, Output, APICallError, RetryError } from "ai";
import { buildClassificationSchema, type CategoryDef, type ClassifyResult, type EmailInput } from "./schema";
import { buildInstructions, buildUserPrompt } from "./prompt";

/**
 * Proveedor: Vercel AI Gateway. Con un id "proveedor/modelo" el AI SDK enruta
 * automáticamente por el Gateway (clave AI_GATEWAY_API_KEY en local; en Vercel
 * se autentica solo con OIDC). Así el modelo principal y el de respaldo pueden
 * ser de PROVEEDORES DISTINTOS: si uno cae, responde el otro.
 */
export const DEFAULT_MODEL = "openai/gpt-5-mini";
export const DEFAULT_FALLBACK_MODEL = "alibaba/qwen3.7-flash";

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

export function getModelChain(): string[] {
  const primary = getModelId();
  const fallback = process.env.LLM_FALLBACK_MODEL?.trim() ?? DEFAULT_FALLBACK_MODEL;
  return fallback && fallback !== primary ? [primary, fallback] : [primary];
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

  for (const modelId of getModelChain()) {
    try {
      const { output } = await generateText({
        model: modelId, // "proveedor/modelo" => Vercel AI Gateway
        instructions,
        prompt,
        output: Output.object({ schema, name: "ticket_classification" }),
        ...(isReasoningModel(modelId)
          ? { providerOptions: { openai: { reasoningEffort: "low" } } }
          : { temperature: 0 }),
        maxRetries: 2, // errores transitorios (429 por minuto, 5xx) con backoff
      });

      // Doble validación: no entra en la BD nada que no haya pasado por Zod.
      const parsed = schema.safeParse(output);
      if (!parsed.success) {
        errors.push(`${modelId}: respuesta fuera de esquema`);
        continue;
      }

      const d = parsed.data;
      const alternative =
        d.alternative_category !== "none" && d.alternative_category !== d.category
          ? d.alternative_category
          : null;

      // Calibración: los LLM tienden a la sobreconfianza (casi todo 0.95).
      // Si el propio modelo reconoce otra categoría plausible, acotamos la confianza
      // para que el caso aparezca como "revisar" en la vista de administración.
      let confidence = Math.round(d.confidence * 100) / 100;
      if (alternative && confidence > AMBIGUOUS_CONFIDENCE_CAP) {
        confidence = AMBIGUOUS_CONFIDENCE_CAP;
      }

      return {
        ok: true,
        data: {
          categoryId: d.category,
          confidence,
          reason: d.reason.trim(),
          analysis: d.analysis.trim(),
          alternativeCategoryId: alternative,
          injectionSuspected: d.injection_suspected,
          model: modelId,
        },
      };
    } catch (error: unknown) {
      errors.push(`${modelId}: ${describeError(error)}`);
    }
  }

  return { ok: false, error: errors.join(" | ") };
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
