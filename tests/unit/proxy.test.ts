import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

/**
 * Redirecciones del proxy. Lo importante: con una sesión revocada (JWT válido pero
 * Supabase ya no la acepta) NO puede haber bucle entre /login y /.
 */
const auth = {
  getClaims: vi.fn(),
  signOut: vi.fn(async () => ({ error: null })),
};
vi.mock("@supabase/ssr", () => ({ createServerClient: () => ({ auth }) }));

const { proxy } = await import("@/proxy");

function req(path: string) {
  return new NextRequest(new URL(path, "http://localhost:3000"));
}
const loggedIn = () => auth.getClaims.mockResolvedValue({ data: { claims: { sub: "u1" } }, error: null });
const loggedOut = () => auth.getClaims.mockResolvedValue({ data: null, error: null });

describe("proxy", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.NEXT_PUBLIC_SUPABASE_URL = "http://supabase.test";
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test";
  });

  it("sin sesión, cualquier página manda a /login", async () => {
    loggedOut();
    const res = await proxy(req("/admin?x=1"));
    expect(res.headers.get("location")).toBe("http://localhost:3000/login");
  });

  it("sin sesión, /login se muestra", async () => {
    loggedOut();
    const res = await proxy(req("/login"));
    expect(res.headers.get("location")).toBeNull();
  });

  it("con sesión, /login manda a /", async () => {
    loggedIn();
    const res = await proxy(req("/login"));
    expect(res.headers.get("location")).toBe("http://localhost:3000/");
  });

  it("sesión revocada: /login?sesion=caducada borra la sesión local y NO redirige (sin bucle)", async () => {
    loggedIn(); // el JWT sigue pareciendo válido
    const res = await proxy(req("/login?sesion=caducada"));
    expect(res.headers.get("location")).toBeNull();
    expect(auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("con sesión, las páginas pasan sin redirección", async () => {
    loggedIn();
    const res = await proxy(req("/board"));
    expect(res.headers.get("location")).toBeNull();
    expect(auth.signOut).not.toHaveBeenCalled();
  });
});
