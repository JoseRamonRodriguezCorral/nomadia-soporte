import { APICallError, generateText } from "ai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { classifyEmail, rateLimitRetryAfterMs, resetRateLimitState } from "@/lib/classifier/classify";

// El LLM se simula: probamos NUESTRA lógica (respaldo, validación, errores) sin red ni coste.
vi.mock("ai", async (importOriginal) => ({
  ...(await importOriginal<typeof import("ai")>()),
  generateText: vi.fn(),
}));
const mocked = vi.mocked(generateText);

const categories = ["bookings", "billing", "on_trip", "tech_support"].map((id) => ({ id, name: id, description: id }));
const email = { fromEmail: "agencia@x.example", subject: "Cobro duplicado", body: "Nos habéis cobrado dos veces." };
const good = {
  analysis: "Cargo duplicado.",
  category: "billing",
  alternative_category: "none",
  confidence: 0.93,
  summary: "Cobro duplicado de una reserva",
  reason: "Es un cargo duplicado.",
  injection_suspected: false,
};
const respond = (output: unknown) => ({ output }) as unknown as Awaited<ReturnType<typeof generateText>>;
const apiError = (statusCode: number, message = "fallo", responseHeaders?: Record<string, string>) =>
  new APICallError({ message, url: "https://gateway", requestBodyValues: {}, statusCode, responseHeaders });

beforeEach(() => {
  vi.stubEnv("LLM_MODEL", "openai/gpt-5-mini");
  vi.stubEnv("LLM_FALLBACK_MODEL", "alibaba/qwen3.7-flash");
  mocked.mockReset();
  resetRateLimitState();
});
afterEach(() => vi.unstubAllEnvs());

describe("classifyEmail", () => {
  it("devuelve la clasificación del modelo principal", async () => {
    mocked.mockResolvedValueOnce(respond(good));
    const r = await classifyEmail(email, categories);
    expect(r).toMatchObject({ ok: true, data: { categoryId: "billing", confidence: 0.93, model: "openai/gpt-5-mini" } });
    expect(mocked).toHaveBeenCalledTimes(1);
  });

  it("a un modelo de razonamiento no le manda temperature; al resto, temperature 0", async () => {
    mocked.mockRejectedValueOnce(apiError(503)).mockResolvedValueOnce(respond(good));
    await classifyEmail(email, categories);
    const [first, second] = mocked.mock.calls.map((c) => c[0] as Record<string, unknown>);
    expect(first.temperature).toBeUndefined();
    expect(first.providerOptions).toEqual({ openai: { reasoningEffort: "low" } });
    expect(second.temperature).toBe(0);
  });

  it("si el principal falla, responde el de respaldo", async () => {
    mocked.mockRejectedValueOnce(apiError(503)).mockResolvedValueOnce(respond(good));
    const r = await classifyEmail(email, categories);
    expect(r.ok && r.data.model).toBe("alibaba/qwen3.7-flash");
  });

  it("una respuesta fuera de esquema nunca se acepta", async () => {
    mocked.mockResolvedValue(respond({ ...good, category: "spam" }));
    const r = await classifyEmail(email, categories);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("fuera de esquema");
  });

  it("si fallan todos, devuelve error legible (el ticket queda «Sin clasificar»)", async () => {
    mocked.mockRejectedValue(apiError(429));
    const r = await classifyEmail(email, categories);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toContain("openai/gpt-5-mini");
      expect(r.error).toContain("alibaba/qwen3.7-flash");
      expect(r.error).toContain("429");
    }
  });

  it("sin categorías configuradas no llama al modelo", async () => {
    const r = await classifyEmail(email, []);
    expect(r.ok).toBe(false);
    expect(mocked).not.toHaveBeenCalled();
  });
});

describe("límite de peticiones (429)", () => {
  it("lee el tiempo de espera de la cabecera Retry-After o del mensaje", () => {
    expect(rateLimitRetryAfterMs(apiError(429, "x", { "retry-after": "42" }))).toBe(42_000);
    expect(rateLimitRetryAfterMs(apiError(429, "Rate limit exceeded. Retry after 56s."))).toBe(56_000);
    expect(rateLimitRetryAfterMs(apiError(500))).toBeNull();
  });

  it("si todos los modelos dan 429 no es un fallo: devuelve cuánto esperar", async () => {
    mocked.mockRejectedValue(apiError(429, "x", { "retry-after": "30" }));
    const r = await classifyEmail(email, categories);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      // el proveedor pide 30 s, pero tanteamos antes (tope MAX_COOLDOWN_MS = 15 s)
      expect(r.retryAfterMs).toBeGreaterThan(10_000);
      expect(r.retryAfterMs).toBeLessThanOrEqual(15_000);
    }
  });

  it("un modelo en límite no recibe más peticiones hasta que pase la espera", async () => {
    mocked
      .mockRejectedValueOnce(apiError(429, "x", { "retry-after": "60" })) // principal: límite
      .mockResolvedValueOnce(respond(good)) // respaldo: ok
      .mockResolvedValueOnce(respond(good)); // siguiente correo: directo al respaldo
    await classifyEmail(email, categories);
    const r = await classifyEmail(email, categories);
    expect(r.ok && r.data.model).toBe("alibaba/qwen3.7-flash");
    const models = mocked.mock.calls.map((c) => (c[0] as { model: string }).model);
    expect(models).toEqual(["openai/gpt-5-mini", "alibaba/qwen3.7-flash", "alibaba/qwen3.7-flash"]);
  });

  it("un error que no es de límite sigue siendo un fallo normal (sin retryAfterMs)", async () => {
    mocked.mockRejectedValue(apiError(500));
    const r = await classifyEmail(email, categories);
    expect(!r.ok && r.retryAfterMs).toBeFalsy();
  });
});
