-- =====================================================================
-- Seguridad: el rol de un usuario nuevo ya NO sale de user_metadata.
-- user_metadata lo elige quien se registra (supabase.auth.signUp({ options: { data } })),
-- así que con la versión anterior cualquiera podía darse de alta como "admin" usando
-- la clave publicable que lleva el navegador. app_metadata solo se puede escribir
-- con la secret key (servidor / seed). Sin rol en app_metadata => 'owner' (sin tickets).
-- Recomendado además: desactivar "Allow new users to sign up" en Supabase Auth.
-- Idempotente.
-- =====================================================================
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
    coalesce((new.raw_app_meta_data ->> 'role')::public.user_role, 'owner')
  );
  return new;
end;
$$;
