# Platto — Guion de la defensa

Documento de trabajo para la defensa del Proyecto Final: qué contar, en qué orden, qué mostrar
en pantalla y qué responder. Las decisiones técnicas están desarrolladas en
[`docs/DECISIONS.md`](DECISIONS.md) (ADR-001 a ADR-012); los tests, en
[`backend/docs/TESTS.md`](../backend/docs/TESTS.md).

---

## 1. Problema y propuesta de valor

**El problema.** Una hamburguesería chica o mediana toma pedidos por WhatsApp, por teléfono y
en el mostrador. Alguien los copia en un papel o en un grupo, se los canta a la cocina y a fin
del día nadie sabe cuánto se vendió ni cuánta carne queda. Los síntomas:

- pedidos que se pierden o se duplican cuando el WhatsApp explota a las 21 h;
- productos que se venden aunque falte un ingrediente;
- la cocina y el mostrador se enteran tarde de lo que entra;
- el dueño decide sin números.

**Platto.** Una plataforma SaaS multi-local que:

1. **toma el pedido por WhatsApp** con un asistente que entiende lenguaje natural, valida contra
   el menú y el stock reales del local y lo carga solo;
2. **lo manda al instante** a la pantalla de cocina y después al mostrador (WebSocket);
3. **descuenta el stock por receta** al confirmar y lo devuelve si se cancela;
4. le da al dueño **un panel** con menú, stock, mesas, reservas, configuración del bot y
   reportes, según el plan que contrató.

**Para quién y por qué paga.** El cliente final no instala nada: escribe por WhatsApp como
siempre. El local paga un plan (Básico, Estándar, Premium) y cada plan habilita funciones
concretas (bot, reservas, reportes). El valor se mide en pedidos que no se pierden, en minutos
de atención liberados y en no vender lo que no hay.

**Qué lo diferencia de "un bot de WhatsApp".** El bot no es un árbol de respuestas: es un
agente con herramientas (crear/modificar/cancelar pedido, crear reserva, consultar menú y
horarios) que opera sobre las mismas reglas de negocio que el panel. Si el panel no deja hacer
algo, el bot tampoco.

---

## 2. Arquitectura

```mermaid
flowchart LR
    subgraph Clientes
        WA[Cliente en WhatsApp]
        IG[Instagram / Facebook]
    end

    subgraph Meta[Meta Graph API]
        WH[Webhook firmado<br/>X-Hub-Signature-256]
    end

    subgraph Backend[Backend · Spring Boot 3.2 / Java 21]
        WC[MetaWebhookController<br/>firma · dedupe · plan · bot pausado]
        AG[Agente IA<br/>prompt por capas + tools]
        SV[Servicios de dominio<br/>PedidoService · StockService · ReservaService]
        SM[PedidoStateMachine<br/>ADR-007]
        TG[TenantGuard<br/>ADR-001]
        PG[@RequiresFeature<br/>402 por plan · ADR-006]
        WS[STOMP / SockJS<br/>/topic/pedidos/tel · ADR-009]
        ML[Emails transaccionales<br/>dedupe_key · ADR-011]
    end

    subgraph Front[Front · Next.js 16 / React 19 / Tailwind + shadcn]
        PX[middleware.ts<br/>ruteo por rol]
        AD[Panel admin]
        CO[Cocina]
        MO[Mostrador]
        SA[Superadmin]
    end

    DB[(PostgreSQL 16<br/>Flyway V1–V15)]
    OAI[OpenAI]
    SMTP[SMTP]

    WA --> WH
    IG --> WH
    WH --> WC --> AG
    AG <--> OAI
    AG --> SV
    AD -->|REST + JWT| TG
    CO -->|REST + JWT| TG
    MO -->|REST + JWT| TG
    SA -->|REST + JWT| TG
    TG --> PG --> SV
    SV --> SM
    SV --> DB
    SV -->|evento post-commit| WS
    WS -->|push en vivo| CO
    WS -->|push en vivo| MO
    SV --> ML --> SMTP
    PX -.-> AD & CO & MO & SA
```

**Piezas y responsabilidades.**

