/**
 * Cola de trabajos con reintentos automáticos (lógica pura, testeada).
 *
 * - Trabaja en paralelo (`concurrency`).
 * - Límite de peticiones (429): NO es un fallo. Toda la cola se pausa el tiempo
 *   que indica el proveedor (Retry-After) y el trabajo vuelve al final de la cola.
 * - Otros errores: se reintentan al final de la cola hasta `maxAttempts`; solo
 *   entonces se da por fallido (y se avisa con `onFinalFailure`).
 * - `deadline` (opcional): no empieza trabajos nuevos pasada esa hora. Lo que
 *   quede se devuelve en `remaining` para continuar en otra llamada (en Vercel
 *   una función tiene un tiempo máximo).
 */
export type JobOutcome =
  | { kind: "done" }
  | { kind: "failed"; error: string }
  | { kind: "rate_limited"; error: string; retryAfterMs: number };

export type QueueOptions<T> = {
  concurrency: number;
  maxAttempts?: number;
  maxRateLimitRetries?: number;
  deadline?: number;
  onFinalFailure?: (item: T, error: string) => Promise<void>;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
};

export type QueueResult<T> = { done: number; failed: number; retries: number; remaining: T[] };

export async function runQueue<T>(
  items: T[],
  run: (item: T) => Promise<JobOutcome>,
  opts: QueueOptions<T>,
): Promise<QueueResult<T>> {
  const now = opts.now ?? Date.now;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const maxAttempts = opts.maxAttempts ?? 3;
  const maxRateLimitRetries = opts.maxRateLimitRetries ?? 30;

  const queue = items.map((item) => ({ item, attempts: 0, rateLimited: 0 }));
  let pausedUntil = 0;
  let done = 0;
  let failed = 0;
  let retries = 0;

  const pastDeadline = (t: number) => opts.deadline !== undefined && t >= opts.deadline;

  async function worker() {
    for (;;) {
      const wait = pausedUntil - now();
      if (wait > 0) {
        if (pastDeadline(now() + wait)) return;
        await sleep(wait);
        continue; // otra 429 pudo alargar la pausa mientras esperábamos
      }
      if (pastDeadline(now())) return;

      const job = queue.shift();
      if (!job) return;

      const out = await run(job.item);
      if (out.kind === "done") {
        done++;
        continue;
      }
      if (out.kind === "rate_limited" && job.rateLimited < maxRateLimitRetries) {
        job.rateLimited++;
        retries++;
        pausedUntil = Math.max(pausedUntil, now() + out.retryAfterMs);
        queue.push(job);
        continue;
      }
      job.attempts++;
      if (job.attempts < maxAttempts) {
        retries++;
        queue.push(job);
        continue;
      }
      failed++;
      await opts.onFinalFailure?.(job.item, out.error);
    }
  }

  await Promise.all(Array.from({ length: Math.max(1, Math.min(opts.concurrency, items.length)) }, worker));
  return { done, failed, retries, remaining: queue.map((j) => j.item) };
}
