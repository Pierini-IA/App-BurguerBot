# Testing del backend

Última corrida verificada: **2026-12-02 — 1005 tests, 0 fallos** (`mvn test`, ola A de semanas 3 y 4 unida: L7, L10, L11 y front).

## Cómo correr

Requisitos: Java 21, Maven 3.9 y **Docker corriendo** (los tests de integración levantan
Postgres 16 con Testcontainers; ver `docs/DECISIONS.md`, ADR-002).

```bash
cd backend
mvn test                              # toda la suite
mvn test -Dtest=TenantIsolationTest   # una clase
```

No hace falta tener Postgres instalado ni configurar `.env`: la config de test está en
`src/test/resources/application.properties` y apunta a `jdbc:tc:postgresql:16-alpine`. El
contenedor se migra con las mismas migraciones Flyway que producción y se siembra con
`data/initial-data.json`.

En CI (`.github/workflows/ci.yml`) corre el mismo `mvn verify` en cada push y PR.

## Organización por capa

El producto se testea por capas de funcionalidad (L0–L11, ver plan del rework). Cada capa tiene
tests de lógica (unitarios) y, cuando toca datos o permisos, tests de integración contra
Postgres real.

| Capa | Tests | Tipo |
|---|---|---|
| L1 Auth, roles y tenancy | `security/TenantIsolationTest` (cross-tenant: 403 por teléfono ajeno, 404 por id ajeno, el recurso no cambia; roles COCINA/MOSTRADOR; superadmin; sin exposición de password) · `security/LoginAttemptServiceTest` · `controller/AuthControllerTest` | integración + unitario |
| L2 Planes y features | `security/PlanGatingTest` (gating sobre controllers reales: 402 por plan o vencimiento, API key del bot) · `aspect/PlanValidationAspectTest` · `integration/PlanValidationIntegrationTest` · `service/PlanServiceTest` | unitario + integración |
| L3 Menú | `controller/ProductoActualizacionTest` (PUT parcial de producto con JWT real: un campo no toca los demás ni la receta, `recetas: []` vacía, promos y flags se guardan, validación 400 sin cambios, categoría/ingrediente de otro local rechazado) · `controller/AdminControllerTest` · `service/MenuServiceTest` · `service/CatalogoServiceTest` · `service/PromocionServiceTest` · `mapper/ProductoMapperTest` | integración + unitario |
| L4 Stock | `service/StockConcurrenciaIntegrationTest` (sin `@Transactional`, hilos reales contra Postgres: 2 pedidos sobre la última unidad → 1 pasa, 1 falla, stock 0; 10 pedidos con stock 3 → exactamente 3 pasan; restaurar + descontar en la misma transacción; cancelar un pedido restaura el stock) · `controller/IngredienteStockApiTest` (stock o mínimo negativo por API → 400) · `service/StockServiceTest` (validación antes de descontar, suma de items, ingrediente limitante, evento de stock bajo, restauración) | integración + unitario |
| L5 Pedidos | `integration/PedidoEstadosIntegrationTest` (tabla completa de transiciones por rol vía `PATCH /estado` con JWT real: 200 / 403 / 409 y el estado no cambia si falla; cancelar restaura stock, COCINA no cancela; extras persistidos y cobrados; el bot solo cancela/modifica pedidos de su teléfono) · `service/PedidoStateMachineTest` (7×7×5 combinaciones contra la tabla de ADR-007 escrita a mano; EN_CAMINO solo DELIVERY; CONFIRMADO sin entradas) · `service/PedidoServiceEstadosYExtrasTest` (extras: total, local, aplicabilidad, inactivo, repetido; modificar valida productos del local; cancelación restaura stock; notificaciones) · `service/PedidoServiceTest` · `dto/Pedido*Test` · `mapper/PedidoMapperTest` | integración + unitario |
| L6 Cocina / tiempo real | `security/WebSocketSecurityTest` (servidor real + cliente STOMP/SockJS: CONNECT sin token o con token inválido rechazado; origen no permitido → 403; ADMIN recibe su topic; topic de otro local y comodines rechazados; superadmin cualquiera) · `controller/CocinaControllerTest` · `service/WebSocketServiceTest` | integración + unitario |
| L7 Reservas | `integration/ReservasIntegrationTest` (JWT real contra Postgres: solapamiento por franja — la mesa se reutiliza a las 2 h exactas y no antes, grupo grande junta mesas, sin mesas → 400, cancelar libera la franja, `Mesa.disponible` no se toca; fuera de horario / fuera de turno / en el pasado → 400; cupo `maxReservasPorIntervalo` → 400; cancelar o registrar gasto en reserva cerrada → 409 sin cambios, gasto negativo → 400; reserva de otro local por `local_id` → 404 en ver/cancelar/gasto y no aparece en el listado; tool `crear_reserva` sin `SISTEMA_RESERVAS` no crea; seed: todo extra demo asociado a productos y pedido con extra del seed → 201) · `service/ReservaServiceTest` (franja que cruza medianoche, alineación a turnos, asignación de mesas, idempotencia por local, estados) · `mapper/ReservaMapperTest` | integración + unitario |
| L8 Dashboard y reportes | `reportes/DashboardIngresosTest` (ingresos del día excluyen PENDIENTE y CANCELADO; dashboard = reportes para el mismo día con `admin_recoleta` PREMIUM; borde de medianoche 23:30 / 00:00 en hora argentina; JVM en `America/Argentina/Buenos_Aires`; dashboard sin gating en BÁSICO, reportes 402) · `service/ReportesServiceTest` (estados con ingreso, fin de período exclusivo) | integración + unitario |
| L9 Configuración | `security/ConfiguracionLocalTest` (solo ADMIN, validación, bot on/off) · `controller/LocalControllerMiLocalTest` | integración |
| L10 Bot y canales | `ai/BotPersonalizacionTest` (personalización y simulador con JWT real y OpenAI mockeado: COCINA 403; otro local 403 y aislado; superadmin por teléfono; validación de largos/enums → 400 sin guardar; plantillas; simulación donde el modelo pide `crear_pedido` + `crear_reserva` → 0 pedidos, 0 reservas, 0 memoria y 0 envíos a Meta, borrador sin guardar; 15 mensajes OK / 16 → 400; BÁSICO → 402) · `ai/PromptManagerServiceTest` (snapshots del prompt por capas en `test/resources/prompts/`: default sin bloque de personalización, un campo = una línea, orden de capas, sin "Dio Burger") · `channels/MetaWebhookSecurityTest` (firma, dedupe, plan, bot pausado) · `MetaSignatureVerifierTest` · `MensajesProcesadosTest` | integración + unitario |
| L11 Emails | `mail/EmailsIntegrationTest` (GreenMail + Postgres, sin `@Transactional`: bienvenida al crear usuario por API, con marca y sin contraseña; sin email no se manda y email repetido → 400; recuperar con email inexistente → 200 igual y no manda ni registra nada; flujo completo recuperar → link → restablecer → login; token reutilizado, vencido, reemplazado o inventado → 400 y la contraseña no cambia; token guardado solo como SHA-256; rate limit 429 por email+IP; dedupe por `dedupe_key`; reintento de un FALLIDO y tope de intentos; email sensible sin cuerpo no se reintenta) · `mail/MailConfigTest` (sin `SMTP_HOST`: log en dev, falla en `prod`) · `mail/PlantillaEmailTest` (tablas e inline, escape, texto plano) | integración + unitario |
| L11 Emails P1 | `mail/EmailsP1IntegrationTest` (GreenMail + Postgres, sin `@Transactional`, ADR-014: stock bajo al local y sus ADMIN, no a COCINA, una vez por día e ingrediente aunque cruce dos veces, y nada si la transacción hace rollback; error del bot con OpenAI mockeado → un email al ADMIN por hora y tipo, sin teléfono, nombre ni texto del cliente, otro tipo sí avisa, sin ADMIN con email cae al local; resumen diario con pedidos con/sin ingreso, cancelados, borde de medianoche, top productos y stock bajo, segunda corrida no duplica; plan inactivo no recibe, semanal solo PREMIUM; contacto 200 con mensaje al buzón y acuse que no repite el mensaje, 400 por validación, honeypot 200 sin enviar, 429 por IP y por email) | integración |
| L12 Inbox y toma de control | `integration/InboxIntegrationTest` (JWT real + Postgres, buffer de WhatsApp mockeado para entregar en el acto, motor de IA mockeado y adapters espiados: tomar → el bot no responde y el mensaje queda guardado y en la memoria; devolver → vuelve a responder; tomada durante el buffer → el bot no contesta; responder tomada → 201 por el adapter en dry-run sin llamar a Graph API (`WebClient` sin interacciones); responder sin tomar o tomada por otro ADMIN → 409 sin envío; texto vacío o > 4096 → 400; comentario de Instagram → se responde al último comment_id; filtros por estado/canal/búsqueda, no leídos y leer; mensajes paginados con `antesDe`; evento publicado al tomar; conversación de otro local → 404 en ver/mensajes/tomar/devolver/responder y no aparece en el listado, teléfono ajeno → 403, superadmin por teléfono; COCINA y MOSTRADOR → 403; BÁSICO → 402) · `security/WebSocketSecurityTest` (topic `/topic/inbox/{tel}`: ADMIN recibe el suyo; COCINA y otro local rechazados) | integración |
| ADR-015 Pedidos y menú | `integration/PedidosMenuIntegrationTest` (Postgres + JWT real: promo vigente → item a precio de promo y congelado en `precio_producto`, promo de otro día → precio normal, terminar la promo no cambia un pedido hecho; DELIVERY por `POST /api/local/pedido` suma el `costoEnvio` del bot y lo expone en el JSON, RETIRAR no; producto simple prendido se vende sin tocar stock, sigue prendido y aparece disponible en el menú del panel, en el del bot (99 unidades) y en el público; apagado → 400; unique `(local_id, telefono)` y mismo teléfono en el mismo local reutiliza el cliente) · `integration/PedidoEstadosIntegrationTest` (tabla con `LISTO → CANCELADO` solo gestión; ADMIN cancela LISTO sin devolver stock, COCINA 403; CONFIRMADO como destino 409 y un CONFIRMADO viejo pasa a EN_PREPARACION) · `security/TenantIsolationTest` (mismo teléfono en Palermo y Recoleta = dos clientes, el de Recoleta no cambia y "último pedido" no cruza locales) · `service/PedidoServiceEstadosYExtrasTest` (promo vigente/no vigente, promo + extras, envío DELIVERY/RETIRAR/null/0, modificar conserva el envío, cliente buscado y creado en el local; ADMIN cancela LISTO sin stock, COCINA y bot no, CONFIRMADO 409) · `service/PedidoStateMachineTest` · `service/PromocionServiceTest` (`precioDeVenta` con momentos fijos) · `service/StockServiceTest` (simple prendido/apagado, no se pisa el interruptor) | integración + unitario |
| ADR-015 Reservas | `integration/ReservasIntegrationTest` (panel de reservas con Centro BÁSICO → 402 en listar, rango, ver, gasto, cancelar y crear, sin crear nada; Palermo ESTÁNDAR y Recoleta PREMIUM → 200; plan inactivo → 402; duración por local: con 60' la mesa se reutiliza a la hora y `horaFin` = inicio + 60', con 180' se solapa y va a otra mesa, y a las 22:30 termina después del cierre) · `service/ReservaServiceTest` (ventana de solapamiento y `horaFin` con la duración del local; solo se valida el inicio; respaldo 120' sin configuración o fuera de [15, 480]) · `security/ConfiguracionLocalTest` (`duracionReservaMinutos` y resúmenes en el GET con defaults; PUT los cambia sin tocar lo demás; duración 0, 14, 481 o 1440 → 400 sin cambios; 15 y 480 → 200) | integración + unitario |
| ADR-015 Emails | `mail/EmailsP1IntegrationTest` (resumen diario de un día sin pedidos no se envía, el semanal sí aunque no haya pedidos; diario apagado en `configuracion_local` no se envía aunque haya pedidos y vuelve a salir al prenderlo; semanal apagado no se envía y el diario del mismo local sigue saliendo) | integración |
| Otros | `service/HorarioServiceTest` · `LocalServiceTest` · `PrinterServiceTest` · `Webhook*Test` · `PingControllerTest` | unitario |

## Convenciones

- Los tests de controllers con repositorios mockeados mockean también `TenantGuard`: prueban la
  lógica del controller. El aislamiento entre locales se prueba **solo** en
  `TenantIsolationTest`, con usuarios, JWT y base reales.
- Un test nuevo de una capa que toca datos de un local agrega su caso cross-tenant a
  `TenantIsolationTest` (o a una suite propia de la capa con el mismo patrón).
- Tests de integración que modifican datos usan `@Transactional` para revertir al terminar.

## Huecos conocidos (pendientes del plan)

- Sin tests: `ai/` fuera de prompt y simulador (loop real del agente con memoria, tools en modo real), parseo de los adapters de Meta con payloads reales,
- Front: sin tests unitarios. En CI corre el proyecto `sin-backend` de Playwright (API simulada, axe AA de todas las rutas); los E2E contra el backend real (`con-backend`) se corren a mano.
