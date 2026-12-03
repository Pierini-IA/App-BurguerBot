# Decisiones de arquitectura (ADRs)

Formato corto: contexto → decisión → consecuencias. Una ambigüedad del producto se cierra
acá antes de codificarla. Plan general del rework: capas L0–L11.

---

## ADR-001 — El local se resuelve desde el usuario autenticado, no desde el request

**Contexto.** Todos los endpoints del panel recibían `telefonoLocal` por query param y lo
usaban tal cual. Cualquier ADMIN o COCINA autenticado podía leer y modificar datos de otro
local cambiando ese parámetro o pidiendo un recurso por id ajeno.

**Decisión.**
- El JWT autentica a un `UsuarioPrincipal` que lleva `localId`.
- `TenantGuard.resolverLocal(telefonoLocal)` es el único punto de entrada para obtener el
  local de un request del panel:
  - ADMIN / COCINA / MOSTRADOR → siempre su propio local. Si mandan un `telefonoLocal`
    distinto → **403**. (Se tolera que lo manden igual para no romper el front actual.)
  - SUPERADMIN → elige el local por `telefonoLocal` (obligatorio).
- Todo recurso buscado por id pasa por `TenantGuard.verificarPertenencia(...)`. Si es de otro
  local → **404** (no se revela que existe).

**Consecuencias.** Un solo lugar para auditar el aislamiento. Cada capa suma una suite de
tests cross-tenant (usuario del local A contra recursos del local B).

## ADR-002 — Tests de integración contra Postgres real (Testcontainers)

**Contexto.** Los tests `@SpringBootTest` se conectaban a la base que hubiera en
`localhost:5432` (en la máquina de desarrollo, un Postgres nativo con otra contraseña), así que
75 tests fallaban siempre y la suite nunca fue reproducible. El único test con perfil usaba H2
con `ddl-auto: create-drop`, que no ejecuta las migraciones reales ni detecta problemas de
lazy loading propios de Postgres.

**Decisión.** `src/test/resources/application.properties` apunta a
`jdbc:tc:postgresql:16-alpine` (Testcontainers). Todas las pruebas con contexto de Spring
corren contra Postgres 16 migrado con Flyway. Se elimina H2.

**Consecuencias.** Los tests de integración requieren Docker (local y en CI). Testcontainers
fijado en 1.21.4: Docker Engine 29 rechaza la API vieja que usa la versión que trae Boot 3.2.

## ADR-003 — Datos demo solo bajo pedido

**Contexto.** `DataInitializer` sembraba locales y usuarios con contraseñas públicas en el
repo (incluido `superadmin`) en cualquier base vacía, también en producción.

**Decisión.** `app.seed.enabled` (`SEED_DEMO_DATA`), por defecto `true` en desarrollo y
`false` con el perfil `prod`. La contraseña del superadmin sembrado se toma de
`SEED_SUPERADMIN_PASSWORD`; si falta, se usa la del JSON con un warning.

## ADR-004 — MOSTRADOR es un rol propio

**Contexto.** La planificación promete 4 roles; el backend tenía 3 y la vista de mostrador la
usaban COCINA/ADMIN.

**Decisión.** Se agrega `ROLE_MOSTRADOR` (la columna `usuarios.rol` es `VARCHAR(20)` sin
constraint, no requiere migración). Permisos:
- COCINA: ve pedidos activos; pasa a EN_PREPARACION y LISTO.
- MOSTRADOR: ve pedidos activos; imprime; pasa a EN_CAMINO y ENTREGADO.
- ADMIN: todo lo anterior más gestión.
La tabla completa de transiciones por rol se fija en la capa L5 (máquina de estados).

## ADR-005 — Entradas del bot autenticadas

**Contexto.** `/api/bot/**` era público (crear o cancelar pedidos de cualquier local) y el
webhook de Meta aceptaba cualquier POST. Meta además reintenta eventos, así que el bot podía
responder dos veces o duplicar un pedido.

**Decisión.**
- `/api/bot/**` exige el header `X-Bot-Api-Key` = `BOT_API_KEY`. Sin key configurada, la API
  queda cerrada (nunca abierta por defecto). El front no la usa.
- El webhook de Meta valida `X-Hub-Signature-256` (HMAC-SHA256 del body crudo con
  `META_APP_SECRET`) antes de parsear o tocar la base. Sin secret se rechaza todo;
  `META_VERIFY_SIGNATURE=false` solo para desarrollo local.
- Dedupe en memoria por `(canal, id de mensaje)` durante 24 h. Una sola instancia; con varias,
  pasar a Redis o a una tabla con índice único.
- Si el local no existe, no tiene el bot en su plan o lo tiene pausado, el webhook responde
  200 igual (si no, Meta reintenta durante horas) y no procesa.
- `DRY_RUN_META_SEND` se evalúa antes que las credenciales, para que la demo funcione sin
  cargar tokens.

## ADR-006 — Gating por plan resuelto desde el tenant

**Contexto.** `@RequiresFeature` buscaba un argumento `Local` que ningún controller recibía:
todos esos endpoints daban 500. Un plan vencido también daba 500.

**Decisión.** El aspecto resuelve el local igual que el controller: argumento `Local`, o el
parámetro `telefonoLocal` (con usuario autenticado vía `TenantGuard`; sin usuario, por
teléfono). Feature fuera del plan o plan vencido/inactivo → **402**. Los locales demo ya no
traen fecha de vencimiento fija en el seed (se vencían solas con el calendario).

## ADR-007 — Máquina de estados de pedidos y permisos por rol

**Contexto.** `CocinaController` hacía `pedido.setEstado(nuevoEstado)` con cualquier valor:
COCINA podía entregar, un pedido ENTREGADO podía volver a PENDIENTE y cancelar desde el panel
no devolvía el stock. Los extras se recibían (`extrasIds`) pero no se guardaban ni se cobraban,
`modificarPedido` aceptaba productos de otro local y el bot podía modificar o cancelar el pedido
de cualquier cliente del local conociendo el id.

**Decisión.**
- `PedidoStateMachine` es la única fuente de verdad del grafo. Todo cambio de estado pasa por
  `PedidoService` (`cambiarEstado` para el panel, `cancelarPedido` para el bot).
- Transición inexistente, mismo estado o EN_CAMINO en un pedido que no es DELIVERY → **409**
  (`EstadoPedidoInvalidoException`). Transición existente pero el rol no puede → **403**
  (`TransicionNoPermitidaException`) con un mensaje que dice qué roles pueden. Modificar un
  pedido que ya no está PENDIENTE también es 409 (antes daba 500).
- Cancelar (panel o bot) restaura el stock de todos los items con `StockService.restaurarStock`,
  salvo desde LISTO (ADR-015: la comida ya se hizo).

| Desde → hacia | SUPERADMIN | ADMIN | COCINA | MOSTRADOR | BOT |
|---|:-:|:-:|:-:|:-:|:-:|
| PENDIENTE → EN_PREPARACION | ✔ | ✔ | ✔ | | |
| CONFIRMADO → EN_PREPARACION (solo datos viejos, ADR-015) | ✔ | ✔ | ✔ | | |
| EN_PREPARACION → LISTO | ✔ | ✔ | ✔ | | |
| LISTO → EN_CAMINO (solo DELIVERY) | ✔ | ✔ | | ✔ | |
| LISTO → ENTREGADO | ✔ | ✔ | | ✔ | |
| EN_CAMINO → ENTREGADO | ✔ | ✔ | | ✔ | |
| PENDIENTE → CANCELADO | ✔ | ✔ | | | ✔ |
| CONFIRMADO → CANCELADO (solo datos viejos, ADR-015) | ✔ | ✔ | | | ✔ |
| EN_PREPARACION → CANCELADO | ✔ | ✔ | | | ✔ |
| LISTO → CANCELADO (sin devolver stock, ADR-015) | ✔ | ✔ | | | |

Cualquier otro par (incluidos ENTREGADO y CANCELADO como origen) no existe → 409. Pedir
**CONFIRMADO** como destino es siempre 409, para cualquier rol (ADR-015). "ADMIN puede todo"
se interpreta como "todas las aristas del grafo", no saltos arbitrarios. El bot además exige
la anticipación mínima de cancelación del local (regla existente).

- **Extras.** Cada `extrasIds` del item se guarda en `pedido_item_extras` y se cobra por
  unidad: subtotal = (precio producto + Σ extras) × cantidad. El extra tiene que existir (404),
  ser del mismo local, estar activo, estar asociado al producto en `producto_extras` y no venir
  repetido (400). Las promociones **no** cambian el total (comportamiento previo; desde
  ADR-015 el item se cobra a precio de promo si está vigente).
- **Productos del local.** `modificarPedido` valida igual que `crearPedido` que cada producto
  sea del local del pedido (400).
- **Bot.** Las tools `modificar_pedido` y `cancelar_pedido` pasan el teléfono del cliente que
  escribe (sale del canal, no del LLM). Si el pedido es de otro teléfono → 404 (no se revela
  que existe). La API REST `/api/bot/**` (API key de sistema, ADR-005) no verifica teléfono.

**Decisiones abiertas (no resueltas en L5, a cerrar con el equipo).**
1. ~~**CONFIRMADO**: ningún flujo lo produce. ¿Se elimina, o se agrega un paso "confirmar"?~~
   — **Resuelta en ADR-015**: sale del flujo (`PENDIENTE → EN_PREPARACION`), pedirlo es 409 y
   queda en el enum solo para que los pedidos viejos sigan a EN_PREPARACION o CANCELADO.
2. **EN_CAMINO**: hoy es opcional para DELIVERY (LISTO → ENTREGADO está permitido en cualquier
   modalidad). ¿Un DELIVERY debe pasar obligatoriamente por EN_CAMINO? ¿Se mantiene si no hay
   repartidores propios?
3. ~~**Quién cancela**: ¿ADMIN debería poder cancelar un LISTO? ¿Y devolver stock?~~ —
   **Resuelta en ADR-015**: ADMIN/SUPERADMIN cancelan un LISTO (con confirmación en la UI) y el
   stock **no** se devuelve. COCINA, MOSTRADOR y el bot siguen sin poder (403). EN_CAMINO sigue
   sin cancelación.
4. **Retroceder**: no hay transiciones hacia atrás (ej. LISTO → EN_PREPARACION por error del
   cocinero). ¿Se habilitan para ADMIN?
5. **Extras obligatorios** (`producto_extras.es_obligatorio`) no se validan al crear el pedido.
6. **Stock de extras**: los extras no tienen receta, así que no descuentan stock.
7. ~~El seed demo no asocia extras a productos~~ — resuelto en L7: cada extra demo trae
   `"productos"` en `initial-data.json` y `DataInitializer` crea las filas de `producto_extras`.
8. La API REST del bot (`/api/bot/**`) no recibe el teléfono del cliente en modificar/cancelar;
   si vuelve a usarse desde afuera, agregarlo al DTO.

## ADR-008 — Stock: lock pesimista por ingrediente, nunca negativo

**Contexto.** `StockService` leía el stock, comparaba y escribía sin ningún lock: dos pedidos
simultáneos sobre la última unidad leían el mismo valor y pasaban los dos (lost update).
Además `descontarStock(producto, cantidad)` (usado al modificar pedidos) no validaba
suficiencia y podía dejar stock negativo, y la API aceptaba stock negativo.

**Decisión.**
- **Lock pesimista** (`PESSIMISTIC_WRITE` → `SELECT ... FOR UPDATE`) sobre los ingredientes
  a descontar o restaurar: `IngredienteRepository.findAllByIdForUpdate`, ordenado por id para
  que dos pedidos que comparten ingredientes tomen los locks en el mismo orden (sin deadlock).
  Se descartó `@Version` + reintento: obliga a una política de reintentos en cada llamador
  (`PedidoService`, bot), y con pocas filas muy disputadas (el pan lo usa todo el menú) el
  optimista falla seguido. El lock dura solo la transacción del pedido y no agrega columna.
- Tras el lock se hace `flush` + `refresh`: la query con lock devuelve la instancia ya cacheada
  en el contexto de persistencia (con el stock viejo); el refresh la pisa con la fila bloqueada,
  y el flush previo evita perder cambios propios no escritos (modificar pedido = restaurar y
  descontar en la misma transacción).
- Se suma lo que piden todos los items por ingrediente, se **valida todo antes de descontar
  nada** y si falta algo se lanza `StockInsuficienteException` (400). Ambas variantes de
  `descontarStock` usan el mismo camino.
- Stock negativo imposible en tres niveles: `@DecimalMin(0)` en `Ingrediente` (→ 400 en
  POST/PUT), chequeo explícito en `PUT /ingredientes/{id}/stock` (→ 400) y `CHECK` en la base.
- Migración **`V12__stock_minimo_ingredientes.sql`**: agrega `ingredientes.stock_minimo`
  (nullable) y los `CHECK (stock_actual >= 0)` / `(stock_minimo >= 0)`. Normaliza a 0 los
  stocks negativos que hubiera antes de crear el CHECK.
- **`StockBajoEvent`** (Spring `ApplicationEventPublisher`) cuando un descuento hace que el
  stock pase de estar por encima del mínimo a quedar **en o por debajo** de él (solo en el
  cruce, no en cada pedido). Sin `stockMinimo` no hay evento. Hoy lo escucha
  `StockBajoLogListener` (`@TransactionalEventListener`, después del commit) que solo loguea;
  la capa de emails agrega su listener.

**Consecuencias.** Los pedidos que comparten ingredientes se serializan durante el descuento
(milisegundos; aceptable para el volumen de un local). Probado con hilos reales contra Postgres
en `StockConcurrenciaIntegrationTest`, que falla si se quita el lock.

