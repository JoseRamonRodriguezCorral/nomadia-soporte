import { createClient } from "@supabase/supabase-js";
import { SUPABASE_URL } from "@/lib/env";

/**
 * Cliente con la SECRET KEY: se salta RLS. Solo para el servidor
 * (importación, clasificación, altas manuales) y SIEMPRE después de
 * comprobar que quien lo pide es administrador.
 * Nunca importar desde un componente de cliente.
 */
export function createAdminClient() {
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!key) throw new Error("Falta SUPABASE_SECRET_KEY (solo servidor)");
  return createClient(SUPABASE_URL(), key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
