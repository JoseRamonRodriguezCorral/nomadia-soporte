-- Segunda categoría plausible que declara el modelo (se muestra en el detalle
-- y ayuda al admin a corregir rápido los casos ambiguos).
alter table public.tickets
  add column ai_alternative_category_id text references public.categories (id);