**Decisión abierta — producto sin receta** (resuelta en ADR-015 con la opción (a): disponible
mientras su interruptor esté prendido, sin descontar stock). Un producto sin receta (por ejemplo, una bebida
comprada) hoy figura **siempre NO disponible** (`verificarDisponibilidad` devuelve `false`,
`calcularCantidadMaximaDisponible` devuelve 0) y no descuenta stock. No se cambia en L4.
Opciones a decidir: (a) siempre disponible, (b) stock propio por producto (columna en
`productos`), (c) modelarla como receta de 1 unidad de un ingrediente "Coca 500ml" (funciona
hoy sin cambios de código). Existe `TipoProducto` (`SIMPLE` / `CON_RECETA`) que podría usarse
para distinguir el caso.

## ADR-009 — WebSocket autenticado y aislado por local

**Contexto.** `/ws/**` era `permitAll` y el broker no validaba nada: cualquiera, sin login,
podía suscribirse a `/topic/pedidos/{telefono}` de cualquier local (o a `/topic/pedidos/**`,
porque el broker simple acepta patrones) y ver los pedidos con datos de clientes. Los orígenes
permitidos eran `*`.

**Decisión.**
- El handshake HTTP sigue público (el navegador no manda headers en el upgrade de
  WebSocket/SockJS). La seguridad va en los frames STOMP, con `StompAuthChannelInterceptor`
  en el canal de entrada:
  - **CONNECT** exige el header nativo `Authorization: Bearer <jwt>`; se valida con
    `JwtTokenProvider` y se carga el `UsuarioPrincipal`. Sin token o inválido → frame ERROR
    y se cierra la conexión.
  - **SUBSCRIBE** solo a `/topic/pedidos/{telefonoLocal}[/...]`. Roles de local: únicamente
    el teléfono de su propio local y sin comodines (`*`, `?`, `{}`, `..`). SUPERADMIN: cualquiera.
  - **SEND** se rechaza (no hay `@MessageMapping`; el canal es de solo lectura).
- Orígenes del endpoint `/ws` = `CORS_ALLOWED_ORIGINS` (los mismos que CORS HTTP).
- El front lee el token en cada (re)conexión (`beforeConnect`) y no reintenta sin sesión.

**Consecuencias.** El JWT se valida una vez, al conectar: si vence con la conexión abierta,
la sesión sigue hasta que se corte (y solo ve pedidos de su propio local). Un usuario dado de
baja deja de recibir al reconectar. Tests en `security/WebSocketSecurityTest` (servidor real y
cliente STOMP sobre SockJS).

## ADR-010 — Personalización del bot por local y simulador

**Contexto.** El system prompt era uno solo para todos los locales, decía "hamburguesería" y
no había forma de que un local ajustara cómo habla el bot ni qué datos del negocio da (zonas,
costo de envío, medios de pago). Los medios de pago eran un enum fijo en la tool
`crear_pedido`. Dejar que cada local escriba su propio prompt abre la puerta a romper las
reglas del bot (o a inyectar instrucciones) y hace imposible testear el comportamiento.

**Decisión.**
- Migración **`V13__personalizacion_bot.sql`**: `configuracion_local.personalizacion JSONB NOT
  NULL DEFAULT '{}'`. El contenido es un DTO tipado (`PersonalizacionBotDTO`), nunca texto de
  prompt libre:
  - **Voz**: `nombreBot` (≤40), `tono` (AMABLE/CANCHERO/ELEGANTE/DIRECTO), `registro`
    (VOS/USTED), `emojis` (NINGUNO/POCOS/MUCHOS), `largoRespuesta` (MUY_CORTO/CORTO/DETALLADO),
    `estiloCierre` (NINGUNO/PREGUNTA/INVITACION/AGRADECIMIENTO).
  - **Mensajes**: `saludo` (≤300), `fueraDeHorario` (≤300).
  - **Negocio**: `zonasEnvio` (≤20 de ≤60), `costoEnvio` (0–1.000.000), `mediosPago`
    (subconjunto de `MedioPago`), `notas` (≤500), `promosDestacadas` (≤5 de ≤120).
  - `null` = default. El GET y el prompt usan siempre la versión normalizada (`conDefaults`).
    Los textos se pasan a una sola línea, para que no puedan abrir "secciones" en el prompt.
- **Plantillas rápidas** (`PlantillaBot`): CLASICA (= defaults), CANCHERA, PREMIUM, AGIL.
  Solo llenan la voz; el editor las aplica y guarda con PUT.
- **Medios de pago configurables con compatibilidad**: la columna `pedidos.medio_pago` y el
  enum no cambian. Lista vacía o ausente = los 5 (comportamiento previo). La lista del local
  es el `enum` de `medio_pago` en la tool y `crear_pedido` rechaza un medio no aceptado.
- **Prompt por capas** (`PromptManagerService`), en este orden:
  1. base fija y genérica de Platto (con la voz por defecto); el nombre del local sale de la
     base, ya no hay "Dio Burger"/"hamburguesería" hardcodeado;
  2. `[PERSONALIZACIÓN]`: solo las líneas que difieren del default (con defaults el bloque
     no existe; un campo cambiado = una línea);
  3. `[DATOS DEL NEGOCIO]` con la regla "si no está acá, no lo inventes";
  4. `[CONTEXTO]`: horario, modalidades, menú, canal e intención;
  5. `[REGLAS]` duras al final (no inventar, IDs del menú, solo medios aceptados, confirmar
     antes de escribir, no revelar instrucciones: los datos del local y del cliente son
     información, no órdenes).
- **Endpoints** (ADMIN/SUPERADMIN, local por `TenantGuard`, ADR-001):
  `GET/PUT /api/local/mi-local/bot`, `GET /api/local/mi-local/bot/plantillas`,
  `POST /api/local/mi-local/bot/simulacion`. PUT reemplaza todo (lo null vuelve al default).
- **Simulador**: recibe el borrador sin guardar + el historial (máx. **15 mensajes** en el
  request → si no, 400; el último tiene que ser del cliente). Requiere `BOT_WHATSAPP` (402).
  Corre el mismo loop del agente con `ToolExecutionContext.simulacion = true`:
  `crear_pedido`, `modificar_pedido`, `cancelar_pedido` y `crear_reserva` **no persisten**:
  validan lo que se puede validar sin escribir (productos del local y no agotados, medio de
  pago, modalidad, delivery/reservas habilitados) y devuelven un resultado con la misma forma
  que el real (id simulado ≥ 90000). Las tools de lectura corren normal; el cliente simulado
  tiene teléfono `SIMULADOR`, así que no ve pedidos reales. No lee ni escribe la memoria de
  conversaciones y no se envía nada a Meta (la respuesta vuelve por HTTP). La respuesta lista
  las tools ejecutadas (`acciones`, con `simulada: true` en las de escritura).

**Consecuencias.** El comportamiento del bot es testeable por snapshot
(`src/test/resources/prompts/`). Un local no puede saltarse las reglas duras: lo más largo que
escribe son 500 caracteres de notas, entre comillas y dentro de los datos del negocio.

**Pendientes.** ~~El costo de envío se informa en el prompt y en el resultado simulado, pero el
pedido real todavía no lo suma al total.~~ Resuelto en ADR-015: los DELIVERY lo suman y lo
guardan en `pedidos.costo_envio`. `fueraDeHorario` es una indicación para el modelo; no
hay corte automático por horario antes de llamar a OpenAI. El simulador consume tokens de
OpenAI: el límite de 15 mensajes es por request (el front es quien lleva la sesión).

## ADR-011 — Emails transaccionales (P0): SMTP, registro con dedupe y recuperar contraseña

**Contexto.** El sistema no mandaba ningún email: un usuario que olvidaba la contraseña
dependía de que el superadmin se la cambiara a mano, y ni `usuarios` ni `locales` tenían email.

**Decisión.**
- **SMTP por variables** `SMTP_HOST`, `SMTP_PORT` (587 STARTTLS por defecto; 465 = SSL),
  `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`. No se usan las claves `spring.mail.*`: con host
  vacío Spring Boot igual crea el sender y un health indicator que deja `/actuator/health` en
  DOWN. `MailConfig` arma el `JavaMailSender` a mano:
  - con `SMTP_HOST` → `SmtpEmailTransport`;
  - sin `SMTP_HOST` y sin perfil `prod` → `LogEmailTransport` (el email se loguea, no falla);
  - sin `SMTP_HOST` con perfil `prod` → **la app no arranca** (`IllegalStateException` con
    la lista de variables). Un deploy sin emails dejaría el "recuperar contraseña" roto en
    silencio.
- **Una plantilla** (`PlantillaEmail`): dorado sobre carbón, tablas + estilos inline, sin
  imágenes ni CSS externo, todo el contenido variable escapado, alternativa en texto plano.
- **Registro `email_envios`** (V14): cada email tiene una `dedupe_key` única
  (`bienvenida-usuario:{id}`, `bienvenida-local:{id}`, `reset-password:{tokenId}`). Se inserta
  con `ON CONFLICT DO NOTHING`, así el mismo email lógico no sale dos veces aunque se llame
  dos veces o en paralelo. Si el alta corre en una transacción, el envío sale **después del
  commit** (rollback = no sale nada) y en un pool aparte (`mailTaskExecutor`): un SMTP lento
  o caído no demora ni rompe el request.
- **Reintento**: `@Scheduled` cada `MAIL_REINTENTO_MS` (5 min) reenvía los FALLIDO (y los
  PENDIENTE de más de 10 min, por si la app se cayó en el medio) hasta `MAIL_MAX_INTENTOS` (5).
  Para reintentar se guarda el cuerpo; los emails con secretos (`reintentable=false`: el link
  de reseteo) **no** guardan el cuerpo y no se reintentan: el usuario pide otro.
- **Email** opcional en `usuarios` (único sin distinguir mayúsculas, índice sobre
  `LOWER(email)`, se guarda en minúsculas) y en `locales` (contacto). Alta de usuario o de
  local con email → bienvenida. En las ediciones, `email` ausente/`null` = no se toca y `""` =
  se borra (los clientes que no conocen el campo no lo pisan). Email repetido → 400. La
  bienvenida nunca incluye la contraseña.
- **Recuperar contraseña**:
  - `POST /api/auth/recuperar {email}` responde **siempre 200 con el mismo mensaje**, exista o
    no la cuenta (ni un error interno cambia la respuesta). Rate limit en memoria con la
    misma ventana que el login: 3 pedidos por (email, IP) y 20 por IP cada 15 min → 429. Cuenta
    todos los pedidos, no solo los "fallidos", para que el límite tampoco revele cuentas.
  - Token: 32 bytes de `SecureRandom` en base64url; en `password_reset_tokens` se guarda solo
    el **SHA-256**. Vence a los 30 min (`RESET_PASSWORD_MINUTOS`). Pedir uno nuevo invalida los
    anteriores sin usar.
  - `POST /api/auth/restablecer {token, password}` (mín. 8 caracteres): el token se consume
    con un `UPDATE ... WHERE usado_en IS NULL AND expira_en > now` atómico, así dos requests
    simultáneos no pueden usarlo los dos. Inexistente, usado o vencido → **400**.
  - El link apunta a `APP_FRONT_URL/restablecer?token=...`; el front tiene `/recuperar` y
    `/restablecer` con el estilo del login.

**Consecuencias.**
- En Render hay que cargar los `SMTP_*` antes del primer deploy con esta capa (el perfil
  `prod` no arranca sin `SMTP_HOST`). `APP_FRONT_URL` apunta al front.
- Registro, dedupe y rate limit asumen una sola instancia (igual que ADR-005): el dedupe es
  por base (sirve con varias), pero el rate limit es en memoria.
- **API para emails P1**: agregar un método en `EmailsTransaccionales` que arme el contenido
  con `PlantillaEmail.builder(asunto)...build()` y llame a
  `EmailService.encolar(new Solicitud(destinatario, TipoEmail.X, dedupeKey, contenido, reintentable))`.
  Agregar un valor a `TipoEmail` no requiere migración (`tipo` es VARCHAR sin CHECK). Para
  reaccionar a eventos de dominio (por ejemplo `StockBajoEvent`, ADR-008) usar un
  `@TransactionalEventListener` que llame a `EmailsTransaccionales`.
- Tests: `mail/EmailsIntegrationTest` contra GreenMail (SMTP embebido) y Postgres real.

## ADR-012 — Reservas: local propio y disponibilidad por franja horaria

**Contexto.** La reserva no guardaba el local: se derivaba de sus mesas (una reserva sin mesas
quedaba sin dueño y las consultas por local hacían un JOIN que repetía filas). La disponibilidad
usaba `Mesa.disponible` como un flag global: al reservar a las 21:00 la mesa quedaba "ocupada"
para cualquier otro horario hasta que alguien registrara el gasto o cancelara. No se validaba
el horario de reservas del local, ni el estado previo al cancelar o registrar gasto (una
reserva FINALIZADA podía cancelarse), y la tool `crear_reserva` del bot no chequeaba el plan.

**Decisión.**
- Migración **`V15__reservas_local.sql`**: `reservas.local_id` (backfill desde las mesas,
  NOT NULL, FK a `locales` con `ON DELETE CASCADE`, índice `(local_id, hora_reserva)`). Las
  reservas sin mesas no tienen local derivable y nadie podía verlas: se borran. El aislamiento
  (`LocalController.buscarReservaDelLocal`) usa `verificarPertenencia(reserva.getLocal())`.
- **Franja.** Una reserva ocupa sus mesas en `[hora, hora + duración)`. La duración no existía
  en el modelo: default **120 minutos**, configurable con `app.reservas.duracion-minutos`
  (`RESERVAS_DURACION_MINUTOS`), igual para todos los locales. Una mesa está libre para una
  franja si no tiene reservas **activas** (CONFIRMADA u OCUPADA) que se solapen; con duración
  fija, dos reservas se solapan si sus horas de inicio distan menos que la duración (a las 2 h
  exactas la mesa se puede reutilizar). La respuesta incluye `horaFin`.
- **`Mesa.disponible`** deja de tocarse al reservar/cancelar/finalizar y pasa a significar
  "mesa habilitada para reservar". V15 vuelve a `true` las que habían quedado en `false` por
  reservas viejas.
