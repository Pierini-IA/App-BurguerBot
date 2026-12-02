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
