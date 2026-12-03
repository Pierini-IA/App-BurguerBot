# 🧪 Pruebas locales (antes de deployar)

Cómo levantar el stack completo en local y correr las pruebas E2E.

## 1. Backend + base de datos (Docker)

No hace falta tener Java/Maven instalado — se compila y corre todo en Docker.

```bash
cd backend
docker compose -f docker-compose.local.yml up -d --build
# healthcheck:
curl http://localhost:8080/api/health
```

- Postgres queda en el puerto **5433** (para no chocar con otros Postgres locales), efímero (tmpfs — se borra al recrear el contenedor).
- El backend en **8080**, perfil `default`, `DRY_RUN_META_SEND=true` (no llama a la Graph API real).
- **`TZ=America/Argentina/Buenos_Aires`** — importante: sin esto, los filtros "de hoy" (Pedidos, Dashboard) fallan cerca de medianoche UTC. **Setear la misma variable en el deploy.**
- Al arrancar con la base vacía, `DataInitializer` siembra 4 locales de prueba.

### Credenciales sembradas

| Usuario | Password | Rol | Local | Plan |
|---|---|---|---|---|
| `superadmin` | `SuperAdmin123!` | SUPERADMIN | — | — |
| `admin_centro` | `Admin123!` | ADMIN | Burger Express Centro (`+5491112345678`) | BÁSICO |
| `admin_palermo` / `cocina_palermo` | `Admin123!` / `Cocina123!` | ADMIN / COCINA | Dio Burger & Pizza Palermo (`+5491187654321`) | ESTÁNDAR |
| `admin_recoleta` / `cocina_recoleta` | `Admin123!` / `Cocina123!` | ADMIN / COCINA | Dio Gourmet Recoleta (`+5491198765432`) | PREMIUM |

## 2. Frontend

```bash
cd front
npm install
NEXT_PUBLIC_API_URL=http://localhost:8080/api NEXT_PUBLIC_WS_URL=http://localhost:8080 npm run dev
# el backend acepta CORS solo desde localhost:3000 -> correr el front en 3000
```

## 3. E2E (Playwright)

Con el backend corriendo:

```bash
cd front
npm run e2e          # headless
npm run e2e:ui       # modo interactivo
```

El `webServer` de Playwright levanta el `next dev` en :3000 con el env correcto.

### Specs (~30 tests)

| Spec | Qué cubre |
|---|---|
| `smoke.spec.ts` | Landing sin errores; admin y superadmin recorren **todas** sus secciones sin errores de consola. |
| `auth-roles.spec.ts` | Login inválido; cada rol aterriza en su panel; cocina no entra a `/admin`; sin sesión / token borrado → login; **feature-gating**: plan BÁSICO no ve "Reportes" en el sidebar, PREMIUM sí. |
| `superadmin.spec.ts` | Dashboard con totales; crear un local; crear un usuario de cocina. |
| `admin-menu.spec.ts` | Categorías CRUD; extras (con categoría); ingredientes (+ ajustar stock); **productos con editor de receta** + toggle de disponibilidad que persiste. |
| `admin-config.spec.ts` | Editar horarios/modalidades y que persistan; **token de WhatsApp**: se guarda, no se re-expone, y vacío no lo borra; Callback URL del webhook; Reservas deshabilitado en plan BÁSICO. |
| `admin-pedidos.spec.ts` | Lista + tabs + filtro por modalidad + búsqueda + drawer de detalle + stepper + avance de estado; filtro "Ayer" no muestra el pedido de hoy. |
| `cocina-mostrador.spec.ts` | Cocina: el pedido aparece y se avanza Empezar→Listo→Entregar (y desaparece); **tiempo real** (pedido creado por API aparece sin recargar); preferencia de sonido persiste. Mostrador: el pedido aparece y la **comanda se arma al imprimir** (con `window.print` interceptado). |
| `dashboard.spec.ts` | KPIs, últimos pedidos, stock bajo; botón de actualizar; "Ver todo" navega. |
| `nuevo-pedido.spec.ts` | **Alta manual de pedidos**: el mostrador carga un pedido desde "Nuevo pedido" (dos unidades; delivery sin dirección no deja confirmar) y la cocina, abierta en otro navegador, lo ve entrar sin recargar; COCINA no ve el botón; ADMIN lo abre desde Pedidos. |

El pedido de prueba se siembra por API (`seedPedido` en `helpers.ts`) porque el bot real necesita Meta.

## 4. Smoke de API (rápido, sin navegador)

```bash
node "<ruta>/scratchpad/smoke.mjs"   # (script de trabajo, no versionado)
```
Verifica los endpoints nuevos/modificados del backend directamente.

---

## Bugs encontrados y corregidos en esta ronda de pruebas