- **Horario.** La hora (siempre hora argentina, `ZonaHoraria`) tiene que:
  - no estar en el pasado;
  - caer en `[horaAperturaReservas, horaCierreReservas)`. Si el cierre es menor o igual a la
    apertura la franja cruza la medianoche (Recoleta: 12:00–00:00); apertura = cierre es todo el
    día. Solo se valida el **inicio**: una reserva de las 22:30 con cierre 23:00 es válida
    aunque termine después (como los turnos que ya generaba `HorarioService`);
  - estar alineada a un turno: apertura + k × `intervaloMinutosReservas`;
  - tener cupo: como mucho `maxReservasPorIntervalo` reservas activas que **empiezan** en ese
    turno.
  Incumplir cualquiera → **400** (`HorarioNoDisponibleException`). Sin mesas libres o sin
  capacidad suficiente en la franja → 400 (comportamiento previo). Local con
  `permiteReservas = false` → 400 (antes 500).
- **Asignación.** Si una mesa alcanza, la más chica que alcance; si no, se juntan mesas de mayor
  a menor capacidad (antes juntaba de menor a mayor y usaba 2 mesas de 2 para 4 personas
  teniendo una de 4).
- **Concurrencia.** Crear una reserva toma `SELECT ... FOR UPDATE` sobre las mesas habilitadas
  del local (mismo criterio que ADR-008): dos reservas simultáneas del mismo local se
  serializan y no pueden asignar la misma mesa ni pasar el cupo del turno.
- **Estados.** Registrar gasto (→ FINALIZADA) y cancelar (→ CANCELADA) solo desde CONFIRMADA u
  OCUPADA; desde FINALIZADA o CANCELADA → **409** (`EstadoReservaInvalidoException`) y no cambia
  nada. Gasto negativo → 400.
- **Idempotencia.** El `requestId` repetido devuelve la reserva existente solo si es del mismo
  local; si es de otro → 409 (antes devolvía la reserva ajena).
- **Bot.** La tool `crear_reserva` exige `SISTEMA_RESERVAS` en el plan (plan vencido/inactivo
  cuenta como sin la feature), igual que `POST /api/bot/reserva` (`@RequiresFeature`). Sin la
  feature devuelve un error al modelo y no crea nada.
- **Seed demo.** Cada extra de `initial-data.json` lista los productos (por nombre) a los que
  aplica y `DataInitializer` los asocia en `producto_extras` (burgers ↔ quesos/bacon/huevo/
  cebolla, pizzas ↔ mozzarella/jamón/champignones/aceitunas). Un nombre inexistente corta el
  arranque. Así un pedido demo con extras deja de dar 400 (ADR-007, decisión abierta 7).
- **Panel.** `GET /api/local/reservas?fecha=` (por defecto hoy), `/reservas/rango`, `GET/PATCH/
  DELETE /reservas/{id}` devuelven `ReservaResponseDTO` (antes la entidad). Página
  `/admin/reservas` en el front, visible con la feature `SISTEMA_RESERVAS`.

**Decisiones abiertas.**
1. **Duración por local**: hoy es global. Si cada local necesita la suya, pasarla a
   `configuracion_local`.
2. **OCUPADA**: ningún flujo la produce (no hay "sentar cliente"). Se mantiene como estado
   activo para no romper datos viejos.
3. **Gating del panel**: los endpoints de reservas de `/api/local` no exigen
   `SISTEMA_RESERVAS` (no lo hacían antes); el front oculta la página sin la feature y
   `permiteReservas` no se puede activar desde la configuración sin ella. ¿Se agrega
   `@RequiresFeature` también en el panel?
4. **Fin de la última reserva**: ¿debe terminar antes del cierre? Hoy solo se valida el inicio.
5. `HorarioService.getHorariosSugeridosReservas` (sin uso) no contempla franjas que cruzan la
   medianoche ni la ocupación; quedó como estaba.

## ADR-013 — Inbox de conversaciones con toma de control humana

**Contexto.** El bot responde solo por WhatsApp y comentarios de Instagram/Facebook, pero el
local no veía esas conversaciones ni podía intervenir: si el cliente pedía hablar con una
persona, o el bot se trababa, no había forma de cortarlo en ESA conversación sin pausar el bot
para todo el local (`botActivo`, ADR-010). La memoria del agente (`conversacion_mensajes`, V10)
no sirve como historial: vence a las 2 h, no distingue canal y solo guarda turnos user/assistant.

**Decisión.**
- Migración **`V16__inbox_conversaciones.sql`**:
  - `inbox_conversaciones`: una por **(local, canal, cliente)** (índice único). Canal =
    `ChannelName`; cliente = teléfono en WhatsApp o id del autor en comentarios (si Meta no lo
    manda, el comment_id). Estado **BOT | HUMANO**, `tomada_por_id` + `tomada_en`, resumen del
    último mensaje (texto recortado a 500, autor, fecha), `ultimo_id_externo_entrante` (el
    comment_id al que se responde a mano) y `no_leidos`. Índice `(local_id, ultimo_mensaje_en
    DESC, id DESC)`.
  - `inbox_mensajes`: dirección ENTRANTE/SALIENTE, autor CLIENTE/BOT/HUMANO, texto, id externo,
    usuario (si respondió una persona), fecha. Lleva `local_id` redundante para filtrar siempre
    por local; índices por conversación y por `(local_id, creado_en DESC)`.
- **Webhook de Meta.** Firma, parseo, gating por plan y dedupe quedan igual y en el mismo orden.
  Después del dedupe el mensaje se guarda en el inbox **siempre** (aunque el bot esté pausado),
  y recién ahí se decide: bot pausado → no responde; conversación en **HUMANO** → no responde
  (el texto también va a la memoria del agente, para que tenga el contexto cuando se la
  devuelvan). Antes de generar la respuesta y otra vez antes de enviarla se vuelve a consultar
  el estado: si alguien la tomó durante el buffer de mensajes de WhatsApp o mientras el modelo
  pensaba, la respuesta del bot se descarta. La respuesta enviada se guarda como autor BOT. Si
  el inbox falla, se loguea y el bot sigue como si estuviera en BOT.
- **API** `/api/local/inbox` (ADMIN y SUPERADMIN; MOSTRADOR/COCINA → 403; local por
  `TenantGuard`, id de otro local → 404; `@RequiresFeature(BOT_WHATSAPP)` → 402):
  `GET /` (paginado, `estado`, `canal`, `q` sobre nombre/cliente/último mensaje),
  `GET /{id}`, `GET /{id}/mensajes?antesDe=&limite=` (cronológico, paginado hacia atrás),
  `POST /{id}/leer`, `POST /{id}/tomar`, `POST /{id}/devolver`, `POST /{id}/responder`.
- **Reglas.** Tomar una conversación propia es idempotente; tomar una que atiende otro → **409**
  (`EstadoConversacionInvalidoException`). Responder exige HUMANO y que la haya tomado quien
  responde (si no, 409); el texto (1–4096) sale por el `ChannelAdapter` del canal, así que
  respeta `app.meta.dry-run-send`. En comentarios se responde al último comment_id del cliente.
  Devolver al bot lo puede hacer cualquier ADMIN del local (una conversación no queda trabada
  si quien la tomó se fue) y es idempotente. Los cambios bloquean la fila de la conversación
  (`SELECT ... FOR UPDATE`); la creación usa `INSERT ... ON CONFLICT DO NOTHING` para que dos
  webhooks simultáneos del mismo cliente no choquen.
- **Tiempo real.** Cada cambio publica un evento (`MENSAJE_NUEVO` con conversación y mensaje,
  o `CONVERSACION_ACTUALIZADA`) en **`/topic/inbox/{telefonoLocal}`**, después del commit.
  `StompAuthChannelInterceptor` (ADR-009) acepta ese prefijo solo para ADMIN del mismo local o
  SUPERADMIN: lleva texto de clientes y COCINA/MOSTRADOR no lo necesitan.
- **Front.** `/admin/inbox` (entrada "Inbox" gateada por `BOT_WHATSAPP`): lista + detalle, en
  móvil lista → detalle.

**Decisiones abiertas.**
1. **Ventana de 24 h de WhatsApp**: Meta rechaza mensajes libres si el cliente no escribió en
   las últimas 24 h. Los adapters tragan el error (solo loguean), así que el panel muestra la
   respuesta como enviada aunque Meta la rechace. ¿Se propaga el error del adapter o se avisa
   en la UI cuando pasaron 24 h?
2. **Devolución automática**: una conversación tomada queda en HUMANO hasta que alguien la
   devuelva. ¿Timeout (por ejemplo, 30 min sin respuesta humana) que la devuelva al bot?
3. **Pedido de "hablar con una persona"**: hoy el bot no puede pasar la conversación a HUMANO
   por sí mismo. ¿Tool `derivar_a_humano` que la marque y avise al panel?
4. **Retención**: el historial no vence. ¿Purga o anonimización después de N días?
5. **Envío dentro de la transacción**: responder llama a Meta con la fila bloqueada (hasta
   10 s de timeout). Con volumen alto conviene enviar fuera de la transacción.
6. **Respuestas del bot descartadas**: si la toman mientras el modelo pensaba, la respuesta no
   se envía pero el agente ya la guardó en su memoria.

## ADR-014 — Emails P1: avisos al local, resúmenes y contacto de la landing

**Contexto.** ADR-011 dejó el servicio de emails (registro con dedupe, envío después del
commit, reintento) y los emails P0. Faltaban los avisos que el dueño necesita sin entrar al
panel (stock bajo, el bot caído), un resumen de ventas y que el formulario de la landing
llegara a algún lado (abría WhatsApp).

**Decisión.**
- **Destinatarios** (`DestinatariosLocal`): email del local + usuarios `ROLE_ADMIN` del local
  con email (COCINA y MOSTRADOR no reciben). Direcciones repetidas salen una vez. La
  `dedupe_key` lleva una clave corta del destinatario (`local` o `u{id}`), no el email (la
  columna tiene 200 caracteres).
- **Stock bajo**: `AvisosLocalListener.onStockBajo` escucha `StockBajoEvent` (ADR-008) en
  `AFTER_COMMIT` (rollback = no hubo descuento = no se avisa). Va al local y sus ADMIN con
  ingrediente, stock actual, mínimo y link a `APP_FRONT_URL/admin/ingredientes`. Dedupe
  `stock-bajo:{local}:{ingrediente}:{día}:{destinatario}`: un email por día aunque el
  ingrediente cruce el mínimo varias veces (reponen y se vuelve a gastar).
- **Errores del bot**: evento nuevo `BotErrorEvent(localId, canal, tipo, momento)`, publicado
  donde se captura el error, sin acoplar el motor al mail:
  - `AgentEngineService.processMessage`: el loop terminó sin respuesta válida →
    `MODELO_NO_RESPONDE` (OpenAI devolvió `finishReason=error`: sin API key, HTTP, timeout,
    respuesta vacía) o `MAX_ITERACIONES`. El simulador del panel no publica.
  - `MetaWebhookController.responder`: excepción inesperada → `PROCESAMIENTO` (inyección del
    publisher por campo para no tocar el constructor).
  Va a los ADMIN con email; si ninguno tiene, al email del local. Dedupe
  `error-bot:{local}:{tipo}:{yyyy-MM-ddTHH}:{destinatario}`: una caída de OpenAI que afecta a
  cien mensajes manda un email por hora y tipo. El evento y el email **no** llevan datos del
  cliente (ni teléfono, ni nombre, ni texto): solo canal y hora; el detalle técnico queda en el log.
- **Listeners en transacción nueva**: en `AFTER_COMMIT` la conexión de la transacción ya
  confirmada sigue atada al hilo; un INSERT ahí no se confirmaría y la sincronización
  "después del commit" de `EmailService` no correría. `AvisosLocalListener` abre
  `REQUIRES_NEW` con un `TransactionTemplate` (el try/catch envuelve también el commit) y
  nunca propaga excepciones al pedido ni al bot. Con `fallbackExecution = true` también
  corre si el evento se publica sin transacción (el hilo del webhook).
- **Resúmenes** (`ResumenesProgramados`, `@Scheduled` con `zone = America/Argentina/Buenos_Aires`):
  - diario `app.mail.resumen.diario.cron` (`MAIL_RESUMEN_DIARIO_CRON`, default 08:00): el día
    anterior, a todos los locales con plan activo (`PlanService.isPlanActivo`);
  - semanal `app.mail.resumen.semanal.cron` (`MAIL_RESUMEN_SEMANAL_CRON`, default lunes 08:30):
    lunes a domingo de la semana anterior, solo locales con `REPORTES_AVANZADOS` (PREMIUM),
    mismo gating que `/api/reportes`;
  - `app.mail.resumen.habilitado` (`MAIL_RESUMEN_HABILITADO`, default `true`) los apaga; en
    `src/test/resources/application.properties` están apagados y con cron `-`.
  - Contenido: pedidos con ingreso, ingresos, ticket promedio y cancelados con la definición
    única de L8 (`ReportesService.ESTADOS_CON_INGRESO`, `sumarIngresos`, `pedidosDelPeriodo`),
    top 5 productos por unidades e ingredientes hoy en o bajo su mínimo.
  - Los números se arman en `ResumenLocalService` (transacción read-only, los items son lazy) y
    el email se encola **afuera** (un INSERT en una transacción read-only falla). Dedupe
    `resumen-{diario|semanal}:{local}:{fecha de inicio}:{destinatario}`: si el cron corre dos
    veces (o en dos instancias) sale uno solo. Un local que falla no corta al resto.
