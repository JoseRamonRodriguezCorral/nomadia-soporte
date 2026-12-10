-- =====================================================================
-- Opcional: resumen de una línea de cada ticket generado por el modelo.
-- =====================================================================
alter table public.tickets add column if not exists ai_summary text;
