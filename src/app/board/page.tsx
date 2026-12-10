import Link from "next/link";
import { AppHeader } from "@/components/app-header";
import { KanbanBoard, type KanbanTicket } from "@/components/kanban-board";
import { RealtimeRefresh } from "@/components/realtime-refresh";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { Profile } from "@/lib/types";

export default async function BoardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const profile = await requireUser();
  const { owner } = await searchParams;
  const supabase = await createClient();

  // Un responsable solo recibe sus tickets (RLS). El admin puede ver el tablero de cualquiera.
  let query = supabase
    .from("tickets")
    .select("id, subject, from_name, from_email, received_at, status, ai_confidence, ai_injection_suspected, ai_summary, assignee_id")
    .not("assignee_id", "is", null)
    .order("received_at", { ascending: false });

  const ownerFilter = profile.role === "admin" ? (typeof owner === "string" ? owner : "") : profile.id;
  if (ownerFilter) query = query.eq("assignee_id", ownerFilter);

  const [{ data: tickets }, { data: owners }] = await Promise.all([
    query,
    profile.role === "admin"
      ? supabase.from("profiles").select("id, full_name, email, role").eq("role", "owner").order("full_name")
      : Promise.resolve({ data: [] as Profile[] }),
  ]);

  const ownerName = (owners as Profile[] | null)?.find((o) => o.id === ownerFilter)?.full_name;

  return (
    <>
      <AppHeader profile={profile} />
      <main className="mx-auto w-full max-w-7xl flex-1 px-6 py-6">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold">
              {profile.role === "admin" ? (ownerName ? `Tablero de ${ownerName}` : "Todos los tableros") : "Mi tablero"}
            </h1>
            <p className="text-sm text-zinc-500">Arrastra las tarjetas para cambiar su estado. Haz clic para ver el correo.</p>
          </div>
          {profile.role === "admin" && (
            <div className="flex flex-wrap gap-2 text-sm">
              <Link href="/board" className={`rounded-full px-3 py-1 ring-1 ring-zinc-300 ${!ownerFilter ? "bg-zinc-900 text-white" : "bg-white"}`}>Todos</Link>
              {(owners as Profile[] | null)?.map((o) => (
                <Link key={o.id} href={`/board?owner=${o.id}`}
                  className={`rounded-full px-3 py-1 ring-1 ring-zinc-300 ${ownerFilter === o.id ? "bg-zinc-900 text-white" : "bg-white"}`}>
                  {o.full_name}
                </Link>
              ))}
            </div>
          )}
        </div>
        <RealtimeRefresh channel="board-tickets" />
        <KanbanBoard key={ownerFilter || "all"} initialTickets={(tickets ?? []) as KanbanTicket[]} />
      </main>
    </>
  );
}