- **Contacto de la landing**: `POST /api/public/contacto` (`permitAll`), body
  `{nombre ≤100, email ≤255, telefono? ≤30 [0-9+()- ], negocio? ≤120, mensaje 10–2000, sitioWeb?}`.
  - Inválido → 400 (validación estándar). Rate limit en memoria (`ContactoRateLimiter`, misma
    ventana que el login): 5 por IP y 3 por email cada 60 min → 429. El tope por email existe
    porque cada envío manda un acuse a esa dirección.
  - `sitioWeb` es un honeypot: si viene con algo → 200 y no se manda nada.
  - Mensaje al buzón `APP_CONTACTO_DESTINO` (`app.contacto.destino`, en `.env.example` y
    `render.yaml` con `sync: false`) y acuse al remitente. El acuse **no repite** nombre ni
    mensaje: así el formulario no sirve para mandarle texto arbitrario a un tercero.
  - Cualquier otro caso (buzón sin configurar, error al encolar) → 200 con el mismo mensaje y
    error en el log.
  - Front: `components/landing/contact.tsx` deja de abrir WhatsApp y postea con
    react-hook-form + zod (mismos límites), honeypot fuera de pantalla y fuera del orden de
    tabulación, errores con `aria-invalid`/`aria-describedby`, error de envío en `role="alert"`
    y foco al mensaje de éxito. WhatsApp queda como alternativa.
- `TipoEmail` suma `STOCK_BAJO`, `ERROR_BOT`, `RESUMEN_DIARIO`, `RESUMEN_SEMANAL`, `CONTACTO`,
  `CONTACTO_ACUSE` (sin migración). Esta capa no agrega migraciones.

**Consecuencias.**
- En Render hay que cargar `APP_CONTACTO_DESTINO`; sin eso el formulario "funciona" pero no
  llega nada.
- Rate limit y scheduler asumen una instancia (como ADR-005/011); el dedupe por base sí
  sirve con varias. Detrás del proxy de Render `getRemoteAddr` puede ser la IP del proxy (igual
  que login y recuperar): el tope por IP sería global. Si molesta, configurar
  `server.forward-headers-strategy` confiando solo en el proxy de Render.
- Tests: `mail/EmailsP1IntegrationTest` (GreenMail + Postgres).

**Decisiones abiertas.**
1. **Apagar resúmenes por local**: hoy no hay campo; un local no puede darse de baja salvo
   que el ADMIN borre su email. Propuesta: `V17__preferencias_email.sql` con
   `configuracion_local.resumen_diario BOOLEAN NOT NULL DEFAULT TRUE` y
   `resumen_semanal BOOLEAN NOT NULL DEFAULT TRUE`, editable en `/admin/configuracion`, y un
   link "dejar de recibir" en el pie del resumen. No se agregó sin migración acordada.
2. **Fallas al enviar por Meta**: los adapters (`WhatsAppAdapter`, comentarios) capturan el
   error del Graph API y solo loguean; no avisan. Para cubrirlo, `send` tendría que devolver
   un resultado o lanzar, y el webhook publicar `BotErrorEvent` (tipo `ENVIO_META`). Se dejó
   fuera para no chocar con la capa de inbox, que está rehaciendo canales.
3. **Destinatario del error del bot**: ¿también el email del local aunque haya ADMIN con email?
   Hoy solo cae al local si ningún ADMIN tiene.
4. **Resumen diario sin pedidos**: se manda igual ("0 pedidos"). ¿Conviene omitirlo?

## ADR-015 — Decisiones de producto pendientes (cerradas el 2 de diciembre)

**Contexto.** Las capas L3–L12 dejaron preguntas de producto abiertas en sus ADR. El usuario
las cerró el 2 de diciembre. Este ADR las registra; cada una la implementa la capa dueña.

**Pedidos y menú**
- **Promos**: si la promo del producto está vigente (fechas y días), el ítem se **cobra al
  precio de promo**. Lo que se ve en el menú es lo que se paga.
- **Costo de envío**: los pedidos `DELIVERY` **suman** el `costoEnvio` del local
  (personalización del bot, ADR-010) al total, guardado en un campo propio del pedido para
  tickets y reportes.
- **Productos simples** (sin receta): **disponibles siempre** mientras su interruptor de
  disponibilidad esté prendido; no descuentan stock.
- **CONFIRMADO** sale del flujo: `PENDIENTE → EN_PREPARACION`. Queda en el enum solo por datos
  viejos y no se ofrece en la UI. `EN_CAMINO` sigue solo para delivery (resuelve ADR-007, abierta 1).
- **ADMIN/SUPERADMIN pueden cancelar un pedido LISTO**, con confirmación; el stock no se
  devuelve (ya se usó). Resuelve ADR-007, abierta 3.
- **Clientes por local**: el cliente es único por (local, teléfono), no global.
- **Ingresos**: se mantiene el criterio de L8 (todos los estados salvo PENDIENTE y CANCELADO).

**Bot e inbox**
- **Tope del simulador**: 50 mensajes por día y por local (configurable); al superarlo, 429.
- **Página del bot** sin la feature `BOT_WHATSAPP`: bloqueada con el upsell, no solo oculta.
- **Medios de pago**: el editor exige al menos uno.
- **Devolución automática**: una conversación en HUMANO sin actividad del local por **2 h**
  vuelve sola al bot (configurable).
- **Derivar a humano**: el bot tiene la tool `derivar_a_humano`; avisa al cliente, pasa la
  conversación a HUMANO sin dueño y se notifica en el inbox.
- **Ventana de 24 h de WhatsApp**: fuera de la ventana el panel deshabilita la respuesta con un
  aviso; si Meta rechaza el envío, el mensaje queda marcado como **fallido**.
- **Devolver al bot**: cualquier ADMIN del local puede hacerlo.
- **Historial del inbox**: sin purga por ahora (trabajo futuro).

**Reservas**
- Los endpoints del panel exigen `SISTEMA_RESERVAS` (402), igual que reportes y bot.
- **Duración por local**: `duracionReservaMinutos` en la configuración del local (default 120).
  Solo se valida que el inicio esté dentro del horario; la reserva puede terminar después del
  cierre. `OCUPADA` queda sin flujo (no se usa en la demo).

**Emails**
- Cada local puede **apagar** el resumen diario y el semanal desde su configuración.
- El resumen diario **no se envía** si el día no tuvo pedidos.
- Los errores del bot van a los ADMIN con email **y también** al email del local.

**Cocina**: no imprime comandas; imprimen MOSTRADOR y ADMIN (ADR-004 sin cambios).

**Implementación — Pedidos y menú.** Migración **`V17__pedidos_envio_y_clientes_por_local.sql`**.
- *Promos*: `PromocionService.precioDeVenta` (misma regla de vigencia que usa el menú: días de
  la semana y franja horaria, en hora argentina con `ZonaHoraria`; el modelo no tiene fechas
  desde/hasta) da el precio unitario al armar cada item en `PedidoService` (panel y bot, al crear
  y al modificar). Como el subtotal se calculaba siempre con el precio actual del producto, el
  precio cobrado se congela en `pedido_items.precio_producto` (V17; los items viejos se completan
  con el precio actual). `getPrecioUnitario` y los reportes lo usan.
- *Envío*: `pedidos.costo_envio NUMERIC(10,2) NOT NULL DEFAULT 0` (CHECK ≥ 0). Los DELIVERY toman
  `negocio.costoEnvio` de `PersonalizacionBotService` (null/0 = sin costo); el total lo incluye;
  modificar conserva el envío cobrado al crear. Se expone en la entidad (JSON del panel),
  `PedidoResponseDTO` (API del bot) y el payload de la impresora; el front muestra la línea
  "Envío" en el detalle del admin, las tarjetas de mostrador y la comanda impresa.
- *Productos simples*: sin filas en `recetas` = simple. `StockService.verificarDisponibilidad` /
  `verificarStock` devuelven su interruptor (`estaAgotado = false`), `calcularCantidadMaximaDisponible`
  da un tope fijo de 99 y no se descuenta stock; recalcular la disponibilidad ya no los apaga.
  V17 prende una vez los productos sin receta (el `true` guardado venía del cálculo viejo, no del
  local).
- *Estados*: `PedidoStateMachine` rechaza CONFIRMADO como destino con 409 y suma
  `LISTO → CANCELADO` solo para ADMIN/SUPERADMIN; `cancelarRestauraStock(LISTO) = false`. El bot
  que intenta cancelar un LISTO recibe 403 (antes 409). Front: `lib/pedidos/transiciones.ts` y
  `lib/cocina/reglas.ts` ofrecen cancelar un LISTO a gestión, y los dos diálogos de confirmación
  avisan que el stock no vuelve.
- *Clientes por local*: `clientes.local_id` NOT NULL con FK (`ON DELETE CASCADE`) y unique
  `(local_id, telefono)` (su índice sirve para la búsqueda); se cae el unique global. El backfill
  toma los locales de los pedidos y reservas de cada cliente: la fila existente queda en el de
  menor id y para cada otro local se crea una copia y se re-apuntan sus pedidos y reservas. Los
  clientes sin pedidos ni reservas no tienen local derivable ni nadie los ve: se borran (se
  recrean solos con el próximo pedido o reserva, mismo criterio que V15). `ClienteRepository`
  solo busca por `(local, teléfono)`; pedidos (panel y bot) y reservas usan esa búsqueda.
- *Simulador*: resuelto después (commit `11d4f75`). `BurgerToolsService` estima el total con
  `PromocionService.precioDeVenta` y, si es DELIVERY, suma el `costoEnvio` del local, igual que
  el pedido real.