| # | Síntoma | Causa | Fix |
|---|---|---|---|
| 1 | `GET /admin/productos`, `/ingredientes`, `/mesas`, `/local/pedidos`, `/cocina/pedidos` → **500** con datos reales | Recursión infinita de Jackson al serializar entidades (`Local ↔ ConfiguracionLocal`, `Local ↔ Ingrediente/Mesa/Pedido`) + proxies lazy de Hibernate sin manejar | `@JsonIgnore` en `ConfiguracionLocal.local`; `@JsonIgnoreProperties` en `Ingrediente/Mesa/Pedido.local` y `Pedido`; `+"configuracion"` en `Producto.local`; **`jackson-datatype-hibernate6` + `JacksonConfig`** (fix global de los proxies lazy) |
| 2 | Hidratación de React rota en **todas** las páginas (FOUC + spam en consola) | MUI/Emotion sin configurar para el App Router de Next | `@mui/material-nextjs` + `<AppRouterCacheProvider>` en `app/layout.tsx` |
| 3 | El filtro "Hoy" de Pedidos y el Dashboard **no muestran los pedidos de la tarde/noche** | Backend en UTC, frontend en hora local → "hoy" no coincide entre 21 y 24 hs | `TZ=America/Argentina/Buenos_Aires` en el backend (y en el deploy) |
| 4 | Pedidos creados desde el panel aparecen con el badge "Por WhatsApp" | `PedidoService` hardcodeaba `origenPedido = BOT` | Sobrecarga `crearPedido(dto, tel, origen)`; `LocalController` pasa `LOCAL`, `BotController` sigue en `BOT` |
| 5 | **El WebSocket nunca conectaba** (`/ws/info` → 403, luego 400). El "tiempo real" de Cocina/Mostrador funcionaba solo por el polling de respaldo de 15 s. | (a) `/ws/**` no estaba en el `permitAll` de `SecurityConfig` → 403. (b) `WebSocketConfig.setAllowedOrigins("*")` es incompatible con el filtro CORS de Security (`allowCredentials=true`) → 400. | `.requestMatchers("/ws/**").permitAll()` + `JwtAuthenticationFilter` saltea `/ws` + `WebSocketConfig.setAllowedOriginPatterns("*")` |
| 6 | `GET /api/menu/{tel}` (menú público, ej. QR) y `/api` raíz pedían login | Faltaban en el `permitAll`; caían en `anyRequest().authenticated()` | Agregados a `permitAll` (`/api/menu/**` solo GET, `/api`, `/api/status`) |
| 7 | `Usuario.local` mapeado como `@JoinColumn(nullable=false)` pero el SUPERADMIN no tiene local (y la migración V6 ya lo hizo nullable en Postgres) | Entidad desalineada con el schema real y con el código | `@JoinColumn(name = "local_id")` (sin `nullable=false`). Rompía el sembrado en H2 (`PlanValidationIntegrationTest`, preexistente desde el commit inicial). |
| 8 | Los nuevos endpoints devolvían **500** en vez de **404** ante "usuario/local no encontrado" | Se usó `ResponseStatusException`, que el `GlobalExceptionHandler` cae en el catch-all `Exception` → 500 | Usar `NotFoundException` (la excepción del proyecto, mapeada a 404) |
| 9 | CORS hardcodeado a `localhost:3000` → **el frontend deployado (Vercel) sería bloqueado** | `SecurityConfig.corsConfigurationSource` con orígenes fijos | Se lee de `CORS_ALLOWED_ORIGINS` (coma-separado), default localhost para dev |
| — | `LocalControllerMiLocalTest` no cargaba el contexto (mockea `LocalRepository` → `DataInitializer` cree la DB vacía y `save()` no-op) | Test que mockea el repo usado por el seeding | `@MockBean(name="initData") ApplicationRunner` para anular el seeding en ese test |

Todos los cambios de backend **compilan, arrancan y pasan los tests en Docker** — validado con `docker compose -f docker-compose.local.yml up --build`, `mvn test` en container Maven, 18/18 smoke de API y **30/30 Playwright E2E**.

## Pendiente / notas para el deploy

- **`backend/Dockerfile` (prod) está roto**: referencia el Maven wrapper (`mvnw`, `.mvn/`) que no está en el repo. Usar `maven:3.9-eclipse-temurin-21` como imagen base (como `Dockerfile.local`) o agregar el wrapper (`mvn -N wrapper:wrapper`).
- **Variables de entorno obligatorias en el deploy del backend**: `TZ=America/Argentina/Buenos_Aires`, `CORS_ALLOWED_ORIGINS=https://<dominio-del-front>`, `DATABASE_URL`, `DATABASE_PASSWORD`, `JWT_SECRET` (≥32 chars), `BOT_API_KEY`, `META_WEBHOOK_VERIFY_TOKEN`, `DRY_RUN_META_SEND=true` (hasta configurar Meta), `OPENAI_API_KEY`/`GOOGLE_AI_API_KEY` (opcionales).
- **Deuda de seguridad (post-MVP)**: el canal STOMP no autentica el frame CONNECT ni valida el `telefonoLocal` del `SUBSCRIBE` → cualquier cliente conectado puede escuchar los pedidos de cualquier local. Los endpoints HTTP sí están bien aislados por tenant.
- **`WebSocketConfig.setAllowedOriginPatterns("*")`**: restringir a los dominios del frontend en producción.

---

## Pruebas manuales en Chrome — 2 de diciembre de 2026 (parte A: lo que se muestra en la defensa)

Stack local (`dioburger_e2e`, backend con el límite de headers de 32 KB) y front de `main` con
`next start -p 3197`. Cocina en `localhost:3197` y mostrador en `127.0.0.1:3197` para tener dos
sesiones a la vez (el token vive en `localStorage`, que es por origen). Sin clave de OpenAI y con
`DRY_RUN_META_SEND=true`.

