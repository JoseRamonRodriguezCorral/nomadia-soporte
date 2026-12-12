import { LoginForm } from "./login-form";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ sesion?: string }> }) {
  const { sesion } = await searchParams;
  return (
    <main className="flex flex-1 items-center justify-center p-6">
      <div className="w-full max-w-sm rounded-2xl border border-zinc-200 bg-white p-8 shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">Nomadia Travel</p>
        <h1 className="mt-1 text-2xl font-semibold">Mesa de soporte</h1>
        <p className="mt-1 text-sm text-zinc-500">Inicia sesión para ver tus tickets.</p>
        {sesion && (
          <p className="mt-3 rounded-lg bg-amber-50 p-2 text-xs text-amber-800">
            Tu sesión ha caducado o ya no es válida. Vuelve a iniciar sesión.
          </p>
        )}
        <LoginForm />
      </div>
    </main>
  );
}
