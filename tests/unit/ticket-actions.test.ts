import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Acciones de borrado: solo admin, con confirmación y con el id validado.
 * El servicio (BD) y la autenticación están simulados: aquí se prueba que la acción
 * NO llega a borrar nada cuando no debe.
 */
const deleteAllTickets = vi.fn(async () => ({ deleted: 7 }));
const deleteTicket = vi.fn<(id: string) => Promise<boolean>>().mockResolvedValue(true);
const requireAdmin = vi.fn(async () => ({ id: "a1", role: "admin" }));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requireAdmin: () => requireAdmin(), requireUser: vi.fn() }));
vi.mock("@/lib/tickets/service", () => ({
  CLASSIFY_BUDGET_MS: 1,
  classifyPending: vi.fn(),
  classifyTicket: vi.fn(),
  createManualTicket: vi.fn(),
  importEmails: vi.fn(),
  deleteAllTickets: () => deleteAllTickets(),
  deleteTicket: (id: string) => deleteTicket(id),
}));

const { deleteAllTicketsAction, deleteTicketAction } = await import("@/app/actions/tickets");

beforeEach(() => {
  vi.clearAllMocks();
  requireAdmin.mockResolvedValue({ id: "a1", role: "admin" });
  deleteTicket.mockResolvedValue(true);
});

describe("deleteAllTicketsAction", () => {
  it("sin la palabra BORRAR no borra nada", async () => {
    for (const word of ["", "borrar ya", "SI"]) {
      const r = await deleteAllTicketsAction(word);
      expect(r.ok).toBe(false);
    }
    expect(deleteAllTickets).not.toHaveBeenCalled();
  });

  it("con la palabra (en cualquier capitalización) borra y lo cuenta", async () => {
    const r = await deleteAllTicketsAction(" borrar ");
    expect(r).toMatchObject({ ok: true });
    expect(r.ok && r.message).toContain("7");
    expect(deleteAllTickets).toHaveBeenCalledTimes(1);
  });

  it("si quien llama no es admin, no se ejecuta nada", async () => {
    requireAdmin.mockRejectedValueOnce(new Error("NEXT_REDIRECT"));
    await expect(deleteAllTicketsAction("BORRAR")).rejects.toThrow("NEXT_REDIRECT");
    expect(deleteAllTickets).not.toHaveBeenCalled();
  });
});

describe("deleteTicketAction", () => {
  const uuid = "3f2b8c1e-4d5a-4b6c-9d7e-1a2b3c4d5e6f";

  it("rechaza ids que no son UUID sin tocar la BD", async () => {
    const r = await deleteTicketAction("1 or 1=1");
    expect(r.ok).toBe(false);
    expect(deleteTicket).not.toHaveBeenCalled();
  });

  it("borra un ticket existente", async () => {
    expect(await deleteTicketAction(uuid)).toMatchObject({ ok: true });
    expect(deleteTicket).toHaveBeenCalledWith(uuid);
  });

  it("avisa si el ticket ya no existe", async () => {
    deleteTicket.mockResolvedValueOnce(false);
    const r = await deleteTicketAction(uuid);
    expect(r).toMatchObject({ ok: false });
  });

  it("si quien llama no es admin, no se ejecuta nada", async () => {
    requireAdmin.mockRejectedValueOnce(new Error("NEXT_REDIRECT"));
    await expect(deleteTicketAction(uuid)).rejects.toThrow("NEXT_REDIRECT");
    expect(deleteTicket).not.toHaveBeenCalled();
  });
});