| # | Qué | Resultado |
|---|---|---|
| A1 | Tiempo real cocina → mostrador (Recoleta): pedido DELIVERY creado por API como `admin_recoleta` | ✅ Aparece solo en cocina y en mostrador (los dos "en vivo"). Empezar → Marcar listo → comanda impresa (con `window.print` interceptado) → Marcar en camino → Entregar, todo sin recargar. En cocina el pedido LISTO no tiene botones. El dashboard suma el ingreso |
| A2 | Inbox: mensaje entrante simulado por el webhook de WhatsApp (firma desactivada en local) | ✅ La conversación aparece sola. Tomar → responder a mano (sale en dry-run) → un nuevo mensaje del cliente **no** lo contesta el bot ("atendida por una persona") → Devolver al bot. Con la última respuesta del cliente de hace más de 24 h (forzado en la base de prueba) se ve el aviso y el campo queda deshabilitado |
| A3 | Editor del bot y simulador | ⚠️ El editor funciona (plantilla al borrador, "Tenés cambios sin guardar", Descartar). Sin clave de OpenAI el simulador devuelve el aviso genérico del cliente y lo cuenta como prueba del día |
| A4 | Plan Básico (`admin_centro`) | ✅ El sidebar no muestra Inbox, Reservas, Bot ni Reportes; entrando a mano, las cuatro pantallas muestran el aviso de plan. Por API: inbox, reservas, reportes y simulación → **402** |

### Hallazgos

| # | Severidad | Qué pasa | Dónde |
|---|---|---|---|
| H-A1 | **Alta (demo) — corregido** | El menú que recibe el bot en el prompt y el menú público (`GET /api/menu/{tel}`) salen **vacíos** en los tres locales del seed: `CatalogoService.obtenerCatalogoCompleto` arma el menú solo desde las categorías, y los productos del seed no tienen categoría (`categoria_id` nulo). Con una clave de OpenAI cargada, el bot de Recoleta diría que no hay menú. El log lo muestra: "Catálogo completo obtenido: 0 categorías". **Fix:** los productos disponibles sin categoría van al final del menú, en un grupo "Otros" (`CatalogoService.CATEGORIA_SIN_ASIGNAR`); tests en `CatalogoServiceTest` | `CatalogoService` |
| H-A2 | Media — resuelto con clave | Sin clave de OpenAI, el simulador muestra al admin el mismo texto genérico que ve un cliente ("Estamos con un problema técnico…") y consume una prueba del día. Convendría decirle al admin que falta la clave de IA | Simulación del bot |
| H-A3 | Baja — corregido | Una ruta inexistente de la API (`GET /api/no-existe`) responde **500** en vez de 404. **Fix:** 404 "La ruta no existe" (y 405 para un método no admitido). Sin sesión sigue dando 403, a propósito: no deja enumerar rutas | `GlobalExceptionHandler` |
| H-A4 | Baja — corregido | Con la ventana de 24 h vencida, el placeholder del campo dice "Tomá la conversación para responder" aunque ya está tomada (el texto de ayuda de abajo sí explica la ventana) | Inbox, campo de respuesta |
| H-A5 | Baja — corregido | En la comanda, la dirección se rotula "Envío:"; cuando el local tenga costo de envío, la comanda va a tener dos renglones "Envío" (dirección y monto). Confirmado en B5. **Fix:** la dirección ahora dice "Dirección:" | `TicketComanda` |
| H-A6 | Baja — se deja así | `GET/PUT /api/local/mi-local/bot` responden 200 en plan Básico (la simulación sí da 402). Se deja abierto a propósito: ahí vive el costo de envío, que también se cobra en los pedidos del mostrador | `BotPersonalizacionController` |
| H-A7 | Baja — corregido | El mensaje del 402 dice "Actualiza al plan…" (sin voseo). **Fix:** "Pasate al plan X para usarla." | Mensaje de `FeatureNotAvailableException` |
| — | Nota | El login tarda unos 6 s en este entorno (stack local con poca RAM) | — |

## Pruebas manuales en Chrome — 2 de diciembre de 2026 (parte B: lo nuevo de ADR-015)

Mismo entorno que la parte A, como `admin_recoleta`. Los pedidos se crearon por API (ver H-B1).

| # | Qué | Resultado |
|---|---|---|
| B5 | Costo de envío: $ 1.500 cargado en el editor del bot; un DELIVERY y un RETIRAR del Truffle Burger ($ 21.000) | ✅ DELIVERY = $ 22.500 y RETIRAR = $ 21.000. La línea "Envío $ 1.500" aparece en el detalle del pedido, en la tarjeta del mostrador y en la comanda |
| B6 | Promo vigente: Papas Rústicas $ 4.500 con promo a $ 3.000 todo el día | ✅ 2 unidades cobradas $ 6.000, con el precio congelado en el ítem; la lista de productos marca "Promo". ⚠️ La promo no se pudo guardar desde la interfaz la primera vez (H-B2); se cargó por API |
| B7 | Producto simple (sin receta): "Agua mineral 500 ml" creado desde el panel | ✅ Queda "Sin receta" y disponible; un pedido de 5 se cobra y el stock de ingredientes no cambia |
| B8 | Cancelar un pedido LISTO como admin (desde el mostrador) | ✅ La confirmación avisa que el stock no vuelve, y no vuelve. Contraprueba: cancelar un PENDIENTE sí devuelve el stock de la receta |
| B9 | Duración de reserva por local: 60 min en Configuración; reservas de 8 personas | ✅ Dos a las 21:00 ocupan las mesas de 8; una a las 22:00 reutiliza la mesa 12 (libre por la duración de 60 min); una a las 21:30 junta las mesas 9 + 10. El panel muestra "hasta 10:00 p. m.". Se volvió la duración a 120 al terminar |

