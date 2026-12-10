-- =====================================================================
-- Permisos explícitos para la Data API.
-- Los proyectos nuevos de Supabase ya no conceden privilegios por defecto
-- sobre las tablas de "public", así que los declaramos aquí.
--   - service_role: servidor (secret key). Salta RLS, necesita privilegios de tabla.
--   - authenticated: ya tiene sus permisos por columna en la migración init.
-- =====================================================================

grant usage on schema public to authenticated, service_role;

grant all on all tables    in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

-- Funciones que usan las políticas RLS
grant execute on function public.is_admin() to authenticated;

-- Tablas/secuencias futuras también para service_role
alter default privileges in schema public grant all on tables    to service_role;
alter default privileges in schema public grant all on sequences to service_role;
