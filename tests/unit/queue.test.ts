import { describe, expect, it } from "vitest";
import { runQueue, type JobOutcome } from "@/lib/tickets/queue";

/** Reloj simulado: sleep() avanza el tiempo al instante, sin esperas reales. */
function fakeClock() {
  let t = 0;
  return { now: () => t, sleep: async (ms: number) => void (t += ms), get time() { return t; } };
}

describe("runQueue (reintentos automáticos)", () => {
  it("procesa todo en paralelo cuando no hay errores", async () => {
    const clock = fakeClock();
    const r = await runQueue([1, 2, 3, 4, 5], async () => ({ kind: "done" }), { concurrency: 3, ...clock });
    expect(r).toEqual({ done: 5, failed: 0, retries: 0, remaining: [] });
  });

  it("un 429 pausa la cola el tiempo indicado y repite: ninguno acaba fallido", async () => {
    const clock = fakeClock();
    const limited = new Set([2, 4]); // estos dan 429 la primera vez
    const calls: number[] = [];
    const r = await runQueue(
      [1, 2, 3, 4, 5],
      async (n): Promise<JobOutcome> => {
        calls.push(n);
        if (limited.delete(n)) return { kind: "rate_limited", error: "429", retryAfterMs: 60_000 };
        return { kind: "done" };
      },
      { concurrency: 2, ...clock },
    );
    expect(r.done).toBe(5);
    expect(r.failed).toBe(0);
    expect(r.retries).toBe(2);
    expect(calls.filter((n) => n === 2)).toHaveLength(2);
    expect(clock.time).toBeGreaterThanOrEqual(60_000); // esperó lo que pidió el proveedor
  });

  it("otros errores se repiten al final de la cola y solo fallan tras maxAttempts", async () => {
    const clock = fakeClock();
    const failures: string[] = [];
    let flaky = 1; // el ticket "flaky" falla una vez y luego va bien
    const r = await runQueue(
      ["ok", "flaky", "roto"],
      async (s): Promise<JobOutcome> => {
        if (s === "roto") return { kind: "failed", error: "siempre falla" };
        if (s === "flaky" && flaky-- > 0) return { kind: "failed", error: "una vez" };
        return { kind: "done" };
      },
      { concurrency: 2, maxAttempts: 3, onFinalFailure: async (s, e) => void failures.push(`${s}:${e}`), ...clock },
    );
    expect(r.done).toBe(2);
    expect(r.failed).toBe(1);
    expect(failures).toEqual(["roto:siempre falla"]);
  });

  it("con deadline, lo que no da tiempo queda en «remaining» (no se marca fallido)", async () => {
    const clock = fakeClock();
    const r = await runQueue(
      [1, 2, 3],
      async (): Promise<JobOutcome> => ({ kind: "rate_limited", error: "429", retryAfterMs: 60_000 }),
      { concurrency: 1, deadline: 30_000, ...clock },
    );
    expect(r.failed).toBe(0);
    expect(r.done).toBe(0);
    expect(r.remaining).toHaveLength(3);
  });
});