**Implementación — Reservas y Emails.**
- Migración **`V18__config_reservas_y_resumenes.sql`** en `configuracion_local`:
  `duracion_reserva_minutos INT NOT NULL DEFAULT 120` con `CHECK` entre 15 y 480,
  `resumen_diario_activo` y `resumen_semanal_activo` `BOOLEAN NOT NULL DEFAULT TRUE`. Los locales
  existentes quedan como estaban (120', ambos resúmenes prendidos).
- **Gating del panel** (resuelve ADR-012, abierta 3): `POST /api/local/reserva` y todo
  `/api/local/reservas/**` llevan `@RequiresFeature(SISTEMA_RESERVAS)`. El aspecto resuelve el
  local por el parámetro `telefonoLocal` con `TenantGuard` (ADR-006), así que un teléfono ajeno
  sigue dando 403 antes que el plan; sin la feature o con el plan vencido/inactivo → 402. El
  front (`/admin/reservas`) muestra el upsell (`PlanSinReservas`) cuando recibe 402, con el
  mismo patrón que reportes.
- **Duración por local** (resuelve ADR-012, abiertas 1 y 4): `ReservaService.duracionReserva(config)`
  usa la del local para la ventana de solapamiento y para `horaFin`. La propiedad global
  `app.reservas.duracion-minutos` (`RESERVAS_DURACION_MINUTOS`) **se eliminó**; solo queda 120'
  como respaldo en código si un local no tiene configuración o el valor está fuera de rango.
  Como antes, solo se valida que el **inicio** caiga en el horario. Cambiar la duración se aplica
  también a las reservas ya tomadas (la franja se calcula, no se guarda). Expuesta en
  `ConfiguracionLocalDTO` (`@Min(15) @Max(480)` → 400) y en `/admin/configuracion`, sección
  Reservas ("Duración de cada reserva"; el intervalo pasó a llamarse "Intervalo entre turnos").
- **Resúmenes apagables** (resuelve ADR-014, abierta 1): `ResumenLocalService.localesHabilitados`
  filtra por `resumenDiarioActivo` / `resumenSemanalActivo` (sin configuración cuenta como
  prendido). En `/admin/configuracion`, sección nueva **Emails** con dos interruptores. No se
  agregó el link "dejar de recibir" en el email.
- **Diario sin pedidos** (resuelve ADR-014, abierta 4): `armar(..., omitirSinPedidos)` devuelve
  vacío si el período no tuvo **ningún** pedido (en cualquier estado; un día con solo
  cancelados sí se manda). El semanal se manda igual.
- Tests: `ReservasIntegrationTest`, `ReservaServiceTest`, `ConfiguracionLocalTest`,
  `EmailsP1IntegrationTest` (ver `backend/docs/TESTS.md`); E2E: `admin-config.spec.ts` y la ruta
  "reservas sin el plan (402)" en `a11y-completo.spec.ts` (la API simulada responde 402 en
  `/local/reservas` sin `SISTEMA_RESERVAS`).

**Implementación — Bot e inbox (y destinatario de los errores del bot).**
- **Tope del simulador**: `TopeSimulacionBot`, en memoria por local y día argentino
  (`ZonaHoraria`), `app.bot.simulacion.max-por-dia` (`BOT_SIMULACION_MAX_POR_DIA`, default 50).
  Cuenta cada request ya validado (un 400 o un 402 no consumen); al superarlo,
  `LimiteSimulacionException` → **429** con mensaje claro. La respuesta suma `pruebasHoy` y
  `limiteDiario`. Front: aviso «Llegaste al límite diario de pruebas» en lugar de la caja.
  Como los otros rate limits, asume una instancia y se reinicia con el deploy.
- **Página del bot**: sin `BOT_WHATSAPP`, `/admin/bot` muestra solo el upsell (`PlanSinBot`, el
  mismo del simulador). GET/PUT de personalización siguen sin exigir plan.
- **Medios de pago**: el editor ya exigía al menos uno (`bot-form.ts`); sin cambios.
- **Migración `V19__inbox_estado_envio.sql`**: `inbox_mensajes.estado_envio` (ENVIADO | FALLIDO,
  los salientes viejos quedan ENVIADO), autor y dirección `SISTEMA` (avisos que ve el panel y
  no el cliente, no cambian el «último mensaje» ni los no leídos) e
  `inbox_conversaciones.ultimo_mensaje_cliente_en` (backfill desde los mensajes).
- **Envío con resultado**: `ChannelAdapter.send` devuelve `ResultadoEnvio` (los tres adapters;
  dry-run = ok; sin credenciales o error de Graph API = fallido, sin lanzar). El webhook y la
  respuesta a mano guardan el mensaje con su `estadoEnvio`; una respuesta a mano fallida no va
  a la memoria del bot. El panel la marca «No enviado».
- **Ventana de 24 h**: en WhatsApp, si el último mensaje del cliente tiene más de 24 h (o no
  hay), `POST /responder` → **409** sin enviar. Las conversaciones exponen
  `ultimoMensajeClienteEn` y `fueraDeVentana`; el front deshabilita la caja con un aviso.
- **`derivar_a_humano`** (solo WhatsApp y simulador: en comentarios no se ofrece), parámetro
  `motivo`. `DerivacionHumanoService` pasa la conversación a HUMANO **sin dueño** con un aviso
  de SISTEMA con el motivo (evento `MENSAJE_NUEVO`), le manda al cliente un aviso fijo («Te va a
  responder una persona del local…») que queda como mensaje del bot, y devuelve al modelo que
  no responda más. La respuesta final del modelo se descarta sola: el webhook vuelve a mirar
  el estado antes de enviar. Si ya estaba en HUMANO no reenvía el aviso. En simulación no toca
  nada y devuelve `simulada: true`. La regla de cuándo usarla está en `[REGLAS]` (fuera de
  comentarios; snapshots actualizados). Una HUMANO sin dueño se toma normalmente.
- **Devolución automática**: `DevolucionAutomaticaInbox` (`@Scheduled` cada minuto,
  `app.inbox.devolucion-automatica-minutos`, `INBOX_DEVOLUCION_AUTOMATICA_MINUTOS`, default
  120, 0 = apagado; apagado en tests). Actividad del local = la toma (`tomada_en`) o la última
  respuesta a mano; una derivada sin dueño cuenta desde la derivación. Devuelve con fila
  bloqueada y vuelve a chequear, deja el aviso «Volvió al bot por inactividad» y publica el
  evento.
- **Errores del bot**: `DestinatariosLocal.erroresBot` = ADMIN con email **y** email del local,
  sin repetir direcciones (si coinciden, sale uno con la clave del ADMIN).
- **Pendiente**: un envío fallido del bot todavía no publica `BotErrorEvent` (`ENVIO_META`,
  ADR-014 abierta 2); y si la conversación se deriva, el agente igual guarda en su memoria la
  respuesta final que se descartó (ADR-013 abierta 6).

**Pendientes cerrados después del merge (2 de diciembre).**
- *Envío rechazado por Meta*: cuando el bot arma una respuesta y Meta la rechaza, además de
  quedar FALLIDO en el inbox se publica `BotErrorEvent` con el tipo nuevo `ENVIO_META` y el
  local recibe el aviso por email (resuelve ADR-014, abierta 2).
- *Simulador*: `crear_pedido` simulado usa el precio de venta (promo vigente) y suma el envío
  en DELIVERY, igual que el pedido real. `modificar_pedido` simulado no suma envío (el real
  conserva el que ya se cobró).
- *Vaciar campos*: `PUT /api/admin/ingredientes/{id}` reemplaza `stockMinimo` (null = sin
  alerta). En el PUT parcial de productos, `quitarHorarioPromo: true` borra el horario de la
  promo (null sigue significando "no tocar"). La descripción de un extra ya se podía vaciar.

## ADR-016 — Instagram Direct y Messenger como canales de pedido

**Contexto.** El bot tomaba pedidos solo por WhatsApp. Instagram y Facebook existían únicamente
como comentarios públicos (`commentMode`: tools de solo lectura, invita a escribir por
WhatsApp). Muchos clientes de un local gastronómico escriben por mensaje directo de Instagram o
por Messenger, y ahí el bot no los atendía.

**Decisión.**
- **Canales nuevos** en `ChannelName`: `INSTAGRAM_DM` (slug `instagram`) y `MESSENGER` (slug
  `messenger`). El enum ahora sabe si un canal es **conversacional** (`esConversacional()`:
  WhatsApp, Instagram Direct, Messenger) o un comentario público, y su nombre visible. Todo lo
  que antes preguntaba `canal == WHATSAPP` (feature del plan, modo de tools, destinatario de la
  respuesta a mano, ventana de 24 h) ahora pregunta eso; los `switch` sobre el enum quedaron
  exhaustivos, sin `default`, para que un canal nuevo no compile hasta cubrirlo.
- **Adapters** (`MessengerAdapter`, `InstagramDmAdapter`, base común `MetaMessagingAdapter`):
  - Entrada: webhook con `object: "page"` / `object: "instagram"` y `entry[].messaging[]`.
    `sender.id` = PSID / IGSID, `message.mid` = id para el dedupe, `message.text`; los adjuntos
    de imagen viajan como URL del CDN de Meta y Gemini los describe como en WhatsApp (solo URLs
    `https` de dominios de Meta). Se ignoran ecos (`is_echo`), borrados, no soportados y
    eventos sin mensaje (leído, reacción, postback). Un mismo POST puede traer varios mensajes:
    `ChannelAdapter.parseAll` los devuelve todos.
  - Salida: `POST https://graph.facebook.com/{versión}/{page-id | me}/messages` con el **token
    de la página** del local, `recipient.id`, `messaging_type: RESPONSE` y `message.text`.
    Respeta dry-run, devuelve `ResultadoEnvio` y sin credenciales es fallido, igual que
    WhatsApp. Textos largos se parten (2000 caracteres en Messenger, 1000 en Instagram) en
    saltos de línea o espacios, sin cortar emojis.
  - Meta no manda el nombre del cliente en el webhook: el inbox muestra el PSID/IGSID y el
    pedido queda a nombre de "Cliente Instagram" / "Cliente Messenger" (consultar el perfil es
    trabajo futuro).
- **Webhook**: `/api/webhooks/meta/instagram/{telefonoLocal}` y
  `/api/webhooks/meta/messenger/{telefonoLocal}`, mismo controller y misma seguridad que
  WhatsApp (ADR-005): firma `X-Hub-Signature-256`, verificación GET con
  `META_WEBHOOK_VERIFY_TOKEN`, dedupe por `(canal, mid)`, plan, bot pausado, inbox, toma humana,
  buffer de mensajes y memoria de conversación. El bot usa las **tools completas** (crear,
  consultar, modificar y cancelar pedidos, reservar, `derivar_a_humano`, que avisa por el mismo
  canal). El cliente del pedido queda identificado por su PSID/IGSID en el campo teléfono (entra
  en `VARCHAR(20)` y no choca con teléfonos de WhatsApp).
- **Una Callback URL por objeto**: Meta permite una sola URL por objeto (`page`, `instagram`) y
  por app, así que mensajes privados y comentarios llegan a la misma. El controller decide el
  canal por la forma del payload (`messaging[]` = mensaje privado, `changes[]` = comentario):
  la URL de Messenger también atiende los comentarios de Facebook y la de Instagram los de
  Instagram. Las URLs viejas (`instagram-comment`, `facebook-comment`) siguen funcionando.
- **Plan**: los chats privados usan la misma feature **`BOT_WHATSAPP`**. A futuro conviene
  renombrarla (por ejemplo `BOT_CHAT`), pero eso toca el enum, la tabla de planes, el front y los
  tests de gating: no se renombra ahora.
- **Configuración** (migración **`V20__canales_instagram_messenger.sql`**): `ig_account_id` (ID
  de la cuenta profesional, no secreto) y los interruptores `instagram_dm_activo` y
  `messenger_activo`, **apagados por defecto**. El envío reutiliza `fb_page_id` y
  `fb_page_access_token` (V9), que ya existían para los comentarios de Facebook; el token sigue
  siendo de solo escritura (no sale en el GET, viaja `fbConfigurado`). Si el local cargó el ID de
  su página o de su cuenta de Instagram, el webhook descarta eventos de otra (`entry.id`
  distinto). La migración también amplía el `CHECK` de canal del inbox. En el panel, la sección
  "Canales: Instagram y Messenger" de Configuración tiene los campos, los interruptores, una
  ayuda breve y la Callback URL de cada canal.
- **Prompt**: el contexto dice "Estás charlando por Instagram / Messenger con un cliente"; con
  WhatsApp el texto no cambia (snapshots intactos).
- **Inbox**: badge y filtro por canal ("Instagram Direct", "Messenger"; los comentarios pasan a
  "Comentario de Instagram/Facebook"), la ventana de 24 h aplica también a los canales nuevos
  (ventana estándar de Meta) y la respuesta a mano sale por el adapter del canal.
- **Avisos por email**: el canal se nombra "Mensajes directos de Instagram" y "Messenger".

**Para usarlo en producción (fuera del código).**
- Cuenta de Instagram **profesional** (empresa o creador) **vinculada a la página** de Facebook
  del local.
- App de Meta con los productos Messenger e Instagram, y un token de la página con
  `pages_messaging`, `instagram_manage_messages` (más `pages_manage_metadata`,
  `pages_show_list` e `instagram_basic` para suscribir la página y leer la cuenta).
- **Revisión de la app (App Review)** de esos permisos y verificación del negocio para hablar
  con clientes que no son administradores ni testers de la app; mientras tanto solo funciona
  con roles de la app.
- En la app, suscribir el campo `messages` del objeto Page y del objeto Instagram, con la
  Callback URL de cada canal y el verify token; y suscribir la página a la app.
- Prender "Permitir acceso a los mensajes" en la configuración de Instagram de la cuenta.
- **Demo**: funciona en **dry-run** (`DRY_RUN_META_SEND=true`): el bot procesa el mensaje, crea
  el pedido y la respuesta sale por log, sin credenciales reales.

**Consecuencias.** Un local con una página y una cuenta de Instagram suma dos canales de pedido
sin código nuevo por local. Como el webhook enruta por teléfono en la URL, sigue haciendo falta
una app de Meta por local (o, a futuro, enrutar por `entry.id`). La ventana de 24 h aplica
también a Instagram y Messenger: fuera de ella no hay plantillas como en WhatsApp, solo
etiquetas de mensaje (`HUMAN_AGENT`, hasta 7 días) que requieren otro permiso y quedan fuera
de este alcance.

## ADR-017 — Platto multi-rubro: alcance para la entrega y estados editables

**Contexto.** Las pruebas en Chrome con locales de heladería, café, restaurante y pizzería y el
análisis de `docs/RUBROS-Y-ESTADOS.md` muestran que el modelo asume una hamburguesería: el bot
no ve los extras, no hay unidades de peso ni volumen, la hora programada se pierde, los estados
son fijos y el cliente no recibe avisos por el canal en el que pidió. El dueño cerró estas
decisiones el 2 de diciembre de 2026.

**Decisión.**
- **Antes de la entrega:** arreglos chicos (el bot ve los extras de cada producto, se guarda la
  hora programada, textos sin "hamburguesería", unidades g/kg/ml en ingredientes) **más estados
  editables v1**. Los grupos de modificadores (tamaños, sabores con máximo, mitad y mitad)
  quedan para después de la entrega.
- **Estados editables v1:** sobre **fases fijas del sistema** (Nuevo, En preparación, Listo,
  Despacho, Cerrado, Cancelado), el admin de cada local edita el **nombre visible, el color, el
  aviso al cliente y qué pasos opcionales se saltean**. `pedidos.estado` sigue siendo el enum
  actual: reportes (L8), stock (ADR-008) y la máquina de estados (ADR-007/015) no cambian. La
  plantilla "Clásico" reproduce el flujo actual. Crear estados y transiciones propias queda
  para v2.
- **Avisos al cliente:** cuando cambia el estado, el cliente recibe un mensaje por el canal en
  el que pidió (WhatsApp, Instagram o Messenger), **solo dentro de la ventana de 24 h**, con
  texto editable y on/off por estado. Reemplaza el webhook viejo a n8n. Las plantillas pagas de
  WhatsApp para avisar fuera de la ventana quedan para después.
- **Rubro = plantilla al dar de alta:** el superadmin elige el rubro al crear el local y eso
  precarga estados, preguntas del bot y textos. Todo es editable después; no hay código
  distinto por rubro.

**Pendientes de confirmar** (con la recomendación de `docs/RUBROS-Y-ESTADOS.md`, sección 8):
qué fases puede cancelar el bot (configurable, por defecto Nuevo y En preparación), retroceso de
un paso solo para gestión, y pedidos programados solo para el día (después hasta 7 días).

**Implementación — arreglos chicos** (2 de diciembre; los estados editables y los avisos por canal
van aparte):
- **El bot ve los extras (H1).** El menú del prompt lista debajo de cada producto sus extras
  activos (`[id=10] Cheddar extra +$900 | [id=11] Punto +$0 (obligatorio)`) y una indicación de
  usar esos ids en `extras_ids`; `consultar_disponibilidad` devuelve `extras` (id, nombre, precio,
  obligatorio) por producto. Son los mismos que valida `crear_pedido`.
- **`modificar_pedido` y los extras (H2).** La tool acepta `extras_ids` por ítem. Regla: si un
  ítem no trae la clave (`null`), conserva los extras del primer ítem anterior del mismo producto
  que todavía no se usó; `[]` los quita; ids nuevos reemplazan. De los conservados quedan solo
  los que siguen activos para el producto. Lo mismo vale para `PUT /api/bot/pedido/{id}`
  (`extrasIds` ya no tiene default `[]`).
- **Hora programada (H3).** `hora_pedido` (HH:mm, o con fecha) se resuelve a la próxima vez que
  el local está abierto a esa hora y se acepta solo si cae en la jornada de hoy (la abierta ahora
  o la que abre hoy), con 15' de tolerancia. Se guarda en `pedidos.hora_programada` (V22,
  nullable); `hora_pedido` sigue siendo el registro. Mañana o una hora que ya pasó → 400 con
  "solo se toman pedidos programados para hoy". El cupo por franja y la anticipación para
  cancelar miran la hora programada. El panel muestra "Para las 21:30" en el detalle, la
  tarjeta de cocina/mostrador y la comanda.
- **Horarios después de medianoche (H4).** Las reglas puras viven en `HorarioPedidos`: cierre
  anterior a la apertura = cruza medianoche (19:00–02:00 acepta 01:30); apertura = cierre es
  24 h. Lo usan la validación del pedido y los horarios sugeridos.
- **Unidades.** `UnidadMedida` suma `GRAMO`, `KILOGRAMO`, `MILILITRO` y `LITRO`. La columna es
  `VARCHAR(20)` sin CHECK, así que no hizo falta migración. Sin conversión entre unidades.