| Capa | Qué hace | Dónde mirar |
|---|---|---|
| Front | Next.js 16 (App Router, `middleware.ts` para el ruteo por rol), React 19, Tailwind v4 + shadcn/ui, react-hook-form + zod, Zustand para la sesión | `front/app`, `front/components` |
| API REST | Controllers delgados; toda regla vive en servicios | `backend/.../controller`, `service` |
| Seguridad | JWT, `TenantGuard` (aislamiento por local), `@RequiresFeature` (plan) | `security/`, `aspect/` |
| Dominio | Máquina de estados de pedidos, stock por receta con lock, reservas por franja | `PedidoStateMachine`, `StockService`, `ReservaService` |
| Canales | Webhook de Meta (WhatsApp, IG, FB) con firma, dedupe y dry-run | `channels/` |
| IA | Prompt por capas + tools; personalización tipada por local; simulador sin efectos | `ai/` |
| Tiempo real | STOMP sobre SockJS, autenticado en CONNECT y aislado por local | `config/WebSocket*`, `StompAuthChannelInterceptor` |
| Emails | SMTP, registro con `dedupe_key`, reintentos, recuperar contraseña | `mail/` |
| Datos | PostgreSQL 16, migraciones Flyway versionadas | `resources/db/migration` |
| Deploy | Render: Postgres + API (Docker) + front, definido en `render.yaml` | `render.yaml` |

---

## 3. Decisiones clave (y por qué)

Cada una tiene su ADR. En la defensa conviene contar **el problema que había**, **la decisión**
y **cómo se prueba**.

### 3.1 Multi-tenant por usuario autenticado (ADR-001)

- **Antes:** cada endpoint recibía `telefonoLocal` por query y lo creía. Un ADMIN cambiaba el
  parámetro y leía otro local.
- **Ahora:** el local sale del JWT (`UsuarioPrincipal.localId`). `TenantGuard.resolverLocal` es
  el único punto de entrada: teléfono ajeno → **403**; recurso por id de otro local → **404**
  (no se revela que existe). SUPERADMIN elige el local explícitamente.
- **Por qué una sola base y no una por cliente:** a esta escala, una base compartida con
  aislamiento en un único punto auditable es más simple de operar y de probar.
- **Prueba:** `TenantIsolationTest`, con usuarios, JWT y Postgres reales; cada capa suma sus
  casos cross-tenant.

### 3.2 Gating por plan con 402 (ADR-006)

- `@RequiresFeature(Feature.X)` resuelve el local igual que el controller (vía `TenantGuard`).
  Feature fuera del plan, plan vencido o inactivo → **402 Payment Required**.
- **Por qué 402 y no 403:** 403 es "no tenés permiso por tu rol"; 402 es "tu plan no lo
  incluye". El front lo distingue y muestra un upsell en vez de un error.
- El front oculta lo que el plan no tiene (`hasFeature`), pero **la regla está en el
  servidor**: esconder botones no es seguridad.
- **Prueba:** `PlanGatingTest`, `PlanValidationAspectTest`; en el front, el estado 402 de
  Reportes.

### 3.3 Máquina de estados de pedidos y roles (ADR-004, ADR-007)

- `PedidoStateMachine` es la única fuente de verdad del grafo. Transición inexistente → **409**;
  transición existente pero el rol no puede → **403** con un mensaje que dice quién puede.
- Roles: COCINA prepara (→ EN_PREPARACION, → LISTO); MOSTRADOR despacha (→ EN_CAMINO,
  → ENTREGADO) e imprime; ADMIN recorre todas las aristas; el bot solo cancela.
- Cancelar devuelve el stock. Los extras se validan (mismo local, activos, asociados al
  producto) y se cobran por unidad.
- **Prueba:** `PedidoStateMachineTest` recorre 7 × 7 × 5 combinaciones contra la tabla del ADR
  escrita a mano (si alguien cambia la regla sin cambiar el ADR, falla);
  `PedidoEstadosIntegrationTest` hace lo mismo por HTTP con JWT real. En el front,
  `acciones-pedido.spec.ts` replica la tabla para los botones de cocina y mostrador.

### 3.4 Stock con lock pesimista (ADR-008)

- **Problema:** leer-comparar-escribir sin lock. Dos pedidos por la última unidad pasaban los
  dos (lost update) y el stock podía quedar negativo.
- **Decisión:** `SELECT ... FOR UPDATE` sobre los ingredientes del pedido, **ordenados por id**
  (sin deadlocks), validar todo antes de descontar nada, y stock negativo imposible en tres
  niveles (validación, endpoint y `CHECK` en la base).
