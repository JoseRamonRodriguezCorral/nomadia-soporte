-- =====================================================================
-- Nomadia Travel · Mesa de soporte — esquema inicial
-- Tablas: profiles, categories, tickets, ticket_events
-- Seguridad: RLS + privilegios por columna + triggers
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------- Tipos ----------
create type public.user_role as enum ('admin', 'owner');
create type public.ticket_status as enum ('new', 'in_progress', 'waiting_customer', 'resolved');
create type public.ticket_source as enum ('email', 'manual');
create type public.classification_status as enum ('pending', 'classified', 'failed');

-- ---------- profiles ----------
-- 1:1 con auth.users. El rol decide qué ve cada usuario.
create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  full_name   text not null,
  email       text not null unique,
  role        public.user_role not null default 'owner',
  created_at  timestamptz not null default now()
);

-- ---------- categories ----------
-- La relación categoría -> responsable vive aquí (requisito 4.3).
-- La descripción se usa también para construir el prompt del clasificador.
create table public.categories (
  id           text primary key,                  -- slug estable: 'bookings', ...
  name         text not null unique,
  description  text not null,
  owner_id     uuid references public.profiles (id) on delete set null,
  sort_order   int  not null default 0
);

insert into public.categories (id, name, description, sort_order) values
  ('bookings', 'Reservas y modificaciones',
   'Crear, modificar, cancelar o confirmar una reserva antes del viaje: fechas, nombres, ocupación, régimen, peticiones especiales, bonos, grupos.', 1),
  ('billing', 'Facturación y pagos',
   'Facturas, cargos, reembolsos, extractos, comisiones, crédito y forma de pago.', 2),
  ('on_trip', 'Incidencias en destino',
   'Fallos del servicio prestado por el proveedor, durante el viaje o después: el hotel no tiene la reserva, overbooking, habitación distinta a la contratada, traslado que no aparece, reclamaciones por la estancia.', 3),
  ('tech_support', 'Acceso y soporte técnico',
   'Problemas con la plataforma: acceso al portal, usuarios y permisos, errores del portal o de la API, credenciales e integraciones.', 4);

-- ---------- tickets ----------
create table public.tickets (
  id                     uuid primary key default gen_random_uuid(),
  -- Id del correo de origen (MAIL-001). UNIQUE => importar dos veces no duplica.
  external_id            text unique,
  source                 public.ticket_source not null,

  -- Correo original completo
  from_name              text,
  from_email             text not null,
  subject                text not null,
  body                   text not null,
  received_at            timestamptz not null default now(),

  -- Gestión
  status                 public.ticket_status not null default 'new',
  category_id            text references public.categories (id),   -- categoría vigente (puede corregirla el admin)
  assignee_id            uuid references public.profiles (id),     -- se deriva SIEMPRE de category_id (trigger)

  -- Resultado del modelo (se conserva aunque el admin corrija)
  classification_status  public.classification_status not null default 'pending',
  ai_category_id         text references public.categories (id),
  ai_confidence          numeric(3,2) check (ai_confidence between 0 and 1),
  ai_reason              text,
  ai_model               text,
  ai_injection_suspected boolean not null default false,
  classification_error   text,
  classified_at          timestamptz,

  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),

  constraint manual_or_email check (source = 'manual' or external_id is not null)
);

create index tickets_assignee_status_idx on public.tickets (assignee_id, status);
create index tickets_category_idx on public.tickets (category_id);
create index tickets_classification_idx on public.tickets (classification_status);

-- ---------- ticket_events ----------
-- Historial: cambios de estado y de categoría, quién y cuándo. actor_id NULL = sistema.
create table public.ticket_events (
  id          bigint generated always as identity primary key,
  ticket_id   uuid not null references public.tickets (id) on delete cascade,
  actor_id    uuid references public.profiles (id) on delete set null,
  event_type  text not null check (event_type in
               ('created', 'classified', 'classification_failed', 'status_changed', 'category_changed')),
  from_value  text,
  to_value    text,
  created_at  timestamptz not null default now()
);
create index ticket_events_ticket_idx on public.ticket_events (ticket_id, created_at);

-- =====================================================================
-- Funciones auxiliares
-- =====================================================================