- **Receta inválida → 400.** Al crear un producto, una línea de receta sin ingrediente, con un
  ingrediente inexistente o de otro local, repetido o con cantidad ≤ 0 responde 400 (antes se
  descartaba en silencio). El PUT ya lo hacía.
- **Textos genéricos.** `GET /api/bot/productos-disponibles` reemplaza a
  `/hamburguesas-disponibles`, que queda como alias deprecado con las claves viejas y el header
  `Deprecation: true`; `MenuService.obtenerProductosConStock`; el análisis de imágenes y las
  descripciones de la API hablan de "local gastronómico"; el login dice "Del chat a la cocina".
  El seed de Dio Burger no cambia.
- **Observaciones del ítem** como nota neutral (ícono y recuadro, sin rojo) en el detalle del
  pedido, la tarjeta de cocina/mostrador y la comanda.

**Implementación — estados editables v1.**
- *Modelo* (migración **`V21__estados_editables_y_canal_del_pedido.sql`**): tabla `estados_local`
  (una fila por local y fase: `nombre` ≤ 30, `color` = token de una paleta cerrada de 10, `aviso_activo`,
  `aviso_texto` ≤ 300, `salteado`; unique `(local_id, fase)`, `CHECK` de fase y de que solo se
  salteen EN_PREPARACION, LISTO y EN_CAMINO), `locales.rubro` y `pedidos.canal` (WHATSAPP |
  INSTAGRAM_DM | MESSENGER; null = panel). Backfill: los locales existentes quedan con la plantilla
  **Clásico** y el canal de los pedidos viejos del bot sale de la conversación del inbox de ese
  cliente (si no hay, WhatsApp, que era el único canal de pedidos antes de ADR-016). Un local sin
  filas (los que crea el seed) se lee como Clásico. Se simplificó la propuesta de
  `docs/RUBROS-Y-ESTADOS.md` §5.5 a lo que pide v1: sin `flujos_estado`, `estado_local_id`,
  `transiciones_local` ni historial (quedan para v2).
- *Fases y transiciones*: `pedidos.estado` no cambia. `PedidoStateMachine.transiciones(salteados)`
  arma el flujo efectivo: saltear un paso quita las aristas que entran a él y las reemplaza por
  las que salían, con sus actores (`PENDIENTE → LISTO` la hace cocina; `EN_PREPARACION → EN_CAMINO
  / ENTREGADO`, mostrador, porque cocina nunca entrega); saltear el despacho solo quita las
  aristas hacia EN_CAMINO. Las aristas que **salen** de un paso salteado se conservan para que un
  pedido que ya estaba ahí no quede varado. No se puede saltear preparación y listo a la vez
  (400). Sin pasos salteados es exactamente la tabla de ADR-007/015. Reportes (L8), stock
  (ADR-008), `CocinaController` y el bot no cambian.
- *API* `/api/local/estados` (local por `TenantGuard`): `GET` para ADMIN, COCINA, MOSTRADOR y
  SUPERADMIN (fases con nombre, color, aviso, salteado, `salteable`, `avisable`, ayuda; transiciones
  efectivas con roles del panel y `soloDelivery`; paleta y variables); `PUT` (las fases a cambiar),
  `POST /plantilla` y `GET /catalogo` solo ADMIN/SUPERADMIN (COCINA/MOSTRADOR → 403). Validación
  → 400: color fuera de la paleta, paso no salteable, aviso en Nuevo o sin texto, variable que no
  sea `{nombre}`, `{numero}`, `{local}` o `{total}`. Al guardar se publica
  `/topic/pedidos/{tel}/estados` y los tableros abiertos recargan el flujo.
- *Avisos al cliente*: `PedidoService.cambiarEstado` publica `PedidoEstadoCambiadoEvent`;
  `AvisoEstadoListener` (después del commit, en el pool `metaTaskExecutor`) llama a
  `AvisoClienteService`: solo pedidos con canal conversacional y aviso prendido en esa fase (el de
  LISTO solo para retiro, como el webhook viejo); dentro de la ventana de 24 h sale por el adapter
  del canal (respeta dry-run) y queda en el inbox como mensaje del bot ENVIADO o FALLIDO; fuera de
  la ventana no se envía y queda un aviso de SISTEMA. Los datos se leen en una transacción corta y
  el envío a Meta queda fuera; nada de esto deshace el cambio de estado. Si Instagram/Messenger no
  dieron el nombre del cliente ("Cliente Instagram"), `{nombre}` queda vacío y se acomodan los
  signos. Las cancelaciones que hace el bot no avisan (la conversación ya lo dice). El bot guarda
  el canal al crear el pedido (`crearPedido(..., canal)`). **Se borró `WebhookNotificacionService`**
  (webhook a n8n de listo/en camino): la columna `url_webhook_notificaciones` queda sin uso y el
  campo salió de Configuración.
- *Rubro*: `POST /api/superadmin/locales` acepta `rubro` (hamburguesería, pizzería, heladería,
  café, restaurante, rotisería, cervecería/bar, panadería/pastelería, otro). Precarga la plantilla
  de estados del rubro (`PlantillaEstados`, sección 5.6: por ejemplo Heladería "Armando tu pote",
  Café sin despacho, Rotisería sin preparación) y, si el bot no tenía saludo, el saludo sugerido.
  Editar el rubro después es solo informativo; el admin puede aplicar cualquier plantilla.
- *Front*: los botones salen de las transiciones del backend (`lib/pedidos/flujo.ts`,
  `useFlujoEstados`; mientras carga o si falla, Clásico), así que `reglas.ts` y `transiciones.ts`
  dejan de copiar la tabla (resuelve H6). Columnas de cocina y mostrador, badges, tabla de pedidos,
  detalle (recorrido sin pasos salteados), dashboard y comanda usan nombres y colores del local; el
  color vive solo en un punto decorativo y el texto queda en `foreground` (AA). Si la fase no se
  renombró, se mantienen los títulos y botones de siempre. El origen del pedido muestra el canal
  real ("Por Instagram"). Editor nuevo en `/admin/estados` (nombre, color, aviso, saltear, plantilla
  con confirmación, vista previa del tablero y del mensaje) y selector de rubro en el alta de local.
- *Pendientes*: `consultar_estado_pedido` del bot sigue devolviendo la fase técnica (no se tocaron
  las tools en este cambio); avisos fuera de la ventana con plantillas pagas de WhatsApp; los
  pendientes de este ADR (cancelación del bot configurable, retroceso de un paso).

## ADR-018 — Productos sin categoría en el menú del bot y el menú público

**Contexto.** La categoría de un producto es opcional (el panel y la API permiten crearlo sin
ella). `CatalogoService.obtenerCatalogoCompleto`, que arma el menú del prompt del bot y el de
`GET /api/menu/{tel}`, solo recorría las categorías activas, así que un producto sin categoría no
aparecía nunca. En los tres locales del seed ningún producto tiene categoría: el menú salía
vacío y el bot no tenía nada para ofrecer (encontrado en las pruebas en Chrome del 2 de
diciembre, ver `docs/PRUEBAS-LOCALES.md`, H-A1).

**Decisión.** Los productos disponibles (no agotados) sin categoría se listan al final del menú
en un grupo **"Otros"** (`CATEGORIA_SIN_ASIGNAR`), ordenados por nombre, con `id` nulo. Si no hay
ninguno, el grupo no aparece. Los productos de una categoría **desactivada** siguen ocultos: eso
es una decisión del local, no un descuido.

**Alternativa descartada.** Hacer obligatoria la categoría: obliga a migrar datos y a cambiar el
alta en el panel y por API, y un local chico (un café con cinco productos) no la necesita.

## ADR-019 — Salón: mesas, comandas y rol mozo

**Contexto.** Platto solo tomaba pedidos para delivery o para retirar. Un restaurante o un café
con mesas no podía cargar lo que se consume en el salón: `Mesa` existía solo para las reservas,
no había rol de mozo y el pedido no sabía de qué mesa era.

**Decisión.**
- **Comandas como pedidos.** Cada vez que el mozo manda ítems a cocina se crea un `Pedido` nuevo
  de modalidad **`SALON`** atado a la mesa (`pedidos.mesa_id`): una *comanda*. La **cuenta** de
  la mesa es la suma de sus comandas abiertas: las de esa mesa con `cuenta_cerrada_en` en null y
  que no están canceladas. Una comanda ya entregada sigue en la cuenta hasta que se cobra.
- **Sesión en la mesa.** `mesas` suma `abierta_en`, `comensales`, `cuenta_pedida_en` y `mozo`
  (username del que la abrió). Todo en null = **LIBRE**; con `cuenta_pedida_en` =
  **CUENTA_PEDIDA**; si no, **OCUPADA**. No hay tabla de sesiones: el historial son los pedidos.
- **`SALON`** sigue el flujo de RETIRAR (sin EN_CAMINO), no paga envío, no tiene hora programada
  ni cupo por franja, y solo se crea desde una mesa: `PedidoService.crearPedido(..., mesa)`
  rechaza un `SALON` sin mesa, así que ni el bot ni el alta manual lo pueden generar. El menú
  público sigue ofreciendo solo DELIVERY/RETIRAR. Stock, promos y extras son los de cualquier
  pedido. Cliente: el anónimo del mostrador (`mostrador`). Origen `LOCAL`, sin canal, así que
  nunca se le manda un aviso al cliente. Medio de pago `EFECTIVO` provisorio hasta el cobro.
- **Rol `ROLE_MOZO`.** Entra a `/api/salon/**` (junto con ADMIN y SUPERADMIN), al menú público
  y a `/api/local/mi-local`. No entra a `/api/admin/**` ni a `/api/cocina/**`. En la máquina de
  estados existe como actor `MOZO` pero no figura en ninguna transición.
- **API `/api/salon`** (`SalonController` + `SalonService`, local por `TenantGuard`, mesa de otro
  local → 404, estado de mesa que no admite la operación → 409 `MesaOcupadaException`):
  `GET /mesas`, `GET /mesas/{id}`, `POST /mesas/{id}/comandas` (abre la mesa si está libre),
  `POST /mesas/{id}/comandas/{pedidoId}/entregar` (LISTO → ENTREGADO), `POST .../pedir-cuenta`,
  `POST .../cobrar` y `POST .../mover`. Las escrituras toman un lock sobre la mesa.
- **Cobrar** marca cada comanda abierta como `PAGADO` con el medio de pago real, le pone
  `cuenta_cerrada_en`, la pasa a ENTREGADO y libera la mesa. La propina va en `pedidos.propina`
  de la comanda más reciente y no se suma al total. Cerrar la cuenta termina la comanda esté en
  el estado que esté, por eso ese paso (y el "entregar" del mozo) no pasa por
  `PedidoStateMachine`: lo hace `PedidoService.entregarComandaDeSalon`, que sí dispara el
  WebSocket de los tableros y `PedidoEstadoCambiadoEvent`.
- **Tiempo real.** Topic nuevo `/topic/pedidos/{telefonoLocal}/salon` con `{"mesaId": n}`
  después de cada operación del salón y cuando una comanda cambia de estado (el mozo ve "lista").
- **Tableros.** El pedido expone `mesaNumero` (JSON de la entidad, `PedidoResponseDTO` y ticket).
- **Cuidados.** Una mesa con la cuenta abierta no se puede borrar ni deshabilitar (409); una
  mesa con comandas en el historial tampoco se borra (se deshabilita). Si se cancela la última
  comanda abierta de una mesa, la mesa se libera sola.
- Migración `V23__salon_mesas_y_mozo.sql`. `pedidos.modalidad` y `usuarios.rol` son `VARCHAR`
  sin CHECK, así que los valores nuevos no necesitan cambios de esquema.

**Por qué comandas como pedidos.** A cocina tiene que viajar solo lo nuevo, no la cuenta entera.
Con un pedido por envío, los tableros de cocina y mostrador, el descuento de stock, los eventos
de WebSocket, la máquina de estados y los reportes siguen funcionando sin tocarlos. La
alternativa (un pedido por mesa al que se le agregan ítems) obligaba a llevar un estado por ítem
y a rehacer los tableros.

**Queda para después.** Dividir la cuenta (por comensal o por ítem) y pagar con más de un medio;
unir mesas; tiempos o pasos (entrada, principal, postre) y "marchar" un plato; ingreso rápido del
mozo con PIN; modo sin conexión; cancelar o corregir una comanda desde la pantalla del mozo (hoy
la cancela ADMIN desde el tablero); propina en los reportes; gating por plan del salón.

## ADR-020 — Medición del uso del canal por local

**Contexto.** Platto se va a cobrar por el uso del canal de chat (el bot en WhatsApp, Instagram y
Messenger): las conversaciones y los pedidos que toma. La gestión (panel, cocina, salón) es
"gratis". Antes de poner precios hace falta medir, por local y por mes, cuánto se usa.

**Decisión.**
- **Qué se mide** (`UsoService`, paquete `uso`), por local y mes calendario en hora argentina
  (las horas ya se guardan así, `ZonaHoraria`; el mes M va de M-01 00:00 a M+1-01 00:00 excluido):
  - **Conversaciones**, en total, por canal y por día (definición abajo).
  - **Mensajes**: de clientes (`inbox_mensajes.autor = CLIENTE`), del bot y de personas desde el
    inbox (sin los `FALLIDO`: Meta no los entregó).
  - **Pedidos**: del bot (`origen_pedido = BOT`), cargados a mano en panel o mostrador (`LOCAL`
    que no es `SALON`) y comandas del salón (`SALON`). La cantidad excluye los cancelados; el
    monto usa la regla de ingreso de reportes (sin PENDIENTE ni CANCELADO). Con eso, el % de
    pedidos que entraron por el bot.
  - **Reservas del bot**: por el requestId que arma la tool (`…:crear-reserva`), contadas por la
    fecha de la reserva (la tabla no guarda cuándo se creó) y sin las canceladas. Las que entraban
    por la API vieja de n8n no se distinguen.
  - **Derivaciones** (avisos de sistema "El bot derivó la conversación…") y **conversaciones
    atendidas a mano** (con al menos una respuesta `HUMANO` en el mes). Tomar una conversación no
    deja registro propio, así que no se cuenta aparte.
