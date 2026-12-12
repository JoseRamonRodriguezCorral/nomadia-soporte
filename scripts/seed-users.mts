/**
 * Crea (o actualiza) los 5 usuarios de demostración y asigna el responsable
 * de cada categoría. Idempotente: se puede ejecutar varias veces.
 *
 * Uso:  npm run seed:users
 * Requiere en .env.local: NEXT_PUBLIC_SUPABASE_URL y SUPABASE_SECRET_KEY
 */
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const secretKey = process.env.SUPABASE_SECRET_KEY;
if (!url || !secretKey) {
  console.error("Faltan NEXT_PUBLIC_SUPABASE_URL o SUPABASE_SECRET_KEY en .env.local");
  process.exit(1);
}

const DEMO_PASSWORD = process.env.DEMO_PASSWORD ?? "Nomadia2026!";

type DemoUser = {
  email: string;
  fullName: string;
  role: "admin" | "owner";
  categoryId?: string;
};

const USERS: DemoUser[] = [
  { email: "admin@nomadia.test", fullName: "Administración Nomadia", role: "admin" },
  { email: "lucia.ferrer@nomadia.test", fullName: "Lucía Ferrer", role: "owner", categoryId: "bookings" },
  { email: "marc.oliver@nomadia.test", fullName: "Marc Oliver", role: "owner", categoryId: "billing" },
  { email: "irene.salas@nomadia.test", fullName: "Irene Salas", role: "owner", categoryId: "on_trip" },
  { email: "dani.pons@nomadia.test", fullName: "Dani Pons", role: "owner", categoryId: "tech_support" },
];

const supabase = createClient(url, secretKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

async function findUserIdByEmail(email: string): Promise<string | null> {
  const { data, error } = await supabase.auth.admin.listUsers({ perPage: 1000 });
  if (error) throw error;
  return data.users.find((u) => u.email?.toLowerCase() === email.toLowerCase())?.id ?? null;
}

async function upsertUser(u: DemoUser): Promise<string> {
  // El rol va en app_metadata: solo se puede escribir con la secret key. user_metadata lo puede
  // fijar cualquiera al registrarse, así que nunca debe decidir permisos.
  const metadata = { full_name: u.fullName };
  const appMetadata = { role: u.role };
  let id = await findUserIdByEmail(u.email);

  if (!id) {
    const { data, error } = await supabase.auth.admin.createUser({
      email: u.email,
      password: DEMO_PASSWORD,
      email_confirm: true,
      user_metadata: metadata,
      app_metadata: appMetadata,
    });
    if (error) throw new Error(`createUser ${u.email}: ${error.message}`);
    id = data.user.id;
    console.log(`+ creado   ${u.email}`);
  } else {
    const { error } = await supabase.auth.admin.updateUserById(id, {
      password: DEMO_PASSWORD,
      user_metadata: metadata,
      app_metadata: appMetadata,
    });
    if (error) throw new Error(`updateUser ${u.email}: ${error.message}`);
    console.log(`= existía  ${u.email} (actualizado)`);
  }

  // El trigger handle_new_user crea el profile; aquí lo dejamos sincronizado igualmente.
  const { error: pErr } = await supabase
    .from("profiles")
    .upsert({ id, email: u.email, full_name: u.fullName, role: u.role });
  if (pErr) throw new Error(`profile ${u.email}: ${pErr.message}`);

  return id;
}

async function main() {
  for (const u of USERS) {
    const id = await upsertUser(u);
    if (u.categoryId) {
      const { error } = await supabase
        .from("categories")
        .update({ owner_id: id })
        .eq("id", u.categoryId);
      if (error) throw new Error(`categoría ${u.categoryId}: ${error.message}`);
      console.log(`  -> responsable de "${u.categoryId}"`);
    }
  }
  console.log(`\nListo. Contraseña de todos los usuarios demo: ${DEMO_PASSWORD}`);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