- **Por qué pesimista y no `@Version`:** el optimista obliga a reintentar en cada llamador
  (panel, bot) y con pocas filas muy disputadas (el pan lo usa todo el menú) falla seguido. El
  lock dura milisegundos.
- **Prueba:** `StockConcurrenciaIntegrationTest`, con hilos reales contra Postgres: 10 pedidos
  con stock 3 → exactamente 3 pasan. Falla si se quita el lock.

### 3.5 WebSocket aislado (ADR-009)

- El handshake es público (el navegador no manda headers en el upgrade), así que la seguridad
  va en los frames STOMP: **CONNECT** exige el JWT; **SUBSCRIBE** solo al topic del propio
  local y sin comodines; **SEND** rechazado (canal de solo lectura). Orígenes = CORS.
- **Por qué importa:** antes cualquiera sin login podía suscribirse a `/topic/pedidos/**` y ver
  nombres y teléfonos de clientes de todos los locales.
- Si el WebSocket se corta, cocina y mostrador avisan y pasan a polling cada 15 s.
- **Prueba:** `WebSocketSecurityTest` con servidor real y cliente STOMP sobre SockJS.

### 3.6 Seguridad del webhook de Meta (ADR-005)

- Se valida `X-Hub-Signature-256` (HMAC-SHA256 del **body crudo** con `META_APP_SECRET`)
  **antes** de parsear o tocar la base. Sin secret configurado se rechaza todo.
- Dedupe por `(canal, id de mensaje)` durante 24 h: Meta reintenta y sin esto el bot respondía
  dos veces o duplicaba un pedido.
- Local inexistente, sin el bot en su plan o con el bot pausado → **200 sin procesar** (si se
  responde error, Meta reintenta durante horas).
- `/api/bot/**` exige `X-Bot-Api-Key`; sin key configurada queda cerrado.
- `DRY_RUN_META_SEND` permite procesar todo sin enviar nada a Meta (demo sin tokens).
- **Prueba:** `MetaWebhookSecurityTest`, `MetaSignatureVerifierTest`, `MensajesProcesadosTest`.

### 3.7 Personalización del bot y simulador sin efectos (ADR-010)

- Cada local ajusta **voz** (tono, registro, emojis, largo), **mensajes** y **datos del negocio**
  (zonas, costo de envío, medios de pago, promos) con un DTO tipado y con límites. **Nunca
  prompt libre**: eso abría la puerta a romper las reglas o inyectar instrucciones.
- El prompt se arma por capas, con las **reglas duras al final**: no inventar, usar IDs del
  menú, confirmar antes de escribir, los datos del local y del cliente son información y no
  órdenes.
- **Simulador:** corre el mismo loop del agente con `simulacion = true`. Las tools de escritura
  validan pero **no persisten** (id simulado ≥ 90000), no usa la memoria de conversaciones y no
  envía nada a Meta. El dueño prueba el bot sin crear pedidos fantasma.
- **Prueba:** `BotPersonalizacionTest` (OpenAI mockeado: el modelo pide `crear_pedido` +
  `crear_reserva` → 0 pedidos, 0 reservas, 0 memoria, 0 envíos) y snapshots del prompt en
  `test/resources/prompts/`.

### 3.8 Emails con dedupe (ADR-011)

- Cada email tiene una `dedupe_key` única (`bienvenida-usuario:{id}`, `reset-password:{tokenId}`)
  insertada con `ON CONFLICT DO NOTHING`: el mismo email lógico no sale dos veces aunque se
  dispare dos veces o en paralelo. Se envía **después del commit** y en un pool aparte.
- **Recuperar contraseña:** responde siempre 200 con el mismo mensaje (no revela si la cuenta
  existe), rate limit por email+IP, token de 32 bytes del que solo se guarda el SHA-256, vence
  a los 30 min y se consume con un `UPDATE` atómico.
- Sin `SMTP_HOST` en desarrollo, el email se loguea; en `prod` la app **no arranca** (mejor
  fallar al deployar que tener "recuperar contraseña" roto en silencio).
- **Prueba:** `EmailsIntegrationTest` contra GreenMail (SMTP embebido) y Postgres real.

### 3.9 Reservas por franja (ADR-012)

