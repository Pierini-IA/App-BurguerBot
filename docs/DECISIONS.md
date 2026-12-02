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
