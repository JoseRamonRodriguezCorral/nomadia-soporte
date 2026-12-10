/**
 * Importa y clasifica los 50 correos de data/emails.json en Supabase.
 * Idempotente: repetirlo no duplica tickets y reintenta los que fallaron.
 * Uso: npm run import:emails
 */
import { importEmails } from "../src/lib/tickets/service";

(globalThis as { AI_SDK_LOG_WARNINGS?: boolean }).AI_SDK_LOG_WARNINGS = false;

importEmails()
  .then((r) => {
    console.log(`Insertados: ${r.inserted} · ya existían: ${r.skipped}`);
    console.log(
      `Clasificación: ${r.classified}/${r.total} correctos · ${r.failed} fallidos · ` +
        `${r.retries} reintentos automáticos · ${r.remaining} en cola`,
    );
  })
  .catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  });
