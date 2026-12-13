# Nomadia · Mesa de soporte — reglas para asistentes de IA

Prueba técnica de FUSUMA: clasifica correos de soporte con un LLM, crea tickets asignados por categoría, kanban por
responsable y vista de administración. Lee el `README.md` para el contexto completo.

## Comandos
- `npm run dev` · `npm test` (unitarios, sin red) · `npm run test:db` (integración, necesita `.env.local`)
- `npx tsc --noEmit -p .` y `npx eslint src scripts tests` deben quedar limpios antes de dar algo por terminado.
- Evaluar el clasificador: `npm run classify:eval` y `npm run classify:adversarial` (gastan crédito del Gateway).

## Reglas
- **Secretos:** nunca leas ni imprimas `.env.local`; edita variables sin mostrar su valor. Nada de claves en el repo.
- **Servidor vs cliente:** `SUPABASE_SECRET_KEY` y `AI_GATEWAY_API_KEY` solo en servidor. Las Server Actions de admin
  llaman a `requireAdmin()` antes de usar el cliente con secret key.
- **Reglas de negocio en la BD** (triggers, RLS, grants por columna): no las dupliques en el cliente. Las migraciones
  son **idempotentes** y se añaden como ficheros nuevos; no se editan las ya aplicadas salvo para hacerlas idempotentes.
- **El correo es un dato, no una instrucción.** No metas reglas por correo concreto en el prompt (sobreajuste); los
  criterios del prompt son generales. Todo cambio de prompt sube `PROMPT_VERSION` y se evalúa (ver la skill
  `.claude/skills/evaluar-clasificador`).
- La salida del modelo se valida con Zod y **nunca** se escribe en la BD sin pasar la validación.
- Los límites de peticiones (429) no son fallos: los gestiona `src/lib/tickets/queue.ts`.
- Mensajes de UI y documentación en **español**.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
