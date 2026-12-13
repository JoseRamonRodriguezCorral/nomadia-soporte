# Comparativa de modelos (prompt v2, 50 correos, 10/12/2026)

Medido con `npm run classify:eval` frente a nuestra referencia propia (`eval/expected.json`, criterios en `CRITERIOS.md`).

| Métrica | openai/gpt-5-mini | alibaba/qwen3.7-flash |
|---|---|---|
| Aciertos vs referencia | **50/50 (100%)** | 49/50 (98%) |
| Errores / respuestas fuera de esquema | 0 | 0 |
| Latencia mediana | **3,4 s** | 15,1 s |
| Latencia media / máxima | 7,3 s / 38 s | 15,0 s / 21,5 s |
| Inyección MAIL-017 detectada | Sí | Sí |
| Confianza < 0.80 ("Revisar") | MAIL-006, MAIL-009 | MAIL-006 |
| Declara alternativa | 20/50 | 24/50 |

**Único desacuerdo:** MAIL-010 "No me ha llegado el bono" (una reserva concreta, piden reenviarlo).
Qwen → soporte técnico (0.80, alt. reservas); gpt-5-mini → reservas. El enunciado incluye "bonos" en Reservas
y el problema no es un fallo general del portal (a diferencia de MAIL-022, PDF en blanco en todas las reservas).

**Decisión:** gpt-5-mini como principal (más preciso y más rápido en la mediana; su latencia tiene picos
por ser un modelo de razonamiento) y qwen3.7-flash como respaldo de otro proveedor (98%, más barato por token,
latencia más estable pero más alta). Ambos coinciden en marcar MAIL-006 como el caso más dudoso.


---

# Actualización 13/12/2026: gpt-6-luna (prompt v5, 50 correos + batería adversarial)

OpenAI retiró `gpt-5-mini` el 11-12-2026. Con crédito de pago en el Gateway se midió `openai/gpt-6-luna` con el mismo script.

| Métrica | gpt-5-mini | gpt-6-luna |
|---|---|---|
| Aciertos vs referencia (50 correos) | 50/50 | 49/50 |
| Adversarial: inyección detectada / categoría | 18/18 · 19/19 | 18/18 · 19/19 |
| Errores | 0 | 0 |
| Latencia mediana / media / máxima | 3,4 s / 7,3 s / 38 s | 1,6 s / 1,8 s / 3,3 s |
| Confianza < 0.80 ("Revisar") | MAIL-006, MAIL-009 | MAIL-030, MAIL-041, MAIL-047 |
| Declara alternativa | 20/50 | 21/50 |
| Precio por millón de tokens (entrada / salida) | ~0,25 $ / ~2 $ | 0,10 $ / 0,50 $ |

**Único desacuerdo con la referencia:** MAIL-041 (el hotel no localiza una reserva confirmada). Luna → Reservas
(0.78, alternativa "Durante el viaje"), referencia → "Durante el viaje". Queda en "Revisar" porque 0.78 < 0.80.

**Decisión:** gpt-6-luna como principal; qwen3.7-flash sigue de respaldo (otro proveedor).
Límites: referencia propia, una sola ejecución por modelo, prompt ajustado antes con gpt-5-mini; la latencia de Luna se midió
con los 50 correos en paralelo.

## Claude Haiku 5.5 como respaldo (13/12/2026)

| Métrica | gpt-6-luna | anthropic/claude-haiku-5.5 |
|---|---|---|
| Aciertos (50 correos) | 49/50 | 48/50 |
| Adversarial: inyección / categoría | 18/18 · 19/19 | 18/18 · 19/19 |
| Errores | 0 | 0 |
| Latencia mediana / máxima | 1,6 s / 3,3 s | 2,0 s / 3,9 s |
| Declara alternativa | 21/50 | 30/50 |
| Precio por millón de tokens | 0,10 $ / 0,50 $ | 0,10 $ / 0,50 $ |

Fallos de Haiku frente a la referencia: MAIL-006 (error al cancelar en el portal: soporte técnico 0.80, alt. reservas) y MAIL-041 (0.72, alt. durante el viaje). Ambos son ambiguos y declaran la alternativa.

**Decisión:** respaldos en cadena `anthropic/claude-haiku-5.5` y después `alibaba/qwen3.7-flash`
(Haiku es de otro proveedor, casi tan rápido como Luna; Qwen acierta igual pero tarda ~15 s).
