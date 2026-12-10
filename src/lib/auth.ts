import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { Profile } from "@/lib/types";

/** Usuario actual con su perfil (rol). Redirige a /login si no hay sesión. */
export async function requireUser(): Promise<Profile> {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/login");

  const { data: profile } = await supabase
    .from("profiles")
    .select("id, full_name, email, role")
    .eq("id", auth.user.id)
    .single();
  if (!profile) redirect("/login");
  return profile as Profile;
}

/** Igual que requireUser, pero exige rol administrador. */
export async function requireAdmin(): Promise<Profile> {
  const profile = await requireUser();
  if (profile.role !== "admin") redirect("/board");
  return profile;
}
