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
- Cancelar (panel o bot) restaura el stock de todos los items con `StockService.restaurarStock`.

| Desde → hacia | SUPERADMIN | ADMIN | COCINA | MOSTRADOR | BOT |
|---|:-:|:-:|:-:|:-:|:-:|
| PENDIENTE → EN_PREPARACION | ✔ | ✔ | ✔ | | |
| CONFIRMADO → EN_PREPARACION | ✔ | ✔ | ✔ | | |
| EN_PREPARACION → LISTO | ✔ | ✔ | ✔ | | |
| LISTO → EN_CAMINO (solo DELIVERY) | ✔ | ✔ | | ✔ | |
| LISTO → ENTREGADO | ✔ | ✔ | | ✔ | |
| EN_CAMINO → ENTREGADO | ✔ | ✔ | | ✔ | |
| PENDIENTE → CANCELADO | ✔ | ✔ | | | ✔ |
| CONFIRMADO → CANCELADO | ✔ | ✔ | | | ✔ |
| EN_PREPARACION → CANCELADO | ✔ | ✔ | | | ✔ |

Cualquier otro par (incluidos ENTREGADO y CANCELADO como origen) no existe → 409. "ADMIN
puede todo" se interpreta como "todas las aristas del grafo", no saltos arbitrarios. El bot
además exige la anticipación mínima de cancelación del local (regla existente).

- **Extras.** Cada `extrasIds` del item se guarda en `pedido_item_extras` y se cobra por
  unidad: subtotal = (precio producto + Σ extras) × cantidad. El extra tiene que existir (404),
  ser del mismo local, estar activo, estar asociado al producto en `producto_extras` y no venir
  repetido (400). Las promociones **no** cambian el total (comportamiento previo).
- **Productos del local.** `modificarPedido` valida igual que `crearPedido` que cada producto
  sea del local del pedido (400).
- **Bot.** Las tools `modificar_pedido` y `cancelar_pedido` pasan el teléfono del cliente que
  escribe (sale del canal, no del LLM). Si el pedido es de otro teléfono → 404 (no se revela
  que existe). La API REST `/api/bot/**` (API key de sistema, ADR-005) no verifica teléfono.

**Decisiones abiertas (no resueltas en L5, a cerrar con el equipo).**
1. **CONFIRMADO**: ningún flujo lo produce. Se dejó sin aristas de entrada y con las mismas
   salidas que PENDIENTE para no dejar varados datos viejos. ¿Se elimina, o se agrega un paso
   "confirmar" (quién: ADMIN/MOSTRADOR/bot al recibir el pago)?
2. **EN_CAMINO**: hoy es opcional para DELIVERY (LISTO → ENTREGADO está permitido en cualquier
   modalidad). ¿Un DELIVERY debe pasar obligatoriamente por EN_CAMINO? ¿Se mantiene si no hay
   repartidores propios?
3. **Quién cancela**: COCINA y MOSTRADOR no cancelan (ADR-004 no se los da). LISTO y EN_CAMINO
   no se pueden cancelar por nadie. ¿ADMIN debería poder cancelar un LISTO (cliente que no
   retira)? ¿Y devolver stock en ese caso, si la comida ya se hizo?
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

**Decisión abierta — producto sin receta.** Un producto sin receta (por ejemplo, una bebida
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
