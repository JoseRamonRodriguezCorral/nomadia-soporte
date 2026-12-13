import { z } from "zod";

/**
 * Formato del archivo que sube el admin en «Importar nuevos correos»: el MISMO de data/emails.json,
 * un array JSON de objetos { id, received_at, from_name, from_email, subject, body }.
 * Lógica pura (sin red ni base de datos) para poder testearla.
 */
export const MAX_IMPORT_BYTES = 1_000_000; // 1 MB: es el límite por defecto de una Server Action de Next
export const MAX_IMPORT_EMAILS = 500;

export const importEmailSchema = z.object({
  id: z.string().trim().min(1).max(64),
  received_at: z.iso.datetime({ offset: true, message: "received_at debe ser una fecha ISO 8601" }),
  from_name: z.string().trim().max(120).nullish(),
  from_email: z.email("from_email no es un email válido"),
  subject: z.string().trim().min(1, "subject vacío").max(300),
  body: z.string().trim().min(1, "body vacío").max(20_000),
});
export type ImportEmail = z.infer<typeof importEmailSchema>;

export type ParsedImport = { ok: true; emails: ImportEmail[] } | { ok: false; error: string };

export function parseEmailsFile(text: string): ParsedImport {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, error: "El archivo no es un JSON válido" };
  }
  if (!Array.isArray(json)) return { ok: false, error: "El JSON debe ser una lista de correos ([ {...}, {...} ])" };
  if (json.length === 0) return { ok: false, error: "El archivo no contiene correos" };
  if (json.length > MAX_IMPORT_EMAILS) return { ok: false, error: `Demasiados correos (máximo ${MAX_IMPORT_EMAILS})` };

  const emails: ImportEmail[] = [];
  const seen = new Set<string>();
  for (const [i, item] of json.entries()) {
    const r = importEmailSchema.safeParse(item);
    if (!r.success) {
      const issue = r.error.issues[0];
      const field = issue.path.join(".") || "correo";
      return { ok: false, error: `Correo nº ${i + 1}: ${field} — ${issue.message}` };
    }
    if (seen.has(r.data.id)) return { ok: false, error: `Correo nº ${i + 1}: el id «${r.data.id}» está repetido en el archivo` };
    seen.add(r.data.id);
    emails.push(r.data);
  }
  return { ok: true, emails };
}