### Hallazgos

| # | Severidad | Qué pasa | Dónde |
|---|---|---|---|
| H-B1 | **Alta (demo) — resuelto con "Nuevo pedido"** (ver la sección de abajo) | No hay forma de cargar un pedido desde el panel (ni en Pedidos ni en Mostrador): solo entran por el bot o por API. Sin clave de OpenAI, en la demo no se puede crear un pedido desde la interfaz. La landing dice "Pedidos del salón o para llevar, con la comanda impresa desde el panel", que da a entender que sí | Panel (falta la pantalla), `components/landing/features.tsx` |
| H-B2 | **Alta — corregido** | `DialogContent` no limitaba la altura: un producto con receta larga (6 ingredientes) o con la promo activada da un diálogo más alto que la ventana, centrado y sin scroll. El nombre y el botón "Guardar cambios" quedan fuera de pantalla; al intentar clic, cae en el fondo y el diálogo se cierra **sin guardar ni avisar**. **Fix:** `max-h-[calc(100dvh-2rem)] overflow-y-auto` en el componente base (vale para todos los diálogos) | `components/ui/dialog.tsx` |
| H-B3 | Media — corregido | En modo oscuro, un checkbox tildado no muestra la tilde: `dark:bg-input/30` le ganaba a `data-[state=checked]:bg-primary` y la tilde casi negra quedaba sobre fondo oscuro (se vio en "Medios de pago aceptados" del bot). **Fix:** `dark:data-[state=checked]:bg-primary`, como en shadcn | `components/ui/checkbox.tsx` |

Los fixes de H-A5, H-B2 y H-B3 se verificaron en el navegador en la parte C (front reconstruido).

## Pruebas manuales en Chrome — 2 de diciembre de 2026 (partes C y D: cuentas, roles y visual)

Stack recreado desde cero (Docker se había cerrado y la base en tmpfs se perdió): backend y
front de la rama `integracion-adr017`, que contiene `main`. Los cuatro locales por rubro y sus
usuarios se volvieron a crear por la API de superadmin, con los datos de `docs/USUARIOS-PRUEBA.md`.

| # | Qué | Resultado |
|---|---|---|
| Fixes | H-B2 (diálogo), H-B3 (checkbox), H-A5 (comanda) en el front reconstruido | ✅ El diálogo de Bacon Premium (6 ingredientes + promo) entra en la ventana y scrollea por dentro; la promo se guardó desde la interfaz y la receta quedó intacta. Los checkboxes tildados se ven dorados en oscuro. La comanda dice "Dirección: …" |
| Menú | Productos sin categoría (ADR-018 / H-A1) | ✅ `GET /api/menu/{tel}` de los tres locales del seed devuelve sus productos en "Otros" |
| C10 | Roles: `mostrador_cafe` y `cocina_cafe` | ✅ El mostrador entra a `/mostrador` (el café no tiene columna "En camino" por su plantilla de rubro); si intenta `/admin/productos` o `/cocina`, vuelve a `/mostrador`. Por API, productos y superadmin → 403 para los dos roles |
| C11 | Alta con email desde superadmin | ✅ Al crear 4 locales y 12 usuarios salió un mail por cada uno ("Bienvenidos a Platto, …" y "Tu cuenta en Platto está lista"). El mail no incluye la contraseña |
| C12 | Recuperar contraseña (`admin_cafe`) | ✅ `/recuperar` responde con un mensaje neutro (no revela si el email existe); el enlace del log lleva a `/restablecer`; con la nueva contraseña entra y con la vieja da 401; reusar el enlace da 400 ("no es válido o ya venció"). Después se volvió a la contraseña documentada |
| D13 | Landing en celular (375 px) | ✅ Sin scroll horizontal; hero, editor del bot y carruseles de rubros y planes se acomodan. "Reducir movimiento" lo cubre `e2e/a11y.spec.ts` (no se volvió a correr) |
| D14 | Panel en modo oscuro | ✅ Recorrido en todas las pruebas de A a C sin problemas de contraste fuera de H-B3 |

**Nota de entorno:** los mails de bienvenida y de recuperación apuntan a `http://localhost:3000`
porque este stack no configura la URL del front; en el deploy tiene que apuntar al dominio real.

## Pruebas manuales en Chrome — 2 de diciembre de 2026 ("Nuevo pedido" desde el panel)

Rama `claude/agitated-cannon-a0dba3`. Backend `dioburger_e2e` reconstruido con el arreglo de
"Otros". Front de la rama con `next dev --webpack -p 3198`; como el backend solo acepta CORS desde
3197 y 3000, las llamadas pasan por un proxy local (:8090 → :8080) que reescribe el `Origin`.
Mostrador y admin en `localhost:3198`, cocina en `127.0.0.1:3198` (otra sesión). Local: Dio
Gourmet Recoleta (Bacon Premium con promo todo el día: $15.000 en vez de $17.000).

