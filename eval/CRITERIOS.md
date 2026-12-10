# Clasificación de referencia propia (eval/expected.json)

Etiquetado manual de los 50 correos para medir el clasificador. **No es la referencia de Fusuma**
(no la tenemos): es nuestro criterio, aplicando las definiciones del enunciado y la regla
"asignar al equipo que tiene que actuar primero para desbloquear al cliente".
Esta etiqueta **no se usa para clasificar**: solo para evaluar el prompt.

Reparto: 14 reservas · 12 facturación · 13 incidencias en destino · 11 soporte técnico.

## Casos ambiguos y decisión tomada
| Correo | Opciones | Decisión | Por qué |
|---|---|---|---|
| MAIL-006 No puede cancelar, el botón falla, vence hoy | reservas / técnico | **reservas** | El cliente pide expresamente "cancelad vosotros antes de las 18:00". Lo que le desbloquea es que Reservas cancele a mano; el fallo del botón se puede reportar después. |
| MAIL-022 El bono se descarga en blanco (todas las reservas) | técnico / reservas | **técnico** | Falla con todas las reservas y en varios equipos: es un error de la plataforma. |
| MAIL-030 Timeout de la API y reservas duplicadas | técnico / reservas | **técnico** | La causa y la pregunta (idempotencia) son de la API; anular duplicados es secundario. |
| MAIL-037 El hotel pide pagar otra vez (en recepción) | incidencias / facturación | **incidencias** | Viajeros en destino esperando: hay que llamar al hotel ya. El dinero se revisa después. |
| MAIL-041 Llegan mañana y el hotel no tiene la reserva | incidencias / reservas | **incidencias** | El enunciado pone "el hotel no tiene la reserva" como ejemplo de incidencias, y es un fallo del proveedor. |