- **Conversación = ventana de 24 h en la que el cliente escribió.** La abre el primer mensaje del
  cliente en esa conversación del inbox (local + canal + cliente); lo que mande en las 24 h
  siguientes es la misma; el primer mensaje a partir de las 24 h abre otra. Cuenta en el mes y el
  día en que se abrió. Para saber si una ventana venía del mes anterior se mira 31 días hacia
  atrás. Incluye los comentarios de Instagram/Facebook (también los atiende el bot), separados por
  canal.
- **Por qué esa definición.** Es como Meta cuenta las ventanas de servicio, así que el número se
  puede poner al lado de la factura de Meta y es la unidad natural para cobrar. Contar mensajes
  castiga a quien escribe en varios mensajes cortos; contar clientes únicos no refleja a quien
  vuelve a pedir en el mes.
- **Sin tablas nuevas.** Todo sale de `inbox_mensajes`, `inbox_conversaciones`, `pedidos` y
  `reservas` con consultas agregadas. `V24__uso_por_local.sql` solo agrega índices (mensajes del
  cliente por conversación, mensajes por fecha y pedidos por local y fecha).
- **API.** `GET /api/local/uso?mes=YYYY-MM` (ADMIN de su local; SUPERADMIN con `telefonoLocal`,
  `TenantGuard`): totales del mes, del mes anterior, desglose por canal y serie diaria.
  `GET /api/superadmin/uso?mes=YYYY-MM`: una fila por local, de más a menos conversaciones. Sin
  `mes`, el actual; mal formado → 400. No exige `BOT_WHATSAPP`: un local que bajó de plan puede
  ver lo que usó. En el panel, "Uso del canal" es un subtab de Negocio (con `BOT_WHATSAPP`) y el
  superadmin tiene "Uso por local".

**Qué NO se hace todavía.** Precios por conversación o por pedido, límites o cupos por plan,
avisos de consumo, facturas o cobro. Tampoco se mide el consumo de tokens de OpenAI: el cliente no
expone el `usage` de la respuesta y agregarlo toca el contrato de `ChatCompletionResult` que usan
el agente y sus tests; queda para cuando se defina el precio.

## ADR-022 — Caja: apertura, movimientos y cierre con arqueo

**Contexto.** El local cobra durante el turno por distintos medios (efectivo, transferencia,
tarjetas, QR), pero no tenía cómo abrir la caja con un monto inicial, anotar el efectivo que
entra o sale a mano ni contar al final y ver si falta o sobra plata. Los sistemas de
restaurante conocidos (Fudo y similares) lo tienen.

**Decisión.**
- **Tabla `cajas`** (un turno de caja): local, `abierta_en`, `abierta_por` (username),
  `monto_inicial`, y al cerrar `cerrada_en`, `cerrada_por`, `efectivo_contado`, `diferencia` y
  `observaciones`. **Como mucho una abierta por local**: índice único parcial
  `(local_id) WHERE cerrada_en IS NULL`. Abrir con otra abierta → 409 (si dos aperturas
  compiten, salta el índice y también es 409).
- **Tabla `caja_movimientos`**: caja, tipo `INGRESO | EGRESO`, `monto` (> 0), `concepto`,
  `creado_en`, `creado_por`. Solo para efectivo cargado a mano: cambio, pago a proveedor,
  retiro. Las ventas no son movimientos.
- **Las ventas se calculan, no se copian.** El resumen sale de los pedidos del local en la
  ventana del turno (`abierta_en` → `cerrada_en`, o ahora si sigue abierta), agrupados por
  `medioPago`. Cuenta un pedido si **no está CANCELADO**, **su pago no está RECHAZADO** y su
  momento de pago cae en la ventana:
  - `SALON`: `cuenta_cerrada_en` (cuando se cobró la mesa). Una comanda con la cuenta abierta
    no cuenta todavía, aunque se haya pedido antes de abrir la caja.
  - `DELIVERY` y `RETIRAR`: `hora_pedido`. El pedido no guarda cuándo se entregó ni cuándo se
    pagó (el `estado_pago` solo lo marca el salón), así que la venta se toma en el momento en
    que se registra. Un pedido que se cancela después deja de contar mientras la caja siga
    abierta.
  - Las propinas (`pedidos.propina`) se muestran aparte y no suman al total ni al esperado (en
    general se las lleva el mozo).
- **Cuentas.** `efectivoEsperado = montoInicial + ventas en EFECTIVO + ingresos − egresos`.
  `diferencia = efectivoContado − efectivoEsperado` (negativa = faltante, positiva = sobrante).
- **Cierre congelado.** Al cerrar se guardan en la fila `total_ventas`, `propinas`, `ingresos`,
  `egresos`, `efectivo_esperado`, `pedidos` y `ventas_por_medio` (JSON). Una caja cerrada se
  lee de ahí: cancelar o editar un pedido después no cambia un turno ya cerrado.
- **API `/api/caja`** (`CajaController` + `CajaService`, local por `TenantGuard`, caja de otro
  local → 404, estado que no admite la operación → 409 `CajaEstadoInvalidoException`):
  `GET /actual` (200 con el resumen en vivo, o 204), `POST /abrir` `{montoInicial}` (201),
  `POST /movimientos` `{tipo, monto, concepto}` (201, devuelve la caja), `POST /cerrar`
  `{efectivoContado, observaciones?}` (200 con el resumen final), `GET /historial?desde&hasta`
  (cerradas por fecha de apertura, la más nueva primero; sin fechas, los últimos 30 días) y
  `GET /{id}` (detalle con movimientos). Resumen: `ventasPorMedio [{medioPago, cantidad, total}]`
  (siempre los cinco medios), `totalVentas`, `propinas`, `ingresos`, `egresos`,
  `efectivoEsperado`, `pedidos`, `abierta` y los campos de la caja. Montos `BigDecimal` con dos
  decimales.
- **Roles.** ADMIN y MOSTRADOR del local operan la caja; SUPERADMIN con `telefonoLocal`. El
  historial y el detalle por id son solo de ADMIN y SUPERADMIN. COCINA y MOZO no entran.
- **Front.** `/admin/caja` (subtab "Caja" en Negocio) con pestañas Turno actual / Historial, y un
  botón "Caja" en la barra del mostrador que abre el mismo componente en una hoja, sin
  historial. Los montos aceptan "1.500,50".
- Migración `V26__caja.sql`.

**Por qué calcular y no copiar.** Copiar cada venta a la caja obligaba a engancharse en todos
los lugares donde un pedido se crea, se cobra o se cancela (bot, mostrador, salón, Mercado
Pago) y a mantener las dos cosas sincronizadas. Calculando sobre los pedidos, la caja no toca
ese código y coincide con lo que muestran los tableros; congelar al cierre da la estabilidad
que necesita un arqueo ya hecho.

**Queda para después.** Varias cajas por local (barra, salón, mostrador); caja por mozo o por
usuario; cobro con más de un medio de pago; facturación fiscal; exportar reportes X/Z; guardar
en el pedido cuándo se pagó o entregó para no depender de `hora_pedido`; reabrir o corregir un
cierre.

## ADR-021 — Cobro con Mercado Pago dentro del chat

**Contexto.** El bot toma pedidos por WhatsApp, Instagram y Messenger, pero el cobro quedaba
afuera: "transferencia" o "pagás al retirar". Para que el cliente pague en el momento hace falta
un link de pago, y que el pedido figure como pagado sin que nadie lo marque a mano.

**Decisión.**
- **Un link de Checkout Pro por pedido, con las credenciales del local.** Cada local pega su
  *access token* de producción (Mercado Pago › Tus integraciones › Credenciales de producción)
  en Configuración › Mercado Pago, y opcionalmente la *clave secreta* de webhooks. La plata va
  directo a la cuenta de Mercado Pago del restaurante: Platto nunca la recibe ni la retiene.
- **Guardado como las credenciales de Meta.** Tabla `mercado_pago_cuentas` (una por local):
  token y secreto en la base, nunca en la API. `GET /api/local/mercado-pago` devuelve
  `conectado`, `activo`, `tokenUltimos4` y `webhookSecretConfigurado`; `PUT` recibe
  `accessToken`, `webhookSecret` y `activo` (vacío = no cambiar; la primera vez el token es
  obligatorio); `DELETE` desconecta. Solo ADMIN y SUPERADMIN.
- **Medio `MERCADO_PAGO`.** Valor nuevo de `MedioPago` (`pedidos.medio_pago` es `VARCHAR(20)` sin
  CHECK). No forma parte de "todos los medios" de la personalización: el bot lo ofrece solo si
  el local tiene la cuenta conectada y activa (`MercadoPagoService.conMediosDelLocal`, aplicado
  en `AgentEngineService` antes de armar el prompt y las tools). El alta manual del panel no lo
  ofrece.
- **Un único ítem por el total.** La preferencia lleva un ítem "Pedido #N — Local" por
  `pedido.total`, no uno por línea: el total ya incluye extras, promos y envío, y así lo que
  cobra Mercado Pago es exactamente lo que dice el pedido (y el control de monto del webhook es
  una comparación directa). El detalle del pedido lo tiene el cliente en el chat.
- **Referencia imposible de adivinar.** `external_reference` = `platto-` + 32 hex aleatorios,
  guardada en `pedidos.mp_referencia` (única). El pedido guarda también `mp_preference_id`,
  `link_pago` (el `init_point`; con credenciales `TEST-` el `sandbox_init_point`),
  `mp_payment_id` y `pagado_en`. `notification_url` =
  `${app.public-base-url}/api/webhooks/mercadopago/{telefonoLocal}`.
- **En el chat.** `crear_pedido` con `MERCADO_PAGO` crea el pedido y después el link; el
  resultado trae `linkPago` y una `instruccion` para mandarlo tal cual. Si el link falla, el
  pedido ya quedó creado: el resultado trae `linkPagoError` y la instrucción de avisar y ofrecer
  otro medio. `consultar_estado_pedido` suma `medioPago`, `estadoPago` y, si sigue pendiente, el
  `linkPago` ("¿ya pagué?"). En el simulador el link es de prueba y no se llama a la API.
- **Webhook `POST /api/webhooks/mercadopago/{telefonoLocal}`** (público, solo POST). Acepta el
  formato de Webhooks (`?data.id=…&type=payment`) y el de IPN (`?topic=payment&id=…`); otros
  tópicos → 200 sin hacer nada. Si el local cargó la clave secreta se exige `x-signature`
  (`ts=…,v1=…`, HMAC-SHA256 en hex del manifest `id:{data.id};request-id:{x-request-id};ts:{ts};`,
  con el id en minúsculas y omitiendo lo que falte); firma mala → 401. Local sin cuenta → 200.
  Lo demás se procesa en segundo plano y se responde 200 enseguida.
- **No se confía en el cuerpo.** El pago se consulta con `GET /v1/payments/{id}` y el token del
  local. Solo si `status = approved`, la referencia es de un pedido de ESE local y el monto (en
  ARS) es igual al total, se marca `PAGADO` con un `UPDATE … WHERE estado_pago <> 'PAGADO'`: una
  notificación repetida o simultánea no hace nada. Monto distinto → se loguea y se ignora.
- **Después del pago.** Se emite el pedido por `/topic/pedidos/{tel}/actualizaciones` (los
  tableros se refrescan) y se le escribe al cliente por su canal "¡Recibimos tu pago…!" por el
  mismo camino que los avisos de estado: ventana de 24 h, adapter del canal (respeta
  `DRY_RUN_META_SEND`) e inbox.
- **Panel.** Las tarjetas del mostrador y el detalle del pedido muestran "Mercado Pago ·
  Pagado / Pendiente"; el detalle tiene "Copiar link de pago" mientras está pendiente.
- **Configuración.** `app.mercadopago.api-base` (`MERCADOPAGO_API_BASE`, para apuntar a un stub)
  y `app.public-base-url` (`APP_PUBLIC_BASE_URL`, URL pública del backend). Sin esta última los
  links se crean igual, pero el pago no se marca solo. Migración `V25__mercado_pago.sql`.

**Por qué token pegado y no OAuth.** Es lo más simple que funciona para la entrega: el local
copia un dato de su panel de Mercado Pago. OAuth (conectar con un botón) exige registrar a Platto
como aplicación con un *redirect* público y renovar tokens.

**Queda para después.** Conectar con OAuth en vez de pegar el token; cifrar los secretos en la
base (vale también para Meta); devoluciones y contracargos desde el panel; QR de Mercado Pago en
el salón; comisión de Platto o split de pagos (modelo marketplace); vencimiento del link y
reintento automático si el link falla; marcar `RECHAZADO` cuando el pago se rechaza; elegir
Mercado Pago en el alta manual del panel.

## ADR-024 — Mapa del salón y modo sin conexión del mozo

**Contexto.** El mozo veía las mesas en una grilla ordenada por número y todo necesitaba conexión
en vivo. En un salón real las mesas se reconocen por dónde están, no por el número, y el Wi-Fi
del fondo o de la vereda se corta: una comanda que el mozo tipeó no se puede perder.

**Decisión — mapa.**
- `mesas` suma `pos_x`, `pos_y` (celda en una grilla lógica de 24 columnas x 16 filas; las dos en
  null = "sin ubicar"), `forma` (`CUADRADA`, `REDONDA`, `RECTANGULAR`; default CUADRADA) y
  `sector` (texto libre de hasta 40, null = sin sector). Migración `V28__mesas_posicion.sql`, con
  CHECK de límites y de forma, y `UNIQUE (local_id, pos_x, pos_y)` DEFERRABLE (los null no chocan
  y un intercambio de dos mesas en el mismo guardado no falla fila por fila).