- Antes `Mesa.disponible` era un flag global: reservar a las 21 h bloqueaba la mesa para todo
  el día. Ahora una reserva ocupa sus mesas en `[hora, hora + 120 min)`; una mesa está libre si
  no tiene reservas activas que se solapen.
- Se valida horario del local (incluso franjas que cruzan la medianoche), alineación al turno y
  cupo por turno. Asignación: la mesa más chica que alcance; si no, se juntan de mayor a menor.
- Crear una reserva bloquea las mesas del local (`FOR UPDATE`): dos reservas simultáneas no
  pueden tomar la misma mesa.
- **Prueba:** `ReservasIntegrationTest` (la mesa se reutiliza a las 2 h exactas y no antes).

---

## 4. Estrategia de testing

| Nivel | Qué | Herramienta | Cantidad / alcance |
|---|---|---|---|
| Backend unitario | Reglas puras: máquina de estados, stock, prompt, plantillas de email, franjas | JUnit 5 + Mockito | parte de los 1005 |
| Backend integración | Endpoints reales con JWT real contra **Postgres 16 real** migrado con Flyway | Spring Boot Test + **Testcontainers** (ADR-002) | parte de los 1005 |
| Concurrencia | Hilos reales sobre la última unidad de stock y reservas simultáneas | Testcontainers, sin `@Transactional` | `StockConcurrenciaIntegrationTest` |
| Seguridad | Cross-tenant, 402 por plan, WebSocket, firma del webhook, rate limits | Integración | `TenantIsolationTest`, `PlanGatingTest`, `WebSocketSecurityTest`, `MetaWebhookSecurityTest` |
| Bot | Prompt por snapshot; simulador con OpenAI mockeado | Integración | `BotPersonalizacionTest`, `PromptManagerServiceTest` |
| Emails | SMTP embebido | GreenMail | `EmailsIntegrationTest` |
| Front E2E | Flujos por rol contra el backend real (login, menú, pedidos, cocina, mostrador, reportes, superadmin) | Playwright | proyecto `con-backend` |
| Front E2E sin backend | Dashboard y pedidos con API simulada, proxy por rol, reglas de botones | Playwright | proyecto `sin-backend` |
| Accesibilidad | **axe WCAG 2.1 AA en claro y oscuro de todas las rutas**, shell incluido | `@axe-core/playwright` | `a11y-completo.spec.ts` |

**Total backend:** 1005 tests, 0 fallos (última corrida 2026-12-02, `mvn test`).

**CI** (`.github/workflows/ci.yml`): `mvn verify` con Testcontainers, lint + build del front, y
un job de Playwright que corre el proyecto `sin-backend` (a11y completo incluido) contra el
build de producción y sube el reporte como artefacto.

**Por qué Postgres real y no H2:** H2 no ejecuta las migraciones reales ni reproduce locks,
`ON CONFLICT`, `JSONB` o problemas de lazy loading propios de Postgres. Con H2, los tests de
concurrencia no probarían nada.

**Huecos que conviene admitir:** el loop real del agente con memoria y OpenAI de verdad no
tiene tests automáticos (se prueba con el simulador y snapshots); el front no tiene tests
unitarios de componentes (se cubre con E2E).

---

## 5. Guion de demo (≈ 15 minutos)

### Preparación (el día anterior y 15 minutos antes)

- [ ] **Render:** abrir front y API 10–15 minutos antes (el plan gratuito duerme el servidor;
      el primer arranque tarda 3–4 minutos). Verificar `/actuator/health`.
- [ ] Base con el seed demo (`SEED_DEMO_DATA=true` en una base vacía) o, si la base ya existía,
      verificar que estén los usuarios MOSTRADOR (ver tabla).
- [ ] Clave de OpenAI válida cargada (`OPENAI_API_KEY`) y crédito disponible. Si no, ir al
      **plan B** del bot (sección 7).
- [ ] Tres ventanas de navegador (o perfiles) ya logueadas: **admin_recoleta**,
      **cocina_recoleta**, **mostrador_recoleta**. Una ventana privada para **superadmin**.
- [ ] Zoom del navegador al 125 % para el proyector; modo claro (y mostrar oscuro una vez).
- [ ] Video de respaldo del bot respondiendo por WhatsApp, abierto en otra pestaña.
- [ ] Terminal con el snippet de "pedido por API" (sección 7) listo para pegar.

