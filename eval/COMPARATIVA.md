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