| # | Qué | Resultado |
|---|---|---|
| N1 | `/mostrador` como `mostrador_recoleta`: Bacon Premium (promo) + Avocado Burger con Queso Cheddar Añejo y Huevo de Campo, para retirar, efectivo, con nombre y sin teléfono | ✅ Total estimado $36.700, igual al que calculó el servidor (aviso "Pedido #3 cargado · $ 36.700"). Entra solo en cocina ("Nuevos") y en el mostrador ("En cocina"), con los extras. Comanda: precio de promo, extras con precio unitario, total y pago; sin línea de teléfono (el de relleno no se imprime) |
| N2 | Editor del bot como `admin_recoleta`: costo de envío $2.500 | ✅ Se guarda ("Personalización guardada") |
| N3 | `/admin/pedidos` → "Nuevo pedido": 2× Bacon Premium + Truffle Burger con Salsa Trufada, delivery, transferencia, con nombre y teléfono | ✅ Sin dirección no deja confirmar. El estimado muestra $53.500 en productos + $2.500 de envío = $56.000, igual al del servidor. Aparece en la tabla de Pedidos y en cocina sin recargar; la comanda trae teléfono, dirección, envío $2.500 y pago por transferencia |
| N4 | Modo claro y oscuro; ventana de 1568×772 | ✅ Después de los arreglos de abajo, el diálogo entra en la ventana con el total y "Confirmar pedido" siempre a la vista. No pude probar ancho de celular (la ventana de Chrome no se achicó) |

### Hallazgos (todos corregidos en la rama salvo que diga otra cosa)

| # | Severidad | Qué pasa | Dónde |
|---|---|---|---|
| H-N1 | Media — corregido | Con 12 extras por hamburguesa la lista de cada línea estiraba el formulario y el botón "Confirmar pedido" quedaba fuera de la ventana. **Fix:** pie fijo con total y botones; los extras de cada línea se pliegan (se abre solo el del producto recién agregado y, cerrado, muestra cuáles van) | `nuevo-pedido-dialog.tsx` |
| H-N2 | Media — corregido | El error "Cargá la dirección de entrega" quedaba abajo del área con scroll, sin verse, y seguía mostrándose después de escribir la dirección. **Fix:** el error va en el pie, el foco salta a la dirección y el error se borra al editar | `nuevo-pedido-dialog.tsx` |
| H-N3 | Media — corregido (mismo fix que H-B3) | En modo oscuro un checkbox marcado casi no se distinguía de uno sin marcar: `dark:bg-input/30` le ganaba a `data-[state=checked]:bg-primary`. Afectaba a todos los checkbox del panel (también a los medios de pago del editor del bot y a extras por producto) | `components/ui/checkbox.tsx` |
| H-N4 | Baja — corregido | La etiqueta "promo" en dorado (`text-primary`) sobre fondo claro tenía poco contraste. Ahora usa `text-brand-ink` | `nuevo-pedido-dialog.tsx` |
| H-N5 | Baja — corregido en la integración | Confirma H-A5 (resuelto con "Dirección:"): con costo de envío, la comanda tiene dos renglones "Envío" (la dirección y el monto) | `TicketComanda` |
| H-N6 | Baja — corregido | MOSTRADOR no puede leer el costo de envío (`/api/local/mi-local/bot` es solo ADMIN), así que su estimado dice "+ envío (lo suma el servidor)". **Fix:** `GET /api/menu/{tel}` trae `costoEnvio` y el diálogo lo usa para todos los roles | `MenuCompletoDTO` |
| — | Nota | En `next dev` el diálogo se cerró una vez solo: fue una recarga completa de HMR al compilar `/cocina` en otra pestaña. No pasa con `next start` | — |

## Bot con OpenAI real (`gpt-6-luna`) y fixes de hallazgos abiertos

Stack local con clave de OpenAI (solo en el override de Docker, fuera del repo) y
`OPENAI_MODEL=gpt-6-luna`.

| Qué | Resultado |
|---|---|
| `gpt-6-luna` en chat.completions | ❌ al principio: 400 *"Function tools with reasoning_effort are not supported"*. **Fix:** nueva propiedad `app.openai.reasoning-effort` (`OPENAI_REASONING_EFFORT`), que se manda solo si tiene valor; con `none` el modelo acepta las tools |
| Simulador del bot (admin_recoleta) | ✅ "¿Qué hamburguesas tienen?" → llama a `consultar_disponibilidad` y responde con los 5 productos, precios y la promo de Bacon Premium (~4 s) |
| Respuesta duplicada | ❌ En el simulador (Chrome), "Quiero hacer un pedido para delivery" salía dos veces en el mismo globo, la segunda apenas reformulada. Con `gpt-4.1-mini` no pasa: es de `gpt-6-luna` con `reasoning_effort: none`. **Fix:** `OpenAiClient.sinRespuestaRepetida` se queda con la última versión cuando el texto vuelve a arrancar igual y mide parecido (tests en `OpenAiClientRepeticionTest`). ✅ Verificado de nuevo en Chrome: una sola respuesta |
| Nuevo pedido como MOSTRADOR (Chrome, front del worktree en :3199) | ✅ Avocado Burger + Delivery → "$ 19.000 en productos + $ 2.500 de envío", total $ 21.500 (antes decía "lo suma el servidor"). Se canceló sin crear el pedido |
| H-A3 | ✅ `GET /api/no-existe` con sesión → 404; `DELETE /api/auth/login` → 405 |
| H-N6 | ✅ `GET /api/menu/+5491198765432` trae `costoEnvio: 2500` |

## Pedido completo por WhatsApp con `gpt-6-luna`, envío en Básico e inbox

Webhook de WhatsApp simulado contra el stack local (`DRY_RUN_META_SEND=true`), local Recoleta.

