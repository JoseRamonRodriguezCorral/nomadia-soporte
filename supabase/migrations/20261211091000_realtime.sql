-- =====================================================================
-- Opcional: actualización en tiempo real del kanban y de la vista de admin.
-- Supabase Realtime emite los cambios de las tablas de esta publicación.
-- Los eventos respetan RLS: un responsable solo recibe los de sus tickets.
-- =====================================================================
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'tickets'
  ) then
    alter publication supabase_realtime add table public.tickets;
  end if;
end $$;
