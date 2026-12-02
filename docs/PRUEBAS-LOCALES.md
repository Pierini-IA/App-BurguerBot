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
| H-A2 | Media | Sin clave de OpenAI, el simulador muestra al admin el mismo texto genérico que ve un cliente ("Estamos con un problema técnico…") y consume una prueba del día. Convendría decirle al admin que falta la clave de IA | Simulación del bot |
| H-A3 | Baja | Una ruta inexistente de la API (`GET /api/no-existe`) responde **500** en vez de 404 | `GlobalExceptionHandler` |
| H-A4 | Baja | Con la ventana de 24 h vencida, el placeholder del campo dice "Tomá la conversación para responder" aunque ya está tomada (el texto de ayuda de abajo sí explica la ventana) | Inbox, campo de respuesta |
| H-A5 | Baja | En la comanda, la dirección se rotula "Envío:"; cuando el local tenga costo de envío, la comanda va a tener dos renglones "Envío" (dirección y monto) | `TicketComanda` |
| H-A6 | Baja | `GET/PUT /api/local/mi-local/bot` responden 200 en plan Básico (la simulación sí da 402). El bot no corre igual, pero se puede guardar una personalización sin tener la feature | `BotPersonalizacionController` |
| H-A7 | Baja | El mensaje del 402 dice "Actualiza al plan…" (sin voseo) | Mensaje de `FeatureNotAvailableException` |
| — | Nota | El login tarda unos 6 s en este entorno (stack local con poca RAM) | — |

## Pruebas manuales en Chrome — 2 de diciembre de 2026 (parte C: "Nuevo pedido" desde el panel)

Rama `claude/agitated-cannon-a0dba3`. Backend `dioburger_e2e` reconstruido con el arreglo de
"Otros". Front de la rama con `next dev --webpack -p 3198`; como el backend solo acepta CORS desde
3197 y 3000, las llamadas pasan por un proxy local (:8090 → :8080) que reescribe el `Origin`.
Mostrador y admin en `localhost:3198`, cocina en `127.0.0.1:3198` (otra sesión). Local: Dio
Gourmet Recoleta (Bacon Premium con promo todo el día: $15.000 en vez de $17.000).

| # | Qué | Resultado |
|---|---|---|
| C1 | `/mostrador` como `mostrador_recoleta`: Bacon Premium (promo) + Avocado Burger con Queso Cheddar Añejo y Huevo de Campo, para retirar, efectivo, con nombre y sin teléfono | ✅ Total estimado $36.700, igual al que calculó el servidor (aviso "Pedido #3 cargado · $ 36.700"). Entra solo en cocina ("Nuevos") y en el mostrador ("En cocina"), con los extras. Comanda: precio de promo, extras con precio unitario, total y pago; sin línea de teléfono (el de relleno no se imprime) |
| C2 | Editor del bot como `admin_recoleta`: costo de envío $2.500 | ✅ Se guarda ("Personalización guardada") |
| C3 | `/admin/pedidos` → "Nuevo pedido": 2× Bacon Premium + Truffle Burger con Salsa Trufada, delivery, transferencia, con nombre y teléfono | ✅ Sin dirección no deja confirmar. El estimado muestra $53.500 en productos + $2.500 de envío = $56.000, igual al del servidor. Aparece en la tabla de Pedidos y en cocina sin recargar; la comanda trae teléfono, dirección, envío $2.500 y pago por transferencia |
| C4 | Modo claro y oscuro; ventana de 1568×772 | ✅ Después de los arreglos de abajo, el diálogo entra en la ventana con el total y "Confirmar pedido" siempre a la vista. No pude probar ancho de celular (la ventana de Chrome no se achicó) |

### Hallazgos (todos corregidos en la rama salvo que diga otra cosa)

| # | Severidad | Qué pasa | Dónde |
|---|---|---|---|
| H-C1 | Media — corregido | Con 12 extras por hamburguesa la lista de cada línea estiraba el formulario y el botón "Confirmar pedido" quedaba fuera de la ventana. **Fix:** pie fijo con total y botones; los extras de cada línea se pliegan (se abre solo el del producto recién agregado y, cerrado, muestra cuáles van) | `nuevo-pedido-dialog.tsx` |
| H-C2 | Media — corregido | El error "Cargá la dirección de entrega" quedaba abajo del área con scroll, sin verse, y seguía mostrándose después de escribir la dirección. **Fix:** el error va en el pie, el foco salta a la dirección y el error se borra al editar | `nuevo-pedido-dialog.tsx` |
| H-C3 | Media — corregido | En modo oscuro un checkbox marcado casi no se distinguía de uno sin marcar: `dark:bg-input/30` le ganaba a `data-[state=checked]:bg-primary`. Afectaba a todos los checkbox del panel (también a los medios de pago del editor del bot y a extras por producto) | `components/ui/checkbox.tsx` |
| H-C4 | Baja — corregido | La etiqueta "promo" en dorado (`text-primary`) sobre fondo claro tenía poco contraste. Ahora usa `text-brand-ink` | `nuevo-pedido-dialog.tsx` |
| H-C5 | Baja | Confirma H-A5: con costo de envío, la comanda tiene dos renglones "Envío" (la dirección y el monto) | `TicketComanda` |
| H-C6 | Baja (pendiente) | MOSTRADOR no puede leer el costo de envío (`/api/local/mi-local/bot` es solo ADMIN), así que su estimado dice "+ envío (lo suma el servidor)". Para mostrarlo habría que sumar `costoEnvio` al menú público | `MenuCompletoDTO` |
| — | Nota | En `next dev` el diálogo se cerró una vez solo: fue una recarga completa de HMR al compilar `/cocina` en otra pestaña. No pasa con `next start` | — |
