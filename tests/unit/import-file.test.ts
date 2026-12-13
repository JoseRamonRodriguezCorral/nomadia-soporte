import { describe, expect, it } from "vitest";
import { parseEmailsFile, MAX_IMPORT_EMAILS } from "@/lib/tickets/import-file";
import sample from "../../data/emails.json";

const mail = (over: Record<string, unknown> = {}) => ({
  id: "X-1",
  received_at: "2026-02-02T08:58:00+01:00",
  from_name: "Ana",
  from_email: "ana@ejemplo.test",
  subject: "Hola",
  body: "Texto",
  ...over,
});

describe("parseEmailsFile", () => {
  it("acepta el propio data/emails.json (mismo formato)", () => {
    const r = parseEmailsFile(JSON.stringify(sample));
    expect(r.ok && r.emails.length).toBe(50);
  });

  it("rechaza lo que no es JSON o no es una lista", () => {
    expect(parseEmailsFile("{no json").ok).toBe(false);
    expect(parseEmailsFile(JSON.stringify({ a: 1 })).ok).toBe(false);
    expect(parseEmailsFile("[]").ok).toBe(false);
  });

  it("indica el número de correo y el campo que falla", () => {
    const r = parseEmailsFile(JSON.stringify([mail(), mail({ id: "X-2", from_email: "no-es-email" })]));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/nº 2.*from_email/);
  });

  it("rechaza fechas no ISO, ids repetidos y listas enormes", () => {
    expect(parseEmailsFile(JSON.stringify([mail({ received_at: "ayer" })])).ok).toBe(false);
    expect(parseEmailsFile(JSON.stringify([mail(), mail()])).ok).toBe(false);
    const many = Array.from({ length: MAX_IMPORT_EMAILS + 1 }, (_, i) => mail({ id: `M-${i}` }));
    expect(parseEmailsFile(JSON.stringify(many)).ok).toBe(false);
  });

  it("permite from_name ausente o nulo", () => {
    expect(parseEmailsFile(JSON.stringify([mail({ from_name: null })])).ok).toBe(true);
    const { from_name: _unused, ...sin } = mail();
    void _unused;
    expect(parseEmailsFile(JSON.stringify([sin])).ok).toBe(true);
  });
});