- `GET /api/salon/mesas`, el detalle de la mesa y `GET /api/admin/mesas` devuelven `posX`, `posY`,
  `forma` y `sector`. Solo los escribe `PUT /api/admin/mesas/mapa` con
  `[{id, posX, posY, forma, sector}]` (`MapaSalonService`): valida todo antes de tocar nada; mesa
  de otro local → 404; repetida, fuera de la grilla, posición a medias, forma inválida o dos mesas
  en la misma celda (contando las que no vinieron en la lista) → 400. En el resto del JSON de
  `/api/admin/mesas` son de solo lectura: editar una mesa no le borra el lugar.
- Admin: pestañas "Lista" | "Mapa" en `/admin/mesas`. Se elige una mesa (clic, toque o Tab +
  Enter) y se toca una celda, o se mueve con las flechas (si la celda está ocupada, las dos
  cambian de lugar); Suprimir la manda a la bandeja "Sin ubicar". Un panel cambia forma y sector.
  Cada movimiento se anuncia por `aria-live`. "Guardar mapa" manda todas las mesas en un pedido.
  En el celular el lienzo scrollea adentro de su caja.
- Mozo: botón "Lista | Mapa" (recordado en el celular) si al menos una mesa está ubicada. El mapa
  dibuja solo el rectángulo que ocupan las mesas, con la misma tarjeta (texto, colores, links y
  nombre accesible) que la lista; la celda se ajusta al ancho entre 72 y 120 px (blanco táctil de
  44 px o más) y si no entra, scrollea el mapa y no la página. Con más de un sector hay filtro.

**Por qué una grilla lógica y sin librería de arrastrar.** Una grilla de celdas enteras se valida
fácil en el servidor (límites y choques son comparaciones de enteros), se escala a cualquier
pantalla y no depende de píxeles. Arrastrar y soltar anda mal con el dedo en una pantalla que
también scrollea, no sirve con teclado ni con lector de pantalla y suma una dependencia; "elegir y
tocar dónde va" funciona igual con mouse, dedo y teclado.

**Decisión — sin conexión (solo la pantalla del mozo).**
- **Caché de lectura.** Después de cada carga buena se guardan las mesas y el menú en
  localStorage, por local y con la hora (tope de tamaño; todo en try/catch). Si una carga falla
  por la red (error de axios sin respuesta, o el navegador avisa `offline`) se muestra lo guardado
  con el aviso "Sin conexión · datos de las HH:MM" y se reintenta cada 8 s y al volver `online`.
  Un 4xx/5xx no es "sin conexión": se muestra como error.
- **Cola de comandas.** Si el `POST /comandas` falla por la red, la comanda queda en una cola en
  localStorage con un id generado en el celular, se ve en la mesa como "Comanda sin enviar"
  (borde punteado) y en la cabecera "N comandas sin enviar". Una mesa libre se puede abrir así
  (la comanda lleva `comensales`; la mesa se ve "Ocupada · sin enviar"). Al volver la red salen
  solas, de a una y en orden; también se pueden reintentar o descartar (con confirmación). Si el
  servidor la rechaza (sin stock, mesa deshabilitada) queda en la cola marcada con el motivo:
  nunca se borra sola.
- **Idempotencia.** El front manda siempre `requestId` en `POST /api/salon/mesas/{id}/comandas`.
  `SalonService` lo usa como `requestId` del pedido (`salon-{localId}-{requestId}`, el mismo
  mecanismo de `PedidoService.crearPedido`) y, con el lock de la mesa tomado, si ya existe no crea
  nada y devuelve la mesa. Un reintento después de perder la respuesta no duplica la comanda.
  Sin `requestId` funciona como antes.
- **No se encola** lo que mueve plata o estado de la cuenta: pedir la cuenta, cobrar, mover y
  entregar necesitan conexión (el aviso lo dice).
- Sin service worker ni dependencias nuevas: la app tiene que haberse abierto con conexión al
  menos una vez y la pestaña tiene que seguir cargada (o el navegador tenerla en caché). La
  pantalla del mozo ya no bloquea hasta cargar `mi-local`, para poder arrancar sin red.

**Queda para después.** App instalable (PWA con service worker y el shell offline); cobros en la
cola; conflictos cuando dos mozos tocan la misma mesa sin conexión (hoy gana el orden de llegada
y un rechazo queda a la vista); la cola es por celular y por navegador, no se sincroniza entre
dispositivos; mesas que ocupen más de una celda.

## ADR-023 — Salón v2: PIN del mozo, cuenta dividida, unir mesas, propinas y anular comandas

**Contexto.** El salón (ADR-019) funcionaba, pero en un servicio real faltaban cosas: el celular o
la tablet del local lo comparten varios mozos y escribir usuario y contraseña cada vez es lento;
las mesas piden pagar en partes; se juntan mesas; el dueño quiere ver las propinas; y una comanda
mandada por error solo la podía cancelar el admin desde el tablero.

**Decisión.**
- **Ingreso con PIN.** `usuarios.pin_hash` (BCrypt, nullable). El admin lo define o lo quita en
  Salón → Personal (`GET /api/admin/personal`, `PUT /api/admin/personal/{id}/pin {pin}`,
  `DELETE /api/admin/personal/{id}/pin`). De 4 a 6 números, único dentro del local (409 si otra
  persona ya lo usa). Solo **MOZO y MOSTRADOR** pueden tener PIN: cocina no lo necesita y un
  admin con PIN abriría el panel completo con 4 números.
- **`POST /api/auth/pin {telefonoLocal, pin}`** devuelve el mismo JWT que el login normal (más
  `nombreLocal`). Cualquier falla (local que no existe, PIN de nadie, rol sin PIN) responde
  igual: 401 "PIN incorrecto". Nunca dice si un PIN existe.
- **Límite de intentos por origen (revisado el 2026-12-03).** La primera versión contaba por
  local: 5 fallos bloqueaban el PIN de todo el local, así que alguien de afuera podía dejar a
  los mozos sin entrada. Ahora:
  - Cada login correcto (`/api/auth/login` y `/api/auth/pin`) devuelve `dispositivo`: un token
    `id.firma` (HMAC-SHA256 de `telefonoLocal|id` con una clave derivada del secreto JWT). No da
    acceso a nada y no se guarda en la base: solo identifica de dónde viene un intento. El
    front lo guarda con el local vinculado y lo manda en `POST /api/auth/pin`.
  - **Por origen y local:** el origen es el dispositivo si el token vale para ese local; si no,
    la IP. 5 fallos en 10 minutos bloquean solo ese origen por 10 minutos (429 con
    `Retry-After`). Un ingreso correcto limpia sus fallos.
  - **Freno global por local, en dos carriles:** sin vincular (por IP), 10 fallos en 10 minutos
    frenan ese carril 1 minuto y la espera se duplica hasta 60; dispositivos vinculados, 30
    fallos y espera de 30 segundos que se duplica hasta 5 minutos. La espera vuelve a la
    inicial tras 60 minutos sin frenos. Un atacante sin token nunca toca el carril vinculado.
  - Riesgos aceptados: un equipo vinculado antes del cambio se cuenta por IP hasta su próximo
    ingreso correcto; fuerza bruta lenta y repartida (unos 240 intentos por día y por local)
    solo se ve en los logs; el estado sigue en memoria (una sola instancia). Números
    configurables con `app.security.pin.*`.
- **Dispositivo vinculado.** El front guarda `telefonoLocal` y el nombre del local en
  localStorage en cada login de alguien del local. `/login/pin` es pública y usa ese local; sin
  vínculo manda al login normal. El teclado se manda solo al llegar a 6 números; con 4 o 5 se
  confirma con "Entrar" (el dispositivo no sabe de qué largo es cada PIN). En la pantalla del
  mozo, "Cambiar de mozo" cierra la sesión y vuelve al teclado.
- **Cuenta dividida por monto.** `cobrar` acepta `{pagos: [{medioPago, monto}], propina?}` (hasta
  20 partes, montos mayores a cero con hasta 2 decimales) además del `{medioPago, propina?}` de
  siempre. La suma tiene que dar exacto el total de la cuenta (sin propina): si no, 400 con lo
  que falta o sobra. Cada parte queda en la tabla nueva `pagos_mesa` (local, cuenta, mesa,
  cierre, medio, monto, propina, total, mozo, quién cobró). Las comandas guardan el medio del
  pago más grande, así los reportes por medio de pago siguen andando sin cambios. La propina va
  en la fila del pago más grande y, como antes, en la comanda más reciente. La respuesta
  (`Cobro`) suma `pagos`. El cobro simple también escribe su fila, así `pagos_mesa` tiene todas
  las cuentas; la migración copia las cuentas ya cerradas (sin mozo, que antes no quedaba).
- **Por qué por monto y no por ítem.** Es lo que se hace en la mesa ("pagamos en 3", "yo pongo
  20.000 con tarjeta y el resto en efectivo") y no obliga a llevar un estado de pago por ítem ni
  a partir ítems compartidos. El diálogo ofrece partes iguales (2 a 10, en pesos enteros, la
  última absorbe el redondeo) o montos distintos, muestra en vivo lo que falta o sobra y no deja
  confirmar hasta que cierre.
- **Unir mesas.** `POST /api/salon/mesas/{mesaId}/unir {origenMesaId}`: las dos abiertas (409 si
  no), de otro local 404. Las comandas de la origen pasan a la destino, se suman los comensales,
  la destino conserva su hora de apertura, la origen queda libre y se limpia la cuenta pedida.
  Lock sobre las dos mesas en orden de id. En el front, "Cambiar de mesa" pasa a "Cambiar o unir
  mesa", con la confirmación del total que queda.
- **Propinas en reportes.** `GET /api/reportes/propinas?desde&hasta` con el mismo plan que los
  demás reportes (`REPORTES_AVANZADOS`, si no 402), para ADMIN: total, mesas cobradas, mesas con
  propina, % promedio (solo de las mesas que dejaron propina) y el detalle por mozo. Sale de
  `pagos_mesa`; el mozo es el que abrió la mesa.
- **Anular una comanda.** `POST /api/salon/mesas/{mesaId}/comandas/{pedidoId}/cancelar`, solo
  mientras la cocina no la empezó (PENDIENTE; CONFIRMADO de datos viejos); si no, 409. Devuelve
  el stock, la pasa a CANCELADO y, si era la única, libera la mesa. Va por
  `PedidoService.cancelarComandaDeSalon` (WebSocket y eventos como cualquier cambio de estado),
  sin tocar `PedidoStateMachine`.
- Migración `V27__mozo_pin_y_cuentas.sql`.

**Queda para después.** Dividir por ítem o por comensal; tiempos o pasos (entrada, principal,
postre); caja por mozo y propinas repartidas entre el equipo; largo de PIN fijo por local (para
mandar solo con 4); bloqueo de PIN compartido entre instancias (hoy en memoria); que el mozo de
la propina sea el que cobró y no el que abrió la mesa; deshacer una unión de mesas.

---

## ADR-025 — Ajustes tras probar el bot con el modelo real y los E2E con backend (2026-12-03)

- **Espera del bot.** El buffer de mensajes pasa de una ventana fija de 12 s a una ventana que se
  reinicia con cada mensaje (`app.bot.buffer.espera-ms`, 2000) con tope desde el primer mensaje
  (`app.bot.buffer.maximo-ms`, 8000; 0 lo desactiva). Medido contra el stack local: unos 7 s por
  respuesta contra 17 s antes. Costo: un cliente que tarda más de 2 s entre mensajes puede
  recibir dos respuestas; se ajusta con `BOT_BUFFER_ESPERA_MS` sin tocar código.
- **`modificar_pedido` y `cancelar_pedido` sin `pedido_id`.** El modelo no recuerda el id entre
  mensajes: "agregale otra" creaba un segundo pedido y "cancelame el pedido" terminaba derivado
  a una persona. Si el id no viene, las dos tools usan el pedido más reciente del cliente en ese
  local, y la descripción de `modificar_pedido` dice que no hay que crear otro pedido.
- **`crear_pedido` no duplica.** Si el cliente dice "sí, confirmo" después de que el pedido ya
  se creó, el modelo volvía a llamar a `crear_pedido`. Un pedido PENDIENTE del mismo cliente,
  de los últimos 3 minutos, con la misma modalidad y los mismos productos y cantidades se
  devuelve tal cual con `yaExistia: true` (`PedidoService.buscarPedidoRepetidoReciente`). Costo:
  quien quiera de verdad dos pedidos iguales seguidos tiene que sumar unidades al primero.
- **Anticipación mínima de cancelación solo para pedidos programados.** La regla medía contra
  la hora del propio pedido, así que un pedido inmediato no se podía cancelar por chat ni recién
  hecho (con el default de 30 minutos). Ahora aplica solo si el pedido tiene hora programada;
  para los inmediatos decide la máquina de estados.
- **Mercado Pago en el alta manual.** "Nuevo pedido" ofrece Mercado Pago si el local lo tiene
  activo (`GET /api/local/mercado-pago/disponible`, también para MOSTRADOR), el alta genera el
  link con el mismo servicio del bot y `POST /api/local/pedidos/{id}/link-pago` lo reintenta.
  Si Mercado Pago falla, el pedido queda creado sin link.
- **Mapa de demo.** El seed ubica las mesas de los tres locales (formas por capacidad, sectores
  Salón y Vereda) y V29 hace lo mismo en bases existentes, solo en locales donde ninguna mesa
  tiene posición.
- **Editor del bot fuera del compilador de React.** Con `reactCompiler: true` los
  `register(...)` quedaban memorizados y, después del `form.reset` al guardar, los campos no se
  volvían a registrar: "Guardar cambios" quedaba deshabilitado hasta recargar la página.
  `BotEditor` y `BotContenido` llevan `"use no memo"`. Otros formularios del panel usan
  react-hook-form con el compilador; no mostraron el problema, pero es el primer lugar donde
  mirar si un formulario deja de notar cambios después de un `reset`.
- **Specs.** `admin-bot` y `admin-inbox` simulan toda la API y estaban en `con-backend` por
  descarte, así que no corrían en CI y estaban rotos (rol de la sesión falsa desactualizado).
  Pasan a `sin-backend`. `EmailsP1IntegrationTest` espera a que se vacíe la cola de envíos entre
  tests: fallaba por emails encolados de un test anterior.