-- ¿El usuario actual es admin? SECURITY DEFINER para poder leer profiles
-- desde dentro de las políticas RLS sin recursión.
create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'admin'
  );
$$;

-- Al crear un usuario en Auth se crea su profile (nombre/rol desde metadata).
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name, email, role)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.email),
    new.email,
    coalesce((new.raw_user_meta_data ->> 'role')::public.user_role, 'owner')
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- =====================================================================
-- Triggers de tickets
-- =====================================================================

-- 1) Asignación: el responsable se deriva de la categoría (fuente de verdad: categories).
--    Si cambia la categoría, cambia el responsable (requisito 4.3).
create or replace function public.tickets_assign_owner()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.category_id is null then
    new.assignee_id := null;
  elsif tg_op = 'INSERT' or new.category_id is distinct from old.category_id then
    select c.owner_id into new.assignee_id
    from public.categories c where c.id = new.category_id;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger tickets_assign_owner
  before insert or update on public.tickets
  for each row execute function public.tickets_assign_owner();

-- 2) Guardia: un responsable (no admin) solo puede cambiar el estado.
--    auth.uid() es NULL cuando opera el servidor con la secret key (sistema).
create or replace function public.tickets_guard_update()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    if new.category_id is distinct from old.category_id then
      raise exception 'Solo el administrador puede cambiar la categoría';
    end if;
  end if;
  return new;
end;
$$;

create trigger tickets_guard_update
  before update on public.tickets
  for each row execute function public.tickets_guard_update();

-- 3) Historial automático en ticket_events.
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
  end if;

  if new.status is distinct from old.status then
    insert into public.ticket_events (ticket_id, actor_id, event_type, from_value, to_value)
    values (new.id, auth.uid(), 'status_changed', old.status::text, new.status::text);
  end if;

  return new;
end;
$$;

create trigger tickets_log_events
  after insert or update on public.tickets
  for each row execute function public.tickets_log_events();

-- =====================================================================
-- Row Level Security
-- =====================================================================
alter table public.profiles      enable row level security;
alter table public.categories    enable row level security;
alter table public.tickets       enable row level security;
alter table public.ticket_events enable row level security;

-- profiles: cualquier usuario autenticado ve nombres (para mostrar responsables).
create policy "profiles_select_authenticated" on public.profiles
  for select to authenticated using (true);

-- categories: lectura para autenticados; solo admin modifica (p.ej. cambiar owner).
create policy "categories_select_authenticated" on public.categories
  for select to authenticated using (true);
create policy "categories_update_admin" on public.categories
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- tickets: el admin ve todo; un responsable solo los suyos.
create policy "tickets_select_own_or_admin" on public.tickets
  for select to authenticated
  using (public.is_admin() or assignee_id = auth.uid());

create policy "tickets_update_own_or_admin" on public.tickets
  for update to authenticated
  using (public.is_admin() or assignee_id = auth.uid())
  with check (public.is_admin() or assignee_id = auth.uid());
-- Sin políticas de INSERT/DELETE para usuarios: las altas pasan por el servidor
-- (clasificación con LLM), que usa la secret key tras comprobar que es admin.

-- ticket_events: visible si ves el ticket.
create policy "ticket_events_select" on public.ticket_events
  for select to authenticated
  using (
    public.is_admin() or exists (
      select 1 from public.tickets t
      where t.id = ticket_id and t.assignee_id = auth.uid()
    )
  );

-- =====================================================================
-- Privilegios por columna (defensa en profundidad además de RLS)
-- =====================================================================
revoke all on public.profiles, public.categories, public.tickets, public.ticket_events from anon;

revoke insert, update, delete on public.tickets from authenticated;
grant select on public.tickets to authenticated;
grant update (status, category_id) on public.tickets to authenticated;

revoke insert, update, delete on public.ticket_events from authenticated;
grant select on public.ticket_events to authenticated;

revoke insert, update, delete on public.profiles from authenticated;
grant select on public.profiles to authenticated;

revoke insert, delete on public.categories from authenticated;
revoke update on public.categories from authenticated;
grant select on public.categories to authenticated;
grant update (owner_id) on public.categories to authenticated;