| Qué | Resultado |
|---|---|
| "hola, quiero pedir para delivery" | ✅ El bot pide productos, dirección y medio de pago (~16 s por el buffer de mensajes) |
| "2 Bacon Premium, una con huevo de campo, Av. Callao 1234 piso 3, efectivo" | ✅ Resume y calcula bien: 2 × $15.000 (promo) + $1.200 + $2.500 de envío = $33.700, y pide confirmación |
| "sí, confirmalo" | ✅ Crea el pedido #11. En Chrome (`/admin/pedidos`): "Por WhatsApp", Delivery, dirección, los dos ítems (uno con "+ Huevo de Campo"), Envío $2.500, Total $33.700 |
| Pasarlo a "En preparación" y preguntar "¿cómo va mi pedido?" | ✅ "Tu pedido está En preparación." (el nombre que ve el local, no la fase técnica) |
| Costo de envío en plan Básico (admin_centro, Chrome) | ✅ Con Delivery prendido aparece la sección "Envío" en Configuración; "1.800,50" se guarda con su botón y la API devuelve `costoEnvio: 1800.5` con el resto de la personalización intacto |
| H-A4 (Chrome) | ✅ Conversación tomada y con la ventana vencida: el campo dice "Esperá a que el cliente vuelva a escribir" |
| Suite `sin-backend` sobre todo unido | ✅ 210/210 |

## Navegación horizontal y logo nuevo

El panel dejó el sidebar vertical: cinco secciones en una barra superior (Inicio, Pedidos, Menú,
Salón, Negocio) y las pantallas de cada una como subtabs. Logo nuevo: plato con cubiertos y cola
de globo de chat.

| Qué | Resultado |
|---|---|
| Escritorio (Chrome, 1920 px) | ✅ Barra con las 5 secciones, subtabs de la sección activa, cuenta y plan a la derecha. Tooltip al pasar el mouse por "Pedidos": "Pedidos, chats con clientes, cocina y mostrador." |
| Tablet (820 px, navegador integrado) | ✅ Misma barra, más compacta; la cuenta se reduce al avatar |
| Celular (375 px) | ✅ Barra inferior fija con las 5 secciones, subtabs deslizables con la pantalla activa centrada, zonas táctiles de 44 y 56 px, sin desborde horizontal |
| Accesibilidad (axe) | ✅ Dos reglas fallaban y se corrigieron: el `aria-label` del logo no coincidía con su texto, y la hoja de contenido no recibía foco de teclado |
| Suite `sin-backend` | ✅ 210/210 |


## Salón: pantalla de mozo (ADR-019)

Rol nuevo `ROLE_MOZO` y pantalla `/mozo`, pensada para el celular. Cada envío a cocina es una
comanda (un pedido con modalidad `SALON` atado a la mesa); la cuenta de la mesa es la suma de
sus comandas abiertas. Probado con el stack local (backend reconstruido, migración V23 aplicada)
y el usuario `mozo_recoleta`, creado por la API de superadmin porque la base ya tenía datos.

| Qué | Resultado |
|---|---|
| Login como `mozo_recoleta` (navegador integrado, 375 px) | ✅ Aterriza en `/mozo`: 13 mesas libres, "en vivo". `GET /api/admin/mesas` con su token → 403 |
| Abrir la mesa 5 | ✅ Pide "¿Cuántos son?" (3), menú con precios y la promo de Bacon Premium. 2 Bacon + 1 Papas → "Revisar comanda · $ 34.500" |
| Revisar y enviar | ✅ Extra "Huevo de Campo" y nota "sin cebolla" → comanda #12, total $ 36.900 (2 × ($15.000 promo + $1.200) + $4.500), mesa "Ocupada" |
| Cocina (Chrome, `cocina_recoleta`) | ✅ La #12 entra en "Nuevos" sin recargar, con "Mesa 5", el extra y la nota. Empezar → Marcar listo |
| Aviso al mozo | ✅ Sin recargar: la comanda pasa a "Listo" con borde dorado, aviso "Mesa 5: hay una comanda lista para llevar" y botón "Ya la llevé a la mesa" → "Entregado" |
| Pedir la cuenta | ✅ La mesa pasa a "Pidió la cuenta" y "Cobrar" queda como acción principal |
| Cobrar | ✅ Transferencia + 10 % de propina: "A cobrar $ 40.590 (con $ 3.690 de propina)" → "Mesa 5 cobrada · $ 40.590", la mesa vuelve a "Libre" |
| Cambiar de mesa | ✅ Mesa 3 con la comanda #13 ($ 15.000) → "Cambiar de mesa" → mesa 8: la cuenta aparece en la 8 y la 3 queda libre. La mesa 8 quedó ocupada en la base local como dato de demo |
| Admin | ✅ Subtab "Mozo ↗" en Salón; desde `/mozo` el admin tiene el botón para volver al panel |

Ajustes que salieron de la prueba a mano:

- Los avisos tapaban la barra de acciones de la mesa: en `/mozo` ahora salen arriba.
- Bacon Premium tiene 11 extras y empujaban la nota fuera de la pantalla: en la revisión los
  extras van plegados ("Extras · tocá para agregar") y la nota queda primero.
- En cocina y mostrador la comanda mostraba "Cliente de mostrador" (el cliente genérico): una
  comanda del salón ahora se identifica solo por "Mesa N".

Automático: `front/e2e/mozo.spec.ts` (API simulada, 390 px): flujo completo, cambio de mesa,
axe en claro y oscuro y la lógica pura de `lib/salon/comanda.ts`. Backend:
`SalonServiceIntegrationTest` (15) y `SalonSeguridadTest` (6).

