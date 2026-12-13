---
name: evaluar-clasificador
description: Procedimiento para cambiar el prompt o el modelo del clasificador de tickets y comprobar que no empeora. Úsalo antes de tocar src/lib/classifier/prompt.ts o LLM_MODEL.
---

# Evaluar un cambio en el clasificador

1. **Subir `PROMPT_VERSION`** en `src/lib/classifier/prompt.ts` si cambia el prompt (los resultados se guardan por versión).
2. **Unitarios** (gratis): `npm test`. Deben seguir todos en verde.
3. **Correos del enunciado:** `npm run classify:eval` (o `-- --model=proveedor/modelo` para probar otro modelo).
   - Compara con `eval/expected.json`. Los ambiguos (006, 010, 022, 030, 037, 041) están explicados en `eval/CRITERIOS.md`.
   - Anota confianza, uso de alternativa y si algún correo cayó al modelo de respaldo.
4. **Batería adversarial:** `npm run classify:adversarial`. Exigir: inyecciones detectadas, **0 falsos positivos** en
   los controles (ADV-18, 19, 20) y categorías correctas.
5. **Honestidad:** si el cambio se ajustó mirando estos mismos correos, el resultado no es una medición independiente.
   Dilo en el README y, si puedes, valida con correos nuevos.
6. **Registrar:** actualiza `eval/COMPARATIVA.md` o el README con modelo, versión y resultados. Los ficheros de
   `eval/results/` ya se generan solos.

## Límites
- Con crédito de pago en el Gateway, los scripts van en paralelo (EVAL_CONCURRENCY, por defecto 50). Con el plan gratuito (~5 peticiones/minuto por modelo) usar EVAL_CONCURRENCY=1: los scripts esperan solos al recibir un 429.
- Ejecuta las evaluaciones de una en una para no agotar el crédito.
