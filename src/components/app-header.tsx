import Link from "next/link";
import { signOut } from "@/app/actions/auth";
import type { Profile } from "@/lib/types";

export function AppHeader({ profile }: { profile: Profile }) {
  return (
    <header className="border-b border-zinc-200 bg-white">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-6 py-3">
        <div className="flex items-center gap-6">
          <Link href="/" className="font-semibold">
            <span className="text-teal-700">Nomadia</span> · Soporte
          </Link>
          <nav className="flex gap-4 text-sm text-zinc-600">
            {profile.role === "admin" && <Link href="/admin" className="hover:text-zinc-900">Administración</Link>}
            <Link href="/board" className="hover:text-zinc-900">{profile.role === "admin" ? "Kanban" : "Mi tablero"}</Link>
          </nav>
        </div>
        <div className="flex items-center gap-3 text-sm">
          <span className="text-zinc-600">
            {profile.full_name}
            <span className="ml-2 rounded-full bg-zinc-100 px-2 py-0.5 text-xs text-zinc-500">
              {profile.role === "admin" ? "Admin" : "Responsable"}
            </span>
          </span>
          <form action={signOut}>
            <button className="rounded-lg border border-zinc-300 px-3 py-1 hover:bg-zinc-50">Salir</button>
          </form>
        </div>
      </div>
    </header>
  );
}