Queda para después (ver ADR-019): dividir la cuenta, unir mesas, ingreso con PIN, mapa del
salón, propina en reportes y modo sin conexión. No se corrió la suite completa
del backend ni el proyecto `con-backend`.

## Tanda 1–7: uso, Mercado Pago, caja, mozo v2, mapa y sin conexión (ADR-020 a ADR-024)

Cinco ramas hechas en paralelo y unidas en `claude/integracion-pedidos`. Migraciones V24–V28
aplicadas en la base local sin errores.

**Automático**

| Qué | Resultado |
| --- | --- |
| Backend, suite completa (1372 tests) | 1370 pasan. Los 2 que fallan son de `EmailsP1IntegrationTest` y fallan igual en el commit anterior a esta tanda (`b3b6161`): no los causó la unión. |
| Front, `sin-backend` (323 tests) | 323 pasan. |
| `tsc --noEmit` y `eslint` | Sin errores. |

**A mano** (admin en Chrome, mozo en 375 px, contra el backend real con `admin_recoleta` y `mozo_recoleta`)

| Flujo | Resultado |
| --- | --- |
| Caja: abrir con $10.000 | OK. Tiles de efectivo esperado, ventas, propinas y movimientos. |
| Personal: definir PIN del mozo | OK. Queda "Con PIN", con "Cambiar PIN" y "Quitar PIN". |
| Mesas → Mapa: ubicar 8 mesas con clic, mover una con la flecha, guardar | OK. Las no ubicadas quedan en "Sin ubicar". |
| Mozo: alternar Lista / Mapa | OK. El mapa muestra las mesas ubicadas y debajo las que faltan. |
| "Cambiar de mozo" en un celular sin vincular | OK. Explica que alguien tiene que entrar una vez con usuario y contraseña. |
| Ingreso con PIN: uno incorrecto y después el bueno | OK. "PIN incorrecto. Probá de nuevo." y después entra al salón. |
| Mesa 2: comanda #14 ($23.500) | OK. Con "Anular" mientras está pendiente. |
| Unir la mesa 8 a la 2 | OK. La confirmación muestra el total ($38.500) y los 4 comensales; la 8 queda libre. |
| Anular la comanda #13 | OK. El total baja a $23.500. |
| Cobrar dividido en 2 partes iguales (efectivo + débito) con 10 % de propina | OK. $25.850; la mesa queda libre. |
| Caja después del cobro dividido | Efectivo esperado $21.750 (10.000 + 11.750). Ver arreglo 2. |
| Reportes → Propinas | OK. $2.350 de `mozo_recoleta` y la cuenta vieja como "Sin registrar". |
| Uso del canal (diciembre) | OK. 1 conversación, 4 mensajes, 1 pedido del bot por $33.700, 10 % de pedidos por el bot. |
| Configuración → Mercado Pago | La sección carga. Por API: conectar con un token inventado devuelve solo los últimos 4, el webhook responde 200 sin sesión y desconectar limpia todo. |
| Sin conexión (backend apagado): ver mesas y menú guardados, mandar una comanda | OK. Aviso naranja con la hora de los datos; la comanda queda "sin enviar". |
| Volver la conexión | OK. La comanda sale sola una vez ("Comanda guardada de la mesa 1 enviada a cocina"). |

**Arreglos hechos al unir y probar**

1. La caja contaba una cuenta dividida entera en el medio del pago más grande: ahora lee
   `pagos_mesa` y pasa cada parte a su medio (test `cuentaDivididaSeReparteEntreMedios`).
2. La lista "Ventas por medio de pago" ocultaba un medio que solo tenía partes de cuentas
   divididas: ahora lo muestra como "parte de cuentas divididas".
3. La caja suma Mercado Pago como sexto medio de pago.
4. "Cambiar de mozo" terminaba en `/login` en vez del teclado de PIN: la sesión se cierra ahora
   al llegar a `/login/pin`.
5. La cuenta de la mesa deshabilita cobrar, pedir cuenta, entregar y mover cuando no hay conexión.
6. Tablas con scroll de Uso y Propinas alcanzables con teclado (axe).
7. Mes del selector de Uso: "Diciembre de 2026" (antes "Diciembre De 2026").
8. En el mapa, la mesa con comanda sin enviar encimaba los textos: etiquetas compactas.
   Corregido después de la prueba a mano; no se volvió a mirar en pantalla.

**No probado**

- Mercado Pago de punta a punta (crear el link y recibir el pago): necesita credenciales de una
  cuenta de prueba y una URL pública para el webhook (`APP_PUBLIC_BASE_URL`).
- El bloqueo del PIN al quinto intento y el rechazo del servidor a una comanda encolada: solo
  por test automático.
- Caja desde el mostrador, cierre con arqueo e historial; uso en superadmin: solo por test
  automático.
- Proyecto E2E `con-backend`.

