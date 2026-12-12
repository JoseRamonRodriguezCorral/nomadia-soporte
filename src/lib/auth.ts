import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { Profile } from "@/lib/types";

/**
 * Usuario actual con su perfil (rol). Redirige a /login si no hay sesión.
 * El parámetro ?sesion=caducada avisa al proxy de que NO devuelva al usuario a "/": el proxy solo
 * valida el JWT en local (getClaims) y una cookie con JWT válido pero sesión revocada provocaría
 * un bucle infinito de redirecciones (ERR_TOO_MANY_REDIRECTS).
 */
export async function requireUser(): Promise<Profile> {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/login?sesion=caducada");

  const { data: profile } = await supabase
    .from("profiles")
    .select("id, full_name, email, role")
    .eq("id", auth.user.id)
    .single();
  if (!profile) redirect("/login?sesion=caducada");
  return profile as Profile;
}

/** Igual que requireUser, pero exige rol administrador. */
export async function requireAdmin(): Promise<Profile> {
  const profile = await requireUser();
  if (profile.role !== "admin") redirect("/board");
  return profile;
}