### Usuarios demo (seed `backend/src/main/resources/data/initial-data.json`)

| Usuario | Contraseña | Rol | Local | Plan |
|---|---|---|---|---|
| `superadmin` | `SuperAdmin123!`¹ | SUPERADMIN | — | — |
| `admin_centro` | `Admin123!` | ADMIN | Burger Express Centro | **BÁSICO** |
| `mostrador_centro` | `Mostrador123!` | MOSTRADOR | Burger Express Centro | BÁSICO |
| `admin_palermo` | `Admin123!` | ADMIN | Dio Burger & Pizza Palermo | **ESTÁNDAR** |
| `cocina_palermo` | `Cocina123!` | COCINA | Dio Burger & Pizza Palermo | ESTÁNDAR |
| `mostrador_palermo` | `Mostrador123!` | MOSTRADOR | Dio Burger & Pizza Palermo | ESTÁNDAR |
| `admin_recoleta` | `Admin123!` | ADMIN | Dio Gourmet Recoleta | **PREMIUM** |
| `cocina_recoleta` | `Cocina123!` | COCINA | Dio Gourmet Recoleta | PREMIUM |
| `mostrador_recoleta` | `Mostrador123!` | MOSTRADOR | Dio Gourmet Recoleta | PREMIUM |

¹ En Render, la del superadmin la fija `SEED_SUPERADMIN_PASSWORD` (ADR-003).
Todos tienen un email demo `@example.com` (dominio reservado: no llega a nadie).
Teléfono de Recoleta (identifica al local en el webhook): `+5491198765432`.

### Minuto a minuto

| Min | Pantalla | Qué hacer | Qué decir |
|---|---|---|---|
| 0:00–1:30 | Diapositiva / landing `/` | Problema en una frase y propuesta de valor | "Un pedido por WhatsApp entra a la cocina sin que nadie lo copie, y el stock se descuenta solo." |
| 1:30–3:00 | Diagrama de arquitectura (sección 2) | Recorrer el camino de un mensaje: Meta → webhook firmado → agente → servicios → Postgres → WebSocket → cocina | Nombrar las tres garantías: aislamiento por local, reglas en el servidor, tiempo real autenticado |
| 3:00–4:00 | `/login` como **admin_recoleta** → `/admin/dashboard` | Mostrar KPIs del día y stock bajo; alternar modo oscuro | "Esto es lo que ve el dueño al abrir." |
| 4:00–5:30 | `/admin/productos` → abrir **Wagyu Deluxe** | Mostrar la receta (ingredientes y cantidades) y `/admin/ingredientes` con stock y mínimo | "Cada venta descuenta por receta; con lock pesimista, dos pedidos no se llevan la última unidad." |
| 5:30–7:30 | `/admin/bot` (editor) | Cambiar tono a CANCHERO y una promo destacada; en el **simulador**, pedir "quiero 2 truffle burger para retirar, pago con mercado pago" | "El simulador corre el mismo agente pero no guarda nada: id ≥ 90000, cero pedidos reales." Si no hay OpenAI → plan B |
| 7:30–9:30 | WhatsApp real (o video) + ventanas de **cocina_recoleta** y **mostrador_recoleta** | Mandar un pedido por WhatsApp; verlo aparecer en `/cocina` sin refrescar; **Empezar → Marcar listo**; en `/mostrador`, **imprimir comanda → Entregar** | "El WebSocket valida el JWT al conectar y solo deja suscribirse al topic del propio local." |
| 9:30–10:30 | `/cocina` como **cocina_recoleta** | Mostrar que cocina **no** tiene botón de entregar ni cancelar | "Los botones salen de la misma tabla que la máquina de estados; si se fuerza por API, 403." |
| 10:30–11:30 | `/admin/reservas` y `/admin/mesas` | Crear una reserva para 6 a las 21:00; mostrar la franja y la mesa asignada | "Franja de 2 h: la misma mesa se puede volver a reservar a las 23:00, no a las 22:30." |
| 11:30–12:30 | `/admin/configuracion` | Mostrar horarios, el interruptor **Bot activo**, tokens de solo escritura y la Callback URL del webhook | "Los tokens nunca vuelven al navegador: el GET solo dice si están configurados." |
| 12:30–13:30 | Logout → **admin_centro** (BÁSICO) | Ver que Reportes, Bot y Reservas no están; entrar a `/admin/reportes` a mano → upsell | "El front esconde, pero el servidor responde 402: la regla está en el backend." |
| 13:30–14:30 | `/superadmin` como **superadmin** | Ver los tres locales y sus planes; crear un usuario con email → se manda la bienvenida | "Un alta con email dispara la bienvenida, con dedupe: aunque se reintente, sale una vez." |
| 14:30–15:00 | Repo / CI | Mostrar el último run de CI verde y `TESTS.md` | "1005 tests de backend contra Postgres real, E2E y axe AA en claro y oscuro en CI." |

