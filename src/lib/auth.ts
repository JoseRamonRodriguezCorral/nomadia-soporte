import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { Profile } from "@/lib/types";

/**
 * Usuario actual con su perfil (rol). Redirige a /login si no hay sesión.
 *
 * - getClaims() da el id del usuario a partir del JWT (en local si las claves son asimétricas).
 * - getUser() (pregunta a Supabase, detecta sesiones revocadas) y el perfil se piden EN PARALELO:
 *   una sola espera de red en vez de dos seguidas.
 * - cache(): si se llama varias veces en la misma petición, solo se ejecuta una.
 *
 * Si la sesión no vale, se va a /login?sesion=caducada: el proxy ve ese parámetro, borra las
 * cookies y muestra el login, así que no puede formarse un bucle de redirecciones.
 */
export const requireUser = cache(async (): Promise<Profile> => {
  const supabase = await createClient();
  const { data: claimsData } = await supabase.auth.getClaims();
  const userId = claimsData?.claims?.sub;
  if (!userId) redirect("/login?sesion=caducada");

  const [{ data: auth }, { data: profile }] = await Promise.all([
    supabase.auth.getUser(),
    supabase.from("profiles").select("id, full_name, email, role").eq("id", userId).maybeSingle(),
  ]);
  if (!auth.user || auth.user.id !== userId || !profile) redirect("/login?sesion=caducada");
  return profile as Profile;
});

/** Igual que requireUser, pero exige rol administrador. */
export async function requireAdmin(): Promise<Profile> {
  const profile = await requireUser();
  if (profile.role !== "admin") redirect("/board");
  return profile;
}
