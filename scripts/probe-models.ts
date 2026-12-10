/**
 * Comprueba qué modelos del Vercel AI Gateway puede usar esta cuenta
 * (útil con el crédito gratuito, que solo cubre algunos modelos).
 * Uso: npm run probe:models
 */
import { generateText, Output, APICallError, RetryError } from "ai";
import { z } from "zod";

const CANDIDATES = [
  "openai/gpt-5.4-nano",
  "openai/gpt-5-nano",
  "openai/gpt-5-mini",
  "openai/gpt-4.1-nano",
  "openai/gpt-4.1-mini",
  "openai/gpt-4o-mini",
  "google/gemini-3.5-flash-lite",
  "google/gemini-3.1-flash-lite",
  "google/gemini-2.5-flash-lite",
  "google/gemini-3-flash",
  "anthropic/claude-haiku-4.5",
  "alibaba/qwen3.8-flash",
  "alibaba/qwen3.7-flash",
  "alibaba/qwen3.5-flash",
  "alibaba/qwen3.6-35b-a3b",
  "alibaba/qwen3.6-27b",
  "alibaba/qwen3.8-27b",
  "alibaba/qwen-3-32b",
  "nvidia/nemotron-3.5-lightning-free",
  "meituan/longcat-2.5",
  "inception/mercury-3",
  "mistral/mistral-small",
  "meta/llama-4-scout",
];

const schema = z.object({ category: z.enum(["a", "b"]) });

async function probe(model: string): Promise<string> {
  try {
    await generateText({
      model,
      prompt: 'Responde con category "a".',
      output: Output.object({ schema }),
      maxRetries: 0,
    });
    return "OK";
  } catch (e: unknown) {
    const err = RetryError.isInstance(e) ? e.lastError : e;
    if (APICallError.isInstance(err)) return `NO (${err.statusCode ?? "?"}) ${err.message.slice(0, 70)}`;
    return `NO ${(err instanceof Error ? err.message : String(err)).slice(0, 80)}`;
  }
}

async function main() {
  if (!process.env.AI_GATEWAY_API_KEY) throw new Error("Falta AI_GATEWAY_API_KEY en .env.local");
  for (const m of CANDIDATES) {
    console.log(`${m.padEnd(32)} ${await probe(m)}`);
  }
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