**Si sobra tiempo:** `/recuperar` → email en el log (o casilla de prueba) → `/restablecer`;
o el estado "sin conexión en vivo" de cocina cortando la red.

---

## 6. Preguntas probables del tribunal

**¿Por qué una base compartida y no una base por cliente?**
Por escala y operación: con decenas de locales, una base con aislamiento en un único punto
(`TenantGuard`) es más simple de migrar, respaldar y probar. El riesgo de fuga se mitiga con
un único punto de entrada y una suite cross-tenant que corre en cada push. Si un cliente
grande lo exigiera, el `localId` ya está en todas las tablas y se puede particionar.

**¿Qué pasa si dos clientes piden la última hamburguesa al mismo tiempo?**
Uno pasa y el otro recibe "stock insuficiente". `SELECT ... FOR UPDATE` sobre los ingredientes,
ordenados por id para no generar deadlocks. Está probado con hilos reales contra Postgres.

**¿Por qué lock pesimista y no optimista?**
Pocas filas muy disputadas (el pan está en todo el menú) hacen que el optimista falle seguido
y obligue a reintentar en cada llamador, incluido el bot. El pesimista serializa durante
milisegundos, que para el volumen de un local es aceptable.

**¿Cómo evitan que el bot invente precios o productos?**
El prompt tiene reglas duras al final ("si no está en el menú, no existe") y, más importante,
las tools validan contra la base: `crear_pedido` rechaza productos de otro local, agotados o
medios de pago no aceptados. El modelo propone; el dominio decide.

**¿Y la inyección de prompt?**
El local no escribe prompt libre: solo campos tipados con largos máximos, pasados a una línea y
encerrados en la sección de datos. Lo que escribe el cliente por WhatsApp se trata como
información, no como órdenes, y las acciones peligrosas igual pasan por las validaciones del
dominio (no puede cancelar el pedido de otro teléfono: 404).

**¿Qué pasa si Meta manda el mismo mensaje dos veces?**
Dedupe por `(canal, id de mensaje)` durante 24 h. Y si el webhook falla validando la firma, se
rechaza sin tocar la base.

**¿Cómo saben que el webhook viene de Meta?**
HMAC-SHA256 del body crudo con el app secret, comparado en tiempo constante, antes de
parsear. Sin secret configurado, se rechaza todo (cerrado por defecto).

**¿Por qué 402 y no 403 para el plan?**
Porque son cosas distintas: 403 es el rol; 402 es el plan. El front muestra un upsell en el
402 y un error de permisos en el 403.

**¿El WebSocket no es un agujero si el handshake es público?**
El navegador no manda headers en el upgrade, así que se autentica el frame CONNECT de STOMP
con el JWT. SUBSCRIBE solo al topic del propio local y sin comodines; SEND rechazado.

**¿Escala?**
Hoy está pensado para una instancia: el dedupe del webhook y el rate limit están en memoria.
Para varias instancias: dedupe en Redis o tabla con índice único (los emails ya dedupean en
base), broker STOMP externo (RabbitMQ) y sesiones sin estado (ya lo son, por JWT).

**¿Por qué Spring Boot y Next.js?**
Spring Boot: transacciones, seguridad y JPA maduros, que es donde está la complejidad (locks,
máquina de estados, multi-tenant). Next.js: ruteo por rol en el servidor (`middleware.ts`) antes de
renderizar y un ecosistema de componentes accesibles (Radix/shadcn).

**¿Por qué migraron de Material UI a shadcn/Tailwind?**
Para una identidad visual propia (dorado/carbón) con tokens en un solo lugar, sin pelear contra
el tema de MUI, y con componentes Radix accesibles por defecto. Se verificó con axe AA en claro
y oscuro en todas las rutas.