**Datos que quedaron en la base local:** caja de Recoleta abierta, mesa 1 de Recoleta ocupada
(comanda #15), mapa con 8 mesas ubicadas y PIN definido para `mozo_recoleta`.

---

## Tanda 8–10 y pendientes menores (ADR-025, 2026-12-03)

Seis agentes en paralelo (espera del bot, tests de emails, mesas de demo en el mapa, bloqueo del
PIN, Mercado Pago en el alta manual, specs `con-backend`), unidos en `claude/integracion-pedidos`
sin conflictos. Los agentes no corrieron nada: todo se ejecutó después de unir.

**Automático**

| Qué | Resultado |
|---|---|
| Backend, suite completa | 1400/1400 (incluye los dos de `EmailsP1IntegrationTest` que fallaban). Después de los últimos cambios del bot se repitieron solo los tests de pedidos y del bot: en verde |
| Front `sin-backend` | 348/348 (327 + los 21 de `admin-bot` y `admin-inbox`, que pasaron a este proyecto) |
| Front `con-backend` (backend real, build de producción en 3199) | 76 pasan, 1 inestable (`cocina-mostrador`, a11y del mostrador: falló el login por tiempo y pasó al reintentar). Los 21 que fallaron eran `admin-bot` y `admin-inbox`, que simulan la API: se movieron a `sin-backend` y ahí pasan. No se volvió a correr `con-backend` después de moverlos |
| `tsc` y `eslint` | Sin errores |

Comando de `con-backend` cuando el 3000 está ocupado: `CI=1 E2E_PORT=3199 npx playwright test
--project=con-backend` (el puerto tiene que estar en `CORS_ALLOWED_ORIGINS`).

**Bot con el modelo real** (`gpt-6-luna`, webhook de WhatsApp simulado, Recoleta)

| Qué | Resultado |
|---|---|
| Horarios y ubicación | ✅ "Hoy abrimos hasta la 01:00. Estamos en Av. Callao 2000" |
| Reserva para 4, mañana 21:00 | ✅ Pide confirmar la fecha y la crea (CONFIRMADA en la base) |
| Pedido para retirar en efectivo | ✅ Lo crea por $21.000 |
| "Agregale otra" | ❌ → ✅ Creaba un segundo pedido. Ahora modifica el mismo: 2 unidades, $42.000 |
| "Cancelame el pedido" | ❌ → ✅ Primero derivaba a una persona (no tenía el id); después fallaba por la anticipación de 30 minutos. Ahora cancela el pedido recién hecho |
| "Sí, confirmo" con el pedido ya creado | ❌ → ✅ Creaba un duplicado. Ahora responde "tu pedido ya estaba tomado" y queda uno solo |
| "¿Tienen pizza de ananá?" | ✅ Dice que no está en el menú y ofrece las opciones |
| "Quiero hablar con una persona" | ✅ Deriva: la conversación queda en HUMANO y el bot deja de responder |
| Tiempo por respuesta | ✅ 6–7 s (antes 16–17 s). La primera después de reiniciar el backend tardó 10–15 s |

**A mano**

| Qué | Resultado |
|---|---|
| Editor del bot (Chrome, admin_recoleta) | ❌ → ✅ Después de guardar una vez, editar no volvía a habilitar "Guardar cambios". Corregido: tres guardados seguidos sin recargar |
| "Nuevo pedido" sin Mercado Pago (Chrome) | ✅ La opción no aparece |
| "Nuevo pedido" con Mercado Pago conectado con un token inventado (Chrome) | ✅ Aparece "Mercado Pago (link de pago)". Al confirmar: pedido #49 creado, etiqueta "Pago: Mercado Pago · Pendiente", aviso "No se pudo generar el link de pago" y botón "Reintentar link de pago" |
| Bloqueo del PIN (API) | ✅ Cuatro 401 y al quinto intento 429 con `Retry-After: 600` y el mensaje "en este dispositivo"; el login con usuario y contraseña sigue andando y devuelve `dispositivo` |
| Mesas de demo en el mapa (base local) | ✅ V29 ubicó Centro (4/4) y Palermo (8/8) y no tocó Recoleta, que ya tenía 8 mesas ubicadas a mano |

**En Chrome, después de subir** (mozo de Palermo en `localhost:3199`, admin de Recoleta en
`127.0.0.1:3199`)

| Qué | Resultado |
|---|---|
| Mapa de demo en la pantalla del mozo | ✅ Palermo arranca con el mapa armado: mesas 4–6 cuadradas, 7 y 8 rectangulares, 1–3 redondas. El filtro "Vereda" deja solo 1, 2 y 3. Las filas vacías entre grupos se ven altas en pantalla ancha (cada fila mide una mesa) |
| Mesa con comanda sin enviar en el mapa | ✅ Con el backend apagado, la comanda de la mesa 5 queda en cola: celda con borde punteado, ícono con "1", "sin enviar", 2 comensales y $ 9.000, sin textos encimados. Al prender el backend sale sola y la mesa pasa a Ocupada. Después se anuló y la mesa quedó libre |
| PIN desde un dispositivo vinculado | ✅ "Cambiar de mozo" lleva al teclado y el dispositivo guarda su token. Cuatro intentos dan "PIN incorrecto"; el quinto, "Demasiados intentos con PIN en este dispositivo. Esperá 10 minutos o entrá con usuario y contraseña". Al mismo tiempo, un intento desde otro origen contra Palermo sigue recibiendo 401 (no quedó bloqueado) |
| Derivación del bot en el inbox | ✅ La conversación de "¿tienen pizza de ananá?" aparece "Atendida por una persona", con el aviso "El bot derivó esta conversación…", la nota del sistema y los botones "Tomar conversación" y "Devolver al bot" |

**No probado**

- Mercado Pago con credenciales de prueba reales: el link generado, copiarlo y el webhook.
- El freno global del PIN por local: solo por test automático.

**Datos que quedaron en la base local:** conversaciones de prueba de `Ana Prueba` (dos en
HUMANO), una reserva para el 4 de diciembre a las 21:00, pedidos de prueba cancelados y el
pedido #47 cancelado por el bot. Mercado Pago de Recoleta quedó desconectado.
