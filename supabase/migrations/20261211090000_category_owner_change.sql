-- =====================================================================
-- Opcional: el administrador cambia el responsable de una categoría.
-- Decisión: el ticket pertenece a la CATEGORÍA; su responsable es siempre el
-- owner actual de la categoría. Al cambiarlo, TODOS los tickets de esa
-- categoría pasan al nuevo responsable y queda constancia en su historial.
-- (Los permisos ya existían: RLS "categories_update_admin" + grant update (owner_id).)
-- Idempotente: se puede ejecutar más de una vez sin error.
-- =====================================================================

-- 1) Nuevo tipo de evento en el historial.
alter table public.ticket_events drop constraint if exists ticket_events_event_type_check;
alter table public.ticket_events add constraint ticket_events_event_type_check check (event_type in
  ('created', 'classified', 'classification_failed', 'status_changed', 'category_changed', 'assignee_changed'));

-- 2) El responsable de una categoría tiene que ser un usuario con rol "owner".
create or replace function public.categories_validate_owner()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.owner_id is not null and not exists (
    select 1 from public.profiles p where p.id = new.owner_id and p.role = 'owner'
  ) then
    raise exception 'El responsable de una categoría debe ser un usuario con rol responsable';
  end if;
  return new;
end;
$$;

drop trigger if exists categories_validate_owner on public.categories;
create trigger categories_validate_owner
  before update of owner_id on public.categories
  for each row execute function public.categories_validate_owner();

-- 3) Al cambiar el owner, se reasignan los tickets de la categoría.
--    SECURITY DEFINER: el admin no tiene grant de update sobre assignee_id;
--    la reasignación la hace la BD, no el cliente.
create or replace function public.categories_reassign_tickets()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.owner_id is distinct from old.owner_id then
    update public.tickets t
       set assignee_id = new.owner_id
     where t.category_id = new.id
       and t.assignee_id is distinct from new.owner_id;
  end if;
  return new;
end;
$$;

drop trigger if exists categories_reassign_tickets on public.categories;
create trigger categories_reassign_tickets
  after update of owner_id on public.categories
  for each row execute function public.categories_reassign_tickets();

-- 4) Historial: registrar el cambio de responsable cuando no viene de un cambio
--    de categoría (ese ya queda como 'category_changed').
create or replace function public.tickets_log_events()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.ticket_events (ticket_id, actor_id, event_type, to_value)
    values (new.id, auth.uid(), 'created', new.source::text);
    return new;
  end if;

  if new.classification_status is distinct from old.classification_status then
    if new.classification_status = 'classified' then
      insert into public.ticket_events (ticket_id, actor_id, event_type, from_value, to_value)
      values (new.id, auth.uid(), 'classified', old.category_id, new.category_id);
    elsif new.classification_status = 'failed' then
      insert into public.ticket_events (ticket_id, actor_id, event_type, to_value)
      values (new.id, auth.uid(), 'classification_failed', new.classification_error);
    end if;
  elsif new.category_id is distinct from old.category_id then
    insert into public.ticket_events (ticket_id, actor_id, event_type, from_value, to_value)
    values (new.id, auth.uid(), 'category_changed', old.category_id, new.category_id);
  elsif new.assignee_id is distinct from old.assignee_id then
    insert into public.ticket_events (ticket_id, actor_id, event_type, from_value, to_value)
    values (new.id, auth.uid(), 'assignee_changed', old.assignee_id::text, new.assignee_id::text);
  end if;

  if new.status is distinct from old.status then
    insert into public.ticket_events (ticket_id, actor_id, event_type, from_value, to_value)
    values (new.id, auth.uid(), 'status_changed', old.status::text, new.status::text);
  end if;

  return new;
end;
$$;