**¿Qué pasa con los datos personales de los clientes?**
Se guarda lo mínimo para entregar el pedido (nombre, teléfono, dirección si es delivery). Cada
local ve solo los suyos. Los tokens de Meta nunca se devuelven al navegador. Pendiente:
política de retención y borrado a pedido (Ley 25.326).

**¿Qué no funciona o quedó a medias?**
Decirlo sin rodeos: el costo de envío se informa pero no se suma al total; los estados
CONFIRMADO y OCUPADA no los produce ningún flujo; la duración de reservas es global; el loop
real del bot con OpenAI no tiene tests automáticos (sí el simulador y el prompt).

---

## 7. Riesgos y plan B

| Riesgo | Señal | Plan B |
|---|---|---|
| **Sin clave de OpenAI o sin crédito** | El simulador o el bot devuelven error | 1) Video pregrabado del bot por WhatsApp. 2) Mostrar el prompt armado por capas (snapshots en `backend/src/test/resources/prompts/`) y `BotPersonalizacionTest` (simulación con OpenAI mockeado: 0 efectos). 3) Generar el pedido por API (abajo) para seguir con cocina y mostrador en vivo |
| **Sin tokens de Meta / número de prueba caído** | No llegan mensajes | `DRY_RUN_META_SEND=true` (ya está en `render.yaml`): el bot procesa y loguea la respuesta sin enviarla. Mostrar el log |
| **Render dormido** | La primera carga tarda 3–4 min | Abrirlo 15 min antes. Respaldo: stack local con `backend/docker-compose.local.yml` + `npm run dev` |
| **Base demo vencida (Render free dura 30 días)** | La API no levanta | Crear una base nueva con `SEED_DEMO_DATA=true`; respaldo local |
| **Sin internet en el aula** | — | Stack local completo + video del bot |
| **WebSocket bloqueado por la red** | Banner "Sin conexión en vivo" | Es el comportamiento esperado: cocina y mostrador pasan a polling cada 15 s. Contarlo como parte del diseño |
| **SMTP no configurado** | No llega la bienvenida | En desarrollo el email sale en el log (`LogEmailTransport`); mostrar el log |

**Pedido por API (sin bot).** Con un JWT de `admin_recoleta`:

```bash
API=https://dioburger-api.onrender.com/api   # o http://localhost:8080/api
TOKEN=$(curl -s -X POST $API/auth/login -H 'Content-Type: application/json' \
  -d '{"username":"admin_recoleta","password":"Admin123!"}' | jq -r .token)
TEL=%2B5491198765432   # Recoleta, URL-encoded
PRODUCTO=$(curl -s "$API/admin/productos?telefonoLocal=$TEL" -H "Authorization: Bearer $TOKEN" | jq '.[0].id')
curl -s -X POST "$API/local/pedido?telefonoLocal=$TEL" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d "{\"requestId\":\"demo-$(date +%s)\",\"cliente\":{\"nombre\":\"Tribunal\",\"telefono\":\"+5491100000000\"},
       \"modalidad\":\"RETIRAR\",\"medioPago\":\"EFECTIVO\",
       \"items\":[{\"productoId\":$PRODUCTO,\"cantidad\":2,\"extrasIds\":[]}]}"
```

El pedido aparece en `/cocina` al instante (mismo camino que el del bot desde el servicio).

---

## 8. Trabajo futuro

**Producto**
- Pagos online (Mercado Pago) con el estado CONFIRMADO al acreditarse el pago.
- Costo de envío sumado al total y zonas de delivery con mapa.
- App o PWA para cocina y mostrador; impresión directa a comandera térmica.
- Bandeja de conversaciones (inbox) con traspaso del bot a una persona.
- Fidelización: historial por cliente, promociones por segmento, recordatorios.
- Facturación electrónica (AFIP/ARCA).

**Técnico**
- Escalar a varias instancias: dedupe y rate limit en Redis, broker STOMP externo.
- Duración de reservas y extras obligatorios por local; stock para productos sin receta.
- Tests del loop real del agente con un modelo grabado (record/replay) y de los adapters de
  Meta con payloads reales.
- Tests unitarios de componentes del front y regresión visual.
- Observabilidad: métricas de latencia del bot, tasa de pedidos por canal, alertas de stock.
- Política de retención y borrado de datos personales.
