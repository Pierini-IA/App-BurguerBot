# Platto multi-rubro y estados de pedido editables

Análisis de producto (2 de diciembre de 2026). Base: ADR-001 a ADR-016 (`docs/DECISIONS.md`),
`docs/DEMO-DEFENSA.md`, el modelo de `backend/src/main/java/com/dioburger/model/`, los servicios
de pedidos/stock/promos, las tools del bot y los tableros del front. **No cambia código**: es
insumo para decidir. Las referencias a archivos son relativas a `backend/src/main/java/com/dioburger/`
salvo que digan `front/` o `db/migration/`.

**Índice**

1. [Resumen ejecutivo](#1-resumen-ejecutivo)
2. [Modelo actual y lo que asume](#2-modelo-actual-y-lo-que-asume)
3. [Mapa por rubro](#3-mapa-por-rubro)
4. [Ambigüedades y conflictos entre rubros](#4-ambigüedades-y-conflictos-entre-rubros)
5. [Estados de pedido editables por el admin](#5-estados-de-pedido-editables-por-el-admin)
6. [Otras capacidades "superbot"](#6-otras-capacidades-superbot)
7. [Seed de prueba por rubro](#7-seed-de-prueba-por-rubro)
8. [Preguntas para el dueño](#8-preguntas-para-el-dueño)

---

## 1. Resumen ejecutivo

- **Bien hoy:** pedido de productos "unidad con receta" (burger, pizza entera, empanada, sushi por pieza), retiro y delivery con costo fijo, stock por ingrediente con lock (ADR-008), tablero cocina/mostrador en tiempo real, bot en WhatsApp/Instagram/Messenger con toma humana (ADR-013/016), reservas por franja (ADR-012), promos por día y horario.
- **Mal o nada:** variantes y opciones (tamaño, sabores con máximo, mitad y mitad, punto de cocción como opción estructurada), venta por peso, consumo en salón con mesa y cuenta abierta, pedido programado (se valida pero **no se guarda**), encargos con seña, estados configurables, aviso al cliente por el canal.
- **Hallazgo crítico para la demo:** el bot **no ve los extras** (el prompt y `consultar_disponibilidad` solo listan id/nombre/precio), así que `extras_ids` de `crear_pedido` va a ciegas; y `modificar_pedido` ni siquiera acepta extras. Es un arreglo chico (S) y conviene hacerlo antes de la entrega.
- **Las 5 decisiones más importantes:**
  1. **Grupos de modificadores** en lugar de "extras planos": cada producto tiene grupos (Tamaño, Sabores, Punto, Leche…) con mínimo/máximo, obligatoriedad y precio por opción. Resuelve heladería, café, pizza mitad y mitad, sushi, cocción.
  2. **Estados por "fase" del sistema + nombres/colores/avisos editables por local**: el admin edita la *presentación y el comportamiento* (v1) y más adelante agrega sub-estados propios (v2), sin que reportes, stock y bot dejen de entender el pedido.
  3. **Modalidad SALÓN** (mesa/QR) y **cuenta abierta** como tercera modalidad, separada de las reservas.
  4. **Cantidad decimal y unidades de peso/volumen** (g, kg, ml) para vender y descontar por peso (helado, fiambre, café en grano, empanadas por docena como fracción).
  5. **Rubro = plantilla de configuración**, no código distinto: elegir "Heladería" precarga estados, preguntas del bot, grupos de modificadores de ejemplo y textos; todo sigue siendo editable.

---

## 2. Modelo actual y lo que asume

### 2.1 Entidades y campos

| Entidad / enum | Campos relevantes | Para qué sirve | Supuesto implícito "hamburguesería" |
|---|---|---|---|
| `Producto` (`model/entity/Producto.java`) | `nombre`, `precio`, `precioBase`, `precioPromocion` + `tienePromocion`, `horaInicioPromo`/`horaFinPromo`, `diasPromocion`, `tipoProducto`, `esExtra`, `permiteExtras`, `estaAgotado`, `categoria`, `recetas`, `extras` | Ítem vendible con precio único | **Un producto = una unidad con un precio**. Tamaños = productos distintos. Sin variantes, sin precio por peso |
| `TipoProducto` | `SIMPLE`, `CON_RECETA` | Distingue si descuenta stock | En la práctica "simple" = sin filas en `recetas` (ADR-015) |
| `Receta` | `producto`, `ingrediente`, `cantidadRequerida NUMERIC(10,2)` | Explosión de insumos | Receta **fija**: no varía por tamaño ni por opción elegida |
| `Ingrediente` | `stockActual`, `stockMinimo`, `unidadMedida` | Stock con lock (ADR-008) | Stock "de cocina por unidad" |
| `UnidadMedida` | `UNIDAD, FETA, HOJA, RODAJA, PORCION, PUNADO` | Etiqueta de la unidad | **No hay gramo, kilo, mililitro ni litro**: el vocabulario es de armar una burger |
| `Extra` + `ProductoExtra` | `precioAdicional`, `activo`, `categoria`; `es_obligatorio` en la relación | Adicionales que se suman | Extras **sumados y opcionales**: sin grupos, sin máximo, sin opciones a $0 obligatorias. `es_obligatorio` existe pero **no se valida** (ADR-007, abierta 5). Los extras **no descuentan stock** (abierta 6) |
| `Categoria` | `nombre`, `orden`, `activo` | Agrupa el menú | Sin franja horaria (desayuno/almuerzo), sin marca |
| `Pedido` | `modalidad`, `estado`, `medioPago`, `estadoPago`, `origenPedido`, `total`, `costoEnvio`, `direccionEnvio`, `horaPedido`, datos de repartidor | El pedido | Un pedido = una entrega inmediata. **Sin mesa, sin canal de origen** (solo `BOT`/`LOCAL`), **sin fecha/hora programada guardada**, sin seña, sin propina, sin descuento, sin observación general |
| `PedidoItem` / `PedidoItemExtra` | `cantidad Integer`, `precioProducto` congelado (V17), `observaciones ≤500`, extras | Línea del pedido | **Cantidad entera**: no se puede pedir "1/4 kg" ni "0,5" |
| `EstadoPedido` | `PENDIENTE, CONFIRMADO, EN_PREPARACION, LISTO, EN_CAMINO, ENTREGADO, CANCELADO` | Ciclo de vida | Flujo único de comida rápida (cocina → mostrador → reparto). `CONFIRMADO` sin uso (ADR-015) |
| `Modalidad` | `DELIVERY`, `RETIRAR` | Cómo se entrega | **No existe salón/mesa** |
| `MedioPago` / `EstadoPago` | 5 medios; `PENDIENTE/PAGADO/RECHAZADO` | Cómo paga | `estadoPago` **nunca cambia** (ningún `setEstadoPago` en el código): no hay seña ni pago online |
| `Cliente` | `nombre`, `telefono`, único por `(local, telefono)` (V17) | Quién pide | Cliente = teléfono (en IG/Messenger, el PSID/IGSID en el campo teléfono, ADR-016) |
| `Mesa` | `numero`, `capacidad`, `disponible` ("habilitada para reservar", ADR-012) | Reservas | **Mesas solo para reservas**: no se puede abrir una cuenta ni asociar un pedido a una mesa |
| `Reserva` | `horaReserva`, `numeroPersonas`, `mesas`, `estado`, `gastoTotal` (manual) | Reserva por franja | La reserva no se liga a pedidos; el gasto se carga a mano |
| `ConfiguracionLocal` | horarios de pedidos y reservas, `intervaloMinutosPedidos`, `maxPedidosPorIntervalo`, flags de modalidad, `personalizacion JSONB` (ADR-010), credenciales Meta, resúmenes | Configuración del local | **Un solo horario por día** (sin días, sin cortes de siesta, sin franjas de menú) |
| `Local` / `PlanSuscripcion` / `Feature` | plan BÁSICO/ESTÁNDAR/PREMIUM, `PlanFeatureMatrix` | Gating (ADR-006) | Un local = una marca |
| `Rol` | SUPERADMIN, ADMIN, COCINA, MOSTRADOR | Permisos | Sin mozo/cajero/barra/repartidor |

### 2.2 Hallazgos que pesan para multi-rubro (verificados en el código)

| # | Hallazgo | Dónde | Impacto |
|---|---|---|---|
| H1 | El bot **no ve los extras**: el menú del prompt imprime solo `[id] nombre - $precio`; `consultar_disponibilidad` llama a `MenuService.obtenerHamburguesasConStock`, que tampoco devuelve extras | `ai/PromptManagerService.capaContexto`, `service/MenuService` | `crear_pedido.extras_ids` se completa adivinando o no se usa. Ningún rubro con opciones funciona por el bot |
| H2 | `modificar_pedido` no tiene `extras_ids` en su esquema | `ai/BurgerToolsService.definicionModificarPedido` | Modificar por el bot **borra** los extras del pedido |
| H3 | `hora_pedido` se valida (`validarHorario`) pero al crear se guarda `horaPedido = LocalDateTime.now()` | `service/PedidoService.crearPedido` (líneas ~117 y ~156) | El "para las 21:30" se pierde; solo `modificarPedido` la guarda, y siempre con la fecha de hoy |
| H4 | `validarHorario` compara `hora < apertura || hora > cierre`: si el local cierra después de medianoche (bar, pizzería 19:00–01:00) **toda hora pedida falla** | `PedidoService.validarHorario` | Afecta bares, cervecerías, pizzerías, food trucks nocturnos. Reservas sí lo contemplan (ADR-012) |
| H5 | El pedido no guarda el canal (WhatsApp/IG/Messenger); los avisos "listo"/"en camino" salen por webhook a n8n (`urlWebhookNotificaciones`), un camino heredado | `service/WebhookNotificacionService`, `Pedido.origenPedido` | Hoy no hay forma de avisarle al cliente por el canal en el que pidió |
| H6 | Estados hardcodeados en ≥ 12 lugares | Back: `PedidoStateMachine`, `PedidoService.notificarCambioDeEstado`, `CocinaController` (lista de activos y endpoints `/iniciar`, `/listo`…), `ReportesService.ESTADOS_CON_INGRESO`, `mail/ResumenLocalService`. Front: `lib/pedidos/transiciones.ts`, `lib/cocina/reglas.ts`, `components/cocina/CocinaBoard.tsx` y `components/mostrador/MostradorBoard.tsx` (`COLUMNAS`), `components/pedidos/estado-pedido-badge.tsx`, `lib/pedidos/formato.ts`, `e2e/acciones-pedido.spec.ts`, `e2e/api-simulada.ts` | Cualquier estado editable obliga a que el front deje de espejar la tabla y la pida al backend |
| H7 | Textos y nombres de hamburguesería en el motor | `GeminiImageAnalysisService` ("WhatsApp de una hamburguesería"), `MenuService.obtenerHamburguesasConStock`, `GET /api/bot/hamburguesas-disponibles`, `BurgerToolsService` | El análisis de imágenes sesga a burgers; cosmético en el resto |
| H8 | `observaciones` del pedido (no del ítem) se recibe en `modificar_pedido` y se ignora ("Nota: se guardan en cada PedidoItem") | `PedidoService.modificarPedido` | "Tocar timbre 2B", "es para regalo" no tienen dónde ir |
| H9 | La columna `pedidos.estado` es `VARCHAR(20)` **sin CHECK** (`V1__init_schema.sql`) | `db/migration/V1` | Buena noticia: sumar estados no requiere tocar la columna |
| H10 | El seed (`config/DataInitializer`) no carga categorías, promos, personalización del bot, `es_obligatorio` ni stock mínimo | `resources/data/initial-data.json` | Para seeds por rubro hay que ampliarlo (S) |

---

## 3. Mapa por rubro

Leyenda de la última fila de cada rubro: **✅ hoy** (funciona sin trucos) · **🔧 forzando** (workaround con el modelo actual) · **❌ no se puede**.

### 3.1 Heladería

> "¿Me mandás un cuarto de dulce de leche granizado y chocolate?" · "Un kilo, 4 gustos: DDL, sambayón, frutilla al agua y menta granizada" · "¿Hay de pistacho hoy?"

| Aspecto | Detalle |
|---|---|
| Cómo pide | **Envase por peso** (¼, ½, 1 kg) con **N sabores según envase** (¼ = hasta 3, ½ = hasta 3–4, 1 kg = hasta 4–5), cucuruchos/vasitos por bocha, palitos/bombones por unidad. Delivery dominante, mucho de noche y en verano |
| Cocina/barra | Una sola estación (mostrador de helado). Armado rápido (2–5 min). Se arma por pedido, no por ítem |
| Stock | Por **sabor** (balde de ~5 kg/7 L); se agota un sabor, no el producto "¼ kg". Descuento real = gramos aproximados repartidos entre sabores |
| Precios | Por envase (precio fijo por ¼/½/1), sabores premium con recargo, cucurucho bañado extra. Promos "2 kg $X" en verano, "jueves 2x1" |
| Bot | Preguntar envase → sabores (validar máximo y que haya stock de cada uno) → toppings/salsas → modalidad. Ofrecer alternativas si un sabor se agotó. Normalizar jerga: "DDL", "granizado", "sambayón", "frutilla al agua" |
| Estado | ✅ Envases como productos simples (¼, ½, 1 kg). 🔧 Sabores como `Extra` a $0 asociados a cada envase (precio premium como extra con precio); el máximo de sabores va en las `notas` del bot (no se valida); "sin stock de pistacho" = desactivar el extra. ❌ Máximo de sabores validado, stock por sabor que se descuente, sabor premium que cambia el precio del envase según cuántos se elijan, venta por peso libre ("300 g") |

### 3.2 Hamburguesería

> "Dos dobles con cheddar, una sin cebolla, y papas con cheddar y panceta" · "¿El combo trae bebida?" · "Bien jugosa la mía"

| Aspecto | Detalle |
|---|---|
| Cómo pide | Unidades con extras (cheddar, bacon, huevo), "sin X", **simple/doble/triple** (variante), **combo** (burger + papas + bebida, con elección de bebida), punto de la carne (en algunas). Retiro y delivery |
| Cocina | Plancha + freidora + armado; el pedido sale cuando están todos los ítems |
| Stock | Por ingrediente (pan, medallón, cheddar): el modelo actual está hecho para esto |
| Precios | Por variante, combos, promos por franja (happy hour 18–20), extras sumados |
| Bot | Simple/doble, extras, aclaraciones "sin", combo con bebida elegida, papas tamaño |
| Estado | ✅ Productos con receta, extras sumados (vía panel), "sin cebolla" en observaciones, promos por horario. 🔧 Simple/doble/triple como productos separados; combo como producto con receta que incluye "Coca 500 ml" (la bebida no es elegible); punto de cocción en observaciones. ❌ Combo con elección (bebida a elegir), extras que descuentan stock (el bacon extra no baja el bacon), extras por el bot (H1) |

### 3.3 Pizzería

> "Una grande mitad muzza mitad napo y una docena de empanadas, 6 de carne y 6 de jamón y queso" · "¿La fugazzeta rellena viene en chica?" · "Dos porciones de muzza al paso"

| Aspecto | Detalle |
|---|---|
| Cómo pide | **Tamaño** (chica 4 porc., grande 8), **mitad y mitad**, masa (a la piedra, media masa), "con doble muzza", **empanadas por unidad/media docena/docena con mezcla de gustos**, porciones en salón |
| Cocina | Estación horno (pizzas) y estación empanadas; tiempos 15–25 min; pedidos grandes de viernes/sábado a la noche |
| Stock | Bollos de masa por tamaño, muzzarella por kg (granel), empanadas por unidad (producidas por tanda) |
| Precios | Por tamaño; mitad y mitad = **la más cara** (uso habitual en Argentina) o promedio; docena más barata que 12 unidades; promos "grande + faina" |
| Bot | Tamaño, gustos (y si es mitad y mitad), cantidad de empanadas por gusto y validar que sumen la docena, bebida, horario (viernes noche: avisar demora) |
| Estado | ✅ Pizza entera por tamaño (productos separados), empanadas por unidad con receta, extras de muzza. 🔧 Mitad y mitad: producto "Grande mitad y mitad" al precio de la más cara + gustos en observaciones (el stock descuenta lo genérico); docena como producto "Docena surtida" con gustos en observaciones (no descuenta por gusto). ❌ Mitad y mitad estructurada con stock y precio por regla, docena con composición validada, cierre después de medianoche para pedido programado (H4) |

### 3.4 Restaurante (salón)

> "Mesa 6: dos milanesas napolitanas con papas, una a punto y una bien cocida, un agua sin gas, y después vemos el postre" · "¿Me traés la cuenta?" · "¿Tienen menú del día?"

| Aspecto | Detalle |
|---|---|
| Cómo pide | **En salón por mesa, en rondas** (entrada, principal, postre), **cuenta abierta** que se cierra al pagar, **cursos/pasos** ("los principales cuando terminen la entrada"), punto de cocción, guarniciones a elegir, **menú del día** (entrada + principal + postre o bebida a precio fijo). Además retiro/delivery a mediodía |
| Cocina | Estaciones (parrilla, cocina caliente, fría/postres, barra), **pase** (el jefe junta los platos de la mesa), tiempos coordinados por mesa y por curso |
| Stock | Por ingrediente y por porción; platos del día que se agotan ("se terminó el vacío") |
| Precios | Carta, menú del día por franja (12–15), cubierto, propina sugerida, división de cuenta |
| Bot | En salón el bot casi no participa (pide el mozo); el bot sirve para **reservas**, retiro/delivery de mediodía y QR en mesa ("pedir desde la mesa"). Preguntas: punto, guarnición, para cuántos, mesa |
| Estado | ✅ Reservas (ADR-012), delivery/retiro con carta. 🔧 Pedido de salón como RETIRAR con "Mesa 6" en observaciones (no aparece la mesa en el tablero, cada ronda es un pedido suelto, el total de la mesa se suma a mano en `reserva.gastoTotal`); menú del día como producto con receta fija y elecciones en observaciones. ❌ Modalidad salón, cuenta abierta, rondas/cursos, pase, cubierto, propina, división de cuenta, guarnición como opción obligatoria |

### 3.5 Café / cafetería

> "Mesa 4, dos cafés con leche y medialunas" · "Un flat white grande con leche de almendras para llevar" · "¿Hasta qué hora está el desayuno?"

| Aspecto | Detalle |
|---|---|
| Cómo pide | **Tamaño** (jarrito, pocillo, doble / chico-mediano-grande), **modificadores de leche** (entera, descremada, almendras +$), azúcar/edulcorante, extra shot; **combos de desayuno/merienda por franja** ("café con leche + 2 medialunas" de 8 a 12); medialunas por unidad o docena; salón por mesa y take away |
| Cocina/barra | Barra (cafetera) + vitrina/cocina (tostados). Tiempos cortos (2–5 min); el café sale antes que el tostado |
| Stock | Café en grano por kg, leche por litro, medialunas por unidad (producción diaria por tanda) |
| Precios | Por tamaño, recargo por leche vegetal, **combos por franja horaria** (desayuno, merienda), happy hour de pastelería al cierre |
| Bot | Tamaño, leche, para llevar o en mesa, validar franja del combo. Pedido de retiro "lo paso a buscar en 10" (programado corto) |
| Estado | ✅ Productos simples, extras sumados (leche de almendras +$), promos por día y horario sobre un producto (combo desayuno con promo de 8 a 12). 🔧 Tamaños como productos separados; "leche descremada" a $0 como extra; mesa en observaciones. ❌ Modificador obligatorio (elegí leche), categorías visibles solo en una franja, descuento de café/leche por ml, salón con mesa, "en 10 minutos" guardado (H3) |

### 3.6 Rotisería / casa de comidas

> "¿Qué hay de minuta hoy?" · "Medio pollo con papas y una tarta de verdura" · "¿Me guardás 2 porciones de lasaña para las 13?"

| Aspecto | Detalle |
|---|---|
| Cómo pide | Platos del día (cambian a diario), **porciones** (½ pollo, 1 pollo), **por peso** (ensaladas, milanesas "por kilo" en algunos), empanadas, tartas enteras o porción. Mucho retiro al mediodía, pedido programado |
| Cocina | Producción por lote a la mañana; el pedido se **arma**, no se cocina. Pocas preparaciones a pedido (minutas) |
| Stock | **Por lote/porciones producidas** ("hice 20 porciones de lasaña"), no por ingrediente |
| Precios | Por porción o por kilo, menú del día, combos ("pollo + papas + gaseosa") |
| Bot | Qué hay hoy (menú variable), porciones, hora de retiro, avisar cuando se agota |
| Estado | ✅ Productos por unidad, `estaAgotado` manual, productos simples. 🔧 Stock por lote: ingrediente "Porción lasaña" con stock 20 y receta de 1 → descuenta y agota solo (funciona hoy, ADR-008 opción c); menú del día = activar/desactivar productos a diario. ❌ Por kilo, retiro programado guardado (H3), "medio pollo" como fracción del mismo producto (hoy: dos productos) |

### 3.7 Cervecería / bar

> "Dos pintas de IPA y una de Golden, y unas papas cheddar para la mesa 12" · "¿Hasta qué hora es el happy hour?" · "Pedimos otra ronda"

| Aspecto | Detalle |
|---|---|
| Cómo pide | **Salón con cuenta abierta y muchas rondas**, medidas (pinta, media pinta, jarra 1,5 L), **happy hour por franja** (2x1 de 18 a 21), picadas para compartir, tragos. Delivery de growlers/latas y comida |
| Cocina/barra | Barra (canillas, tragos) y cocina (finger food) como estaciones separadas: el mismo pedido se reparte |
| Stock | Barriles en litros (canilla), latas por unidad, insumos de tragos por ml |
| Precios | Por medida, **happy hour** (promo por franja, a veces 2x1), cover, propina |
| Bot | Reservas de mesa (grupos), consultas de canillas activas, delivery. En salón pide el mozo o el QR |
| Estado | ✅ Promos por horario (precio de promo, no 2x1), reservas. 🔧 Pinta/media/jarra como productos; litros de barril como ingrediente con `UNIDAD` = litro y receta 0,5 (la columna es `NUMERIC(10,2)`, funciona aunque la unidad se llame mal); mesa en observaciones. ❌ Cuenta abierta con rondas, 2x1 real, horario que cruza medianoche (H4), estaciones barra/cocina |

### 3.8 Panadería / pastelería

> "¿Tienen para el sábado una torta para 20?" · "Media docena de medialunas de manteca y 4 de grasa" · "Quiero una chocotorta con 'Feliz cumple Juli', ¿cuánto de seña?"

| Aspecto | Detalle |
|---|---|
| Cómo pide | Mostrador: **por unidad, docena o kilo** (facturas por docena, pan por kg, masas finas por kg). **Encargos**: torta para N personas, fecha y hora de retiro, sabor/relleno/cobertura, mensaje escrito, **seña** (30–50%) |
| Cocina | Producción por lote temprano (mostrador) + **producción de encargos con fecha** (agenda de producción, no cola de minutos) |
| Stock | Por lote (docenas horneadas), harina/manteca por kg; encargos con capacidad por día ("hasta 8 tortas el sábado") |
| Precios | Por unidad/docena/kg; tortas por tamaño (porciones) + adicionales (decoración, mensaje); seña y saldo |
| Bot | Fecha/hora de retiro (validar anticipación mínima: 48 h), porciones → tamaño, sabor, relleno, mensaje, foto de referencia (Gemini ya describe imágenes), cobrar seña (alias/link) y confirmar al acreditarse |
| Estado | ✅ Productos por unidad, docena como producto, foto del cliente descripta. 🔧 Torta como producto por tamaño con sabor/mensaje en observaciones; seña manual fuera del sistema; fecha en observaciones; el pedido aparece **hoy** en cocina aunque sea para el sábado. ❌ Pedido para otra fecha, seña/saldo, capacidad de producción por día, kg de masas finas, estados de encargo |

### 3.9 Sushi

> "Un combinado de 30 piezas sin palta y que tenga más salmón" · "Dos rolls Philadelphia y un New York" · "¿Las gyozas son de cerdo?"

| Aspecto | Detalle |
|---|---|
| Cómo pide | **Combinados por cantidad de piezas** (15/30/45) con composición del chef o armado, rolls por 5/10 piezas, "sin palta/sin queso", alérgenos, salsas extra, palitos. Delivery muy dominante, pedidos programados ("para las 21:30") |
| Cocina | Barra de sushi (armado) + cocina caliente (gyozas, tempura). 20–40 min |
| Stock | Salmón por kg (insumo crítico y caro), arroz por kg, nori por hoja |
| Precios | Por combinado (piezas), promos días de semana, extras de salsa |
| Bot | Cantidad de piezas, restricciones (sin palta, sin crudo, celíaco), hora programada, salsas, alérgenos (no inventar) |
| Estado | ✅ Combinados como productos con receta (salmón en gramos con unidad "PORCION"), salsas como extras. 🔧 "Sin palta" en observaciones (la receta descuenta palta igual). ❌ Hora programada (H3), sustituciones que cambian stock, alérgenos estructurados |

### 3.10 Dark kitchen (multi-marca)

> En WhatsApp de "Burger Nocturna": "Una doble y unas papas"; en el Instagram de "Sushi Go" (misma cocina): "Combinado de 15"

| Aspecto | Detalle |
|---|---|
| Cómo pide | Solo delivery (propio o apps), **varias marcas** con menú, nombre, Instagram y WhatsApp propios, una sola cocina y un solo stock |
| Cocina | Estaciones por marca/producto; un tablero único con la marca visible en el ticket |
| Stock | **Compartido** entre marcas (el mismo pan para dos burgers de marcas distintas) |
| Precios | Por marca; promos por marca |
| Bot | Hablar como la marca correcta según el canal por el que entra |
| Estado | 🔧 Un `Local` por marca (cada uno con su teléfono, prompt, credenciales Meta y tablero); el stock **no** se comparte y el personal tiene que mirar N tableros. ❌ Multi-marca real (marca → local con stock y tablero compartidos) |

### 3.11 Food truck

> "¿Dónde están hoy?" · "Dos choripanes, lo paso a buscar en 15" · "¿Hasta qué hora están en la feria?"

| Aspecto | Detalle |
|---|---|
| Cómo pide | Retiro en el lugar del evento, menú corto, pedido "en X minutos", sin delivery ni mesas |
| Cocina | Una estación, mucho volumen en picos |
| Stock | Muy limitado (lo que entra en el camión), por unidad |
| Precios | Fijos, combos simples |
| Bot | **Ubicación y horario del día cambiantes** (hoy: dirección y horario fijos), cupo por intervalo (ya existe `maxPedidosPorIntervalo`) |
| Estado | ✅ Retiro, productos con receta, stock que se agota solo. 🔧 Ubicación del día en `notas` del bot (≤500) o cambiando la dirección del local. ❌ Agenda de ubicaciones/horarios por fecha, retiro programado (H3), horario que cruza medianoche (H4) |

### 3.12 Resumen de cobertura

| Rubro | Hoy | Con workarounds | Bloqueante principal |
|---|---|---|---|
| Hamburguesería | Alta | Alta | Combos con elección, extras por el bot (H1) |
| Rotisería | Media | Alta | Por kilo, retiro programado |
| Sushi | Media | Media | Hora programada, sustituciones |
| Food truck | Media | Media | Ubicación/horario variable |
| Pizzería | Media | Media | Mitad y mitad, docena surtida |
| Café | Baja | Media | Modificadores obligatorios, salón |
| Heladería | Baja | Media | Sabores con máximo y stock por sabor |
| Panadería/pastelería | Baja | Baja | Encargo con fecha y seña |
| Cervecería/bar | Baja | Baja | Cuenta abierta, cruce de medianoche |
| Restaurante | Baja | Baja | Salón, rondas, cursos |
| Dark kitchen | Baja | Media (1 local por marca) | Stock y tablero compartidos |

---

## 4. Ambigüedades y conflictos entre rubros

1. **Heladería: ¿por envase con N sabores o por peso libre?**
   - (a) Envase fijo (¼, ½, 1 kg) + grupo "Sabores" con máximo por envase. (b) Peso libre en gramos con sabores. (c) Ambas.
   - **Recomendación: (a).** Es como vende el 95% de las heladerías y es validable; el peso libre complica precio y stock sin beneficio real.
2. **Stock de sabores: ¿se descuenta y cómo?**
   - (a) No se descuenta; el local apaga el sabor cuando se termina. (b) Cada opción tiene receta (ej. 85 g del balde por sabor en un ¼ de 3 gustos = 250 g / 3). (c) Stock por "baldes" que se apagan solos.
   - **Recomendación: (a) para v1 y (b) en v2** (opción con receta reutilizando `recetas`). El interruptor ya existe para productos (`estaAgotado`); hacerlo por opción es barato y cubre el 90% del dolor ("hoy no hay pistacho").
3. **Pizza mitad y mitad: ¿cómo se cobra?**
   - (a) La mitad más cara. (b) Promedio. (c) Configurable por local.
   - **Recomendación: (c) con (a) por defecto.** Es lo habitual en Argentina, pero hay pizzerías que promedian; la regla vive en el grupo de modificadores ("precio = máximo / promedio / suma").
4. **¿Mitad y mitad descuenta stock de cada mitad?**
   - (a) Cada mitad descuenta 0,5 de la receta de su gusto. (b) Se descuenta solo la base (masa + muzza) y los toppings no. **Recomendación: (a)**: es exacto y reutiliza la receta de la pizza entera multiplicada por 0,5 (exige cantidad decimal, ver 2.1).
5. **Restaurante: ¿mesa abierta con varias rondas = un pedido o varios?**
   - (a) Una **cuenta** (nueva entidad) que agrupa N pedidos (rondas), cada uno con su propio estado de cocina. (b) Un pedido que crece (se le agregan ítems). (c) Pedidos sueltos con número de mesa.
   - **Recomendación: (a).** Cocina necesita ver cada ronda como una comanda nueva (no un ticket viejo que cambia); el cobro y la propina van en la cuenta. (b) rompe la regla "solo se modifica en PENDIENTE" y el stock por ronda.
6. **¿Estados distintos para salón, retiro y delivery?**
   - (a) Un flujo por local con transiciones condicionadas por modalidad (como hoy EN_CAMINO). (b) Un flujo por modalidad. (c) Uno por local y opcionalmente uno por modalidad que lo pisa.
   - **Recomendación: (c).** La mayoría de los locales usa un flujo; restaurante y bar necesitan uno de salón ("Servido → Cuenta pedida → Cerrado") que no tiene sentido en delivery.
7. **Café: ¿leche/tamaño como modificador o como producto?**
   - (a) Productos separados (hoy). (b) Grupo "Tamaño" (obligatorio, cambia precio) y "Leche" (obligatorio, +$ por vegetal). **Recomendación: (b)**: con 3 tamaños × 4 leches son 12 productos por bebida; el menú del bot se vuelve ilegible y caro en tokens.
8. **Propina: ¿la maneja Platto?**
   - (a) No. (b) Campo en la cuenta de salón (sugerida 10%, editable) que no cuenta como ingreso del local. (c) También en delivery. **Recomendación: (b) en v2** junto con la cuenta; en delivery no es costumbre y complica reportes.
9. **Pedido programado: ¿para más tarde hoy o también otro día?**
   - (a) Solo hoy (arreglar H3). (b) Hasta N días (configurable, ej. 7). (c) Sin límite (encargos).
   - **Recomendación: (a) antes de la entrega (es un bug) y (b) después**, con los encargos de pastelería como el caso "N días + seña".
10. **¿Cuándo aparece en cocina un pedido programado?**
    - (a) Al crearse (hoy). (b) X minutos antes de la hora pedida (tiempo de preparación del local). (c) Columna "Programados" aparte.
    - **Recomendación: (b) + (c)**: columna "Programados" visible para mostrador/admin y el pedido pasa a "Nuevos" de cocina `tiempoPreparacion` minutos antes.
11. **¿Cuándo se descuenta el stock de un encargo para el sábado?**
    - (a) Al crearlo (hoy, reserva insumos). (b) Al empezar la preparación. **Recomendación: (a)** para v1 (no tocar ADR-008) y documentar que el encargo "reserva" el stock; (b) solo si los encargos son una fracción relevante del stock.
12. **Seña: ¿estado o pago?**
    - (a) Estado "Seña pagada". (b) Datos de pago en el pedido (`montoSeña`, `estadoPago = SEÑA/PAGADO`) y el estado sigue siendo de producción. **Recomendación: (b)**: mezclar pago y producción en un solo eje obliga a duplicar estados ("En producción con seña", "En producción sin seña"). `EstadoPago` ya existe y no se usa.
13. **Combos: ¿producto con receta o grupo de elecciones?**
    - (a) Producto con receta fija (hoy). (b) Producto "combo" con grupos ("Elegí tu burger", "Elegí tu bebida"), cada opción apunta a otro producto (y a su receta). **Recomendación: (b)** reutilizando los grupos de modificadores: una opción puede ser "otro producto" en vez de un texto.
14. **Happy hour 2x1: ¿precio de promo o regla de cantidad?**
    - (a) Precio de promo por unidad (hoy: mitad de precio ≈ 2x1). (b) Regla "llevá N pagá M". **Recomendación: (a)**: con la promo por franja que ya existe (`PromocionService`) se resuelve el 2x1 de canilla; las reglas de cantidad son un motor de promos aparte (después).
15. **¿Quién toma pedidos en salón: el mozo en el panel, el cliente por QR o el bot?**
    - (a) Mozo desde una vista "Salón" (rol nuevo MOZO o el mismo MOSTRADOR). (b) QR → menú web → pedido directo a cocina. (c) QR → WhatsApp con "Mesa 4" precargado y lo toma el bot. **Recomendación: (c) primero** (reusa todo: un link `wa.me/…?text=Mesa%204`, el bot ya toma pedidos; solo falta la modalidad SALÓN) y (b) cuando exista el menú web.
16. **Horario que cruza medianoche: ¿qué día es un pedido de la 1:00?**
    - **Recomendación:** del "día operativo" que abrió (como ya hace reservas con ADR-012) y reportes por día operativo; arreglar H4 con la misma lógica.

---

## 5. Estados de pedido editables por el admin

### 5.1 Lo que hay hoy

- Grafo fijo en `PedidoStateMachine.TRANSICIONES` (ADR-007 + ADR-015): `PENDIENTE → EN_PREPARACION → LISTO → (EN_CAMINO solo DELIVERY) → ENTREGADO`; `CANCELADO` desde PENDIENTE/EN_PREPARACION (bot y gestión, devuelve stock) y desde LISTO (solo gestión, sin devolver stock); `CONFIRMADO` solo como origen por datos viejos.
- Permisos por actor (`SUPERADMIN, ADMIN, COCINA, MOSTRADOR, BOT`): 409 si la arista no existe, 403 si el rol no puede.
- Efectos atados a estados concretos y repartidos (H6): stock (`cancelarRestauraStock`), avisos (`notificarCambioDeEstado`: LISTO+RETIRAR y EN_CAMINO por webhook n8n), ingresos (`ESTADOS_CON_INGRESO` = todo salvo PENDIENTE y CANCELADO, criterio L8), tableros (`COLUMNAS` de cocina y mostrador), activos (`CocinaController`, `ESTADOS_ACTIVOS`), y el front espeja la tabla en dos archivos.
- El bot devuelve `estado` como nombre técnico (`consultar_estado_pedido` → `"EN_PREPARACION"`) y el modelo lo traduce como puede.

### 5.2 Principio de diseño: "fase" del sistema + estado del local

El sistema necesita saber **qué significa** un estado (¿cuenta como ingreso?, ¿devuelve stock al cancelar?, ¿está activo en el tablero?, ¿puede cancelarlo el bot?). El local quiere **nombrarlo, pintarlo, agregar pasos y decidir quién lo mueve**. Se separan:

| Fase (del sistema, fija) | Se guarda en `pedidos.estado` (enum actual) | Significado | Ingreso | Cancelar devuelve stock | Activo en tablero |
|---|---|---|:-:|:-:|:-:|
| **NUEVO** | `PENDIENTE` | Recibido, nadie empezó | No | Sí | Sí |
| **PREPARACIÓN** | `EN_PREPARACION` | Se está haciendo | Sí | Sí | Sí |
| **LISTO** | `LISTO` | Terminado, espera retiro/reparto/servicio | Sí | No | Sí |
| **DESPACHO** | `EN_CAMINO` | En manos del repartidor o servido en mesa | Sí | — (no cancelable) | Sí |
| **CERRADO** | `ENTREGADO` | Final exitoso | Sí | — | No |
| **CANCELADO** | `CANCELADO` | Final anulado | No | — | No |

Cada **estado del local** (nombre, color, orden) pertenece a una fase. Varias filas pueden compartir fase ("Comanda" y "Seña pagada" son NUEVO; "Cocina" y "Pase" son PREPARACIÓN y LISTO). Ventaja clave: **`pedidos.estado` sigue siendo el enum de siempre**, así que reportes (L8), resúmenes por email, stock, `CocinaController` y los tests actuales siguen valiendo sin migrar datos; lo nuevo es una columna más (`pedidos.estado_local_id`).

`CONFIRMADO` queda fuera de las fases (ADR-015). La regla "EN_CAMINO solo DELIVERY" pasa a ser una propiedad del flujo (por modalidad).

### 5.3 Reglas del sistema (no editables)

1. Todo flujo tiene **exactamente un estado inicial** (fase NUEVO, marcado `es_inicial`), **un CANCELADO** y **al menos un estado de fase CERRADO**. Los tres "base" (Nuevo, Cancelado, Cerrado/Entregado) no se pueden borrar; sí renombrar y pintar.
2. Desde CERRADO y CANCELADO no sale ninguna transición (finales).
3. Todo estado no final es **alcanzable** desde el inicial y **puede llegar** a un final (validación de grafo al guardar → 400 con el estado problemático).
4. Las fases solo **avanzan** (NUEVO ≤ PREPARACIÓN ≤ LISTO ≤ DESPACHO ≤ CERRADO), salvo: cualquier no final → CANCELADO, y **retrocesos dentro de la misma fase o a la fase anterior solo para gestión** (resuelve ADR-007 abierta 4 sin abrir saltos arbitrarios). Esto protege los ingresos: un pedido no puede "des-ingresar" volviendo a NUEVO.
5. **BOT** solo puede cancelar desde fase NUEVO o PREPARACIÓN (como hoy) y nunca mover otras transiciones. Un local puede **restringirlo** (ej. solo desde NUEVO), no ampliarlo.
6. **COCINA** nunca puede llevar a CERRADO ni a CANCELADO; **MOSTRADOR** no cancela (ADR-007). Gestión (ADMIN/SUPERADMIN) puede todas las aristas definidas. El admin elige roles dentro de lo permitido por la fase, no fuera.
7. El stock **no se configura por estado**: se descuenta al crear (ADR-008) y se devuelve al cancelar según la fase de origen (tabla de 5.2). Configurar "qué estado descuenta stock" invita a dobles descuentos y es la parte más riesgosa; se deja fijo.
8. **Ingreso = fase ∉ {NUEVO, CANCELADO}**: idéntico al criterio L8, ahora expresado por fase. Un estado custom no puede cambiar eso.

### 5.4 Qué edita el admin

| Atributo | v1 (entrega) | v2 | Notas |
|---|:-:|:-:|---|
| Nombre visible y color de cada estado | ✅ | ✅ | ≤ 30 caracteres; paleta cerrada (accesible en claro/oscuro) |
| Usar/omitir pasos opcionales (PREPARACIÓN, DESPACHO) | ✅ | ✅ | Omitir PREPARACIÓN = arista NUEVO → LISTO (heladería, café); omitir DESPACHO = sin "En camino" |
| Aviso al cliente por estado (on/off + texto) | ✅ | ✅ | Placeholders `{cliente}`, `{pedido}`, `{local}`, `{hora}`, `{direccion}`; ≤ 300; texto plano, una línea (igual criterio que ADR-010) |
| Plantilla por rubro | ✅ | ✅ | Aplica nombres, colores, pasos y avisos; después se edita |
| Estados propios (sub-estados dentro de una fase) | | ✅ | Máx. 12 por flujo |
| Transiciones y roles por transición | | ✅ | Dentro de las reglas de 5.3 |
| Flujo por modalidad (salón/retiro/delivery) | | ✅ | Hereda del flujo del local |
| Columnas del tablero (qué estados ve cada vista) | (derivado de la fase) | ✅ | En v1 las columnas salen de la fase |
| Etiqueta del botón ("Empezar", "Marcar listo") | | ✅ | |
| Confirmación al mover | | ✅ | Cancelar siempre confirma |

### 5.5 Modelo de datos propuesto

```sql
-- v1 y v2
CREATE TABLE flujos_estado (
  id            BIGSERIAL PRIMARY KEY,
  local_id      BIGINT NOT NULL REFERENCES locales(id) ON DELETE CASCADE,
  modalidad     VARCHAR(20),               -- NULL = todas; 'SALON' | 'RETIRAR' | 'DELIVERY' (v2)
  nombre        VARCHAR(60) NOT NULL,
  plantilla     VARCHAR(30),               -- 'CLASICO', 'HELADERIA', 'RESTAURANTE', ...
  version       INT NOT NULL DEFAULT 1,    -- sube con cada cambio estructural
  activo        BOOLEAN NOT NULL DEFAULT TRUE,
  actualizado_en TIMESTAMP NOT NULL DEFAULT now(),
  UNIQUE (local_id, modalidad)             -- un flujo por local y modalidad (NULLS NOT DISTINCT en PG15+)
);

CREATE TABLE estados_local (
  id            BIGSERIAL PRIMARY KEY,
  flujo_id      BIGINT NOT NULL REFERENCES flujos_estado(id) ON DELETE CASCADE,
  clave         VARCHAR(40) NOT NULL,      -- estable para la API y el bot ('armando', 'pase')
  nombre        VARCHAR(30) NOT NULL,
  color         VARCHAR(20) NOT NULL,      -- token de la paleta, no hex libre
  orden         INT NOT NULL,
  fase          VARCHAR(20) NOT NULL CHECK (fase IN ('PENDIENTE','EN_PREPARACION','LISTO','EN_CAMINO','ENTREGADO','CANCELADO')),
  es_sistema    BOOLEAN NOT NULL DEFAULT FALSE,   -- Nuevo / Cerrado / Cancelado base: no se borran
  es_inicial    BOOLEAN NOT NULL DEFAULT FALSE,
  notifica_cliente BOOLEAN NOT NULL DEFAULT FALSE,
  mensaje_cliente  VARCHAR(300),
  descripcion_bot  VARCHAR(120),           -- cómo se lo explica el bot al cliente
  activo        BOOLEAN NOT NULL DEFAULT TRUE,     -- desactivar en vez de borrar si hay pedidos
  UNIQUE (flujo_id, clave)
);

CREATE TABLE transiciones_local (          -- v2 (en v1 las aristas salen de la fase y de los pasos activos)
  id            BIGSERIAL PRIMARY KEY,
  flujo_id      BIGINT NOT NULL REFERENCES flujos_estado(id) ON DELETE CASCADE,
  desde_id      BIGINT NOT NULL REFERENCES estados_local(id),
  hacia_id      BIGINT NOT NULL REFERENCES estados_local(id),
  roles         VARCHAR(100) NOT NULL,     -- 'ADMIN,COCINA' (SUPERADMIN implícito)
  permite_bot   BOOLEAN NOT NULL DEFAULT FALSE,
  etiqueta      VARCHAR(30),
  confirmar     BOOLEAN NOT NULL DEFAULT FALSE,
  orden         INT NOT NULL DEFAULT 0,    -- la primera es la acción principal del ticket
  UNIQUE (flujo_id, desde_id, hacia_id)
);

ALTER TABLE pedidos ADD COLUMN estado_local_id BIGINT REFERENCES estados_local(id);
ALTER TABLE pedidos ADD COLUMN canal VARCHAR(20);          -- WHATSAPP | INSTAGRAM_DM | MESSENGER | PANEL (para avisar)

CREATE TABLE pedido_estado_historial (     -- auditoría y tiempos por estado (reportes de demora)
  id            BIGSERIAL PRIMARY KEY,
  pedido_id     BIGINT NOT NULL REFERENCES pedidos(id) ON DELETE CASCADE,
  local_id      BIGINT NOT NULL,
  desde_estado_local_id BIGINT, hacia_estado_local_id BIGINT NOT NULL,
  desde_fase    VARCHAR(20), hacia_fase VARCHAR(20) NOT NULL,
  actor         VARCHAR(20) NOT NULL,      -- ADMIN | COCINA | MOSTRADOR | BOT | SISTEMA
  usuario_id    BIGINT,
  aviso_enviado VARCHAR(10),               -- ENVIADO | FALLIDO | FUERA_VENTANA | NO_APLICA
  creado_en     TIMESTAMP NOT NULL DEFAULT now()
);
CREATE INDEX ON pedido_estado_historial (pedido_id, creado_en);
```

Decisiones de modelo:
- **Versionado liviano**: no se copian flujos por versión. Cambiar nombre/color/mensaje es inmediato para todos los pedidos. Un cambio estructural (desactivar un estado, quitar una transición) se rechaza con 409 si hay pedidos **activos** en el estado afectado, ofreciendo "mover los N pedidos a…". Más simple que snapshots y suficiente para el volumen de un local.
- **Nunca borrar** un estado con pedidos (activos o históricos): se desactiva. Los pedidos cerrados conservan su `estado_local_id` para el historial.
- **Cache** del flujo por `(local_id, version)` en memoria; se invalida al guardar (una instancia, como ADR-005; con varias, evento por Redis).

### 5.6 Plantillas por rubro

Formato: `Nombre [fase]`. Los no listados como aviso no notifican.

| Plantilla | Flujo | Avisos al cliente sugeridos |
|---|---|---|
| **Clásico** (= hoy, default de todos los locales existentes) | Nuevo [NUEVO] → En preparación [PREP] → Listo [LISTO] → En camino [DESP, solo delivery] → Entregado [CERRADO]; Cancelado | Listo (retiro), En camino (delivery), Cancelado |
| **Heladería** | Nuevo → Armando [PREP] → Listo para retirar [LISTO] / En camino [DESP] → Entregado | Armando ("Ya estamos armando tu helado 🍦"), Listo, En camino |
| **Café** | Nuevo → En barra [PREP] → Listo [LISTO] → Entregado | Listo ("Tu café está en la barra, {cliente}") |
| **Hamburguesería** | Nuevo → En plancha [PREP] → Armado [LISTO] → En camino → Entregado | En plancha, Armado (retiro), En camino |
| **Pizzería** | Nuevo → En horno [PREP] → Listo [LISTO] → En camino → Entregado | En horno ("Tu pizza entró al horno, sale en ~15 min"), En camino |
| **Restaurante (salón)** | Comanda [NUEVO] → Cocina [PREP] → Pase [LISTO] → Servido [DESP] → Cerrado [CERRADO] (la cuenta va aparte, ver 4.5) | Ninguno en salón |
| **Restaurante (delivery)** | Clásico | Clásico |
| **Pastelería con encargo** | Encargado [NUEVO] → Confirmado [NUEVO] → En producción [PREP] → Listo para retirar [LISTO] → Entregado [CERRADO] | Confirmado ("Recibimos la seña, tu torta queda agendada para el {hora}"), Listo |
| **Sushi** | Nuevo → En barra [PREP] → Empaquetado [LISTO] → En camino → Entregado | En barra, En camino |
| **Bar/cervecería (salón)** | Comanda [NUEVO] → En barra / En cocina [PREP] → Servido [DESP] → Cerrado | Ninguno |

Nota: la seña de la pastelería **no es un estado** (decisión 4.12): "Confirmado" se usa cuando el local confirma el encargo; la seña se registra como pago.

### 5.7 Impacto por componente

| Componente | Hoy | Cambio | Riesgo |
|---|---|---|---|
| `PedidoStateMachine` | Lista estática de aristas por enum | v1: sigue igual + "pasos omitibles" (arista NUEVO→LISTO si el local apaga PREPARACIÓN). v2: `validar(pedido, destinoEstadoLocalId, actor)` lee el flujo cacheado, aplica las reglas fijas de 5.3 y después las aristas del local. Los mensajes 409/403 usan nombres visibles | Medio: es el corazón probado de ADR-007 |
| `PedidoService.cambiarEstado` | Recibe `EstadoPedido` | Acepta `estadoLocalId` (v2) o fase (compatibilidad); setea las dos columnas; escribe historial; dispara aviso | Bajo |
| `CocinaController` | Endpoints `/iniciar`, `/listo`, `/en-camino`, `/entregar` + `PATCH estado` | Se mantienen como atajos por fase; se agrega `POST /pedidos/{id}/transicion {haciaEstadoLocalId}` | Bajo |
| Reportes / resúmenes (L8, `ReportesService`, `ResumenLocalService`) | `ESTADOS_CON_INGRESO` por enum | **Sin cambios** (siguen por fase). Nuevo opcional: tiempo medio por estado desde el historial | Nulo si se respeta la regla 5.3.8 |
| Stock (`StockService`, ADR-008) | Descuenta al crear, devuelve al cancelar salvo LISTO | Sin cambios: la regla pasa a "fase de origen ≥ LISTO no devuelve" | Nulo |
| WebSocket (ADR-009) | Payload = entidad `Pedido` con `estado` | Suma `estadoLocal {id, clave, nombre, color, fase}`; evento nuevo `FLUJO_ACTUALIZADO` en `/topic/pedidos/{tel}/config` para que los tableros recarguen sin F5 | Bajo |
| Front (tableros, badges, transiciones) | Tablas espejo en `transiciones.ts` y `reglas.ts`, `COLUMNAS` fijas | **Dejar de espejar**: `GET /api/local/flujo` devuelve estados y acciones por rol; `accionesDisponibles` pasa a leer esa respuesta (sigue pura y testeable). Columnas por fase en v1, por config en v2. Editor en `/admin/configuracion` → "Estados de pedidos" | Medio: son las pantallas de la demo |
| Bot (`consultar_estado_pedido`, prompt) | Devuelve el enum técnico | Devuelve `estado` (nombre visible), `fase` y `descripcion_bot` ("Tu pedido está en el horno"); `[REGLAS]`: "explicá el estado con la descripción, no con nombres técnicos"; cancelar solo si la fase lo permite (el servicio igual valida) | Bajo; actualizar snapshots de prompt |
| Avisos al cliente | Webhook a n8n en LISTO+RETIRAR y EN_CAMINO (`WebhookNotificacionService`) | Avisar **por el canal del pedido** con `ChannelAdapter.send` (requiere `pedidos.canal`); dentro de la ventana de 24 h de Meta (ADR-015/016); fuera de ella: WhatsApp necesita **plantilla aprobada** (HSM, con costo por conversación), IG/Messenger no tienen alternativa → `FUERA_VENTANA` en el historial y se ve en el panel. Mensaje guardado en el inbox como autor `SISTEMA`/`BOT`. El webhook n8n queda como opción para quien lo use | Medio: política de Meta y costo |
| Tests | `PedidoStateMachineTest`, `PedidoEstadosIntegrationTest`, `e2e/acciones-pedido.spec.ts` validan la tabla ADR-007 | La plantilla **Clásico** debe reproducir **exactamente** la tabla de ADR-007/015: los tests existentes pasan a correr contra ella (regresión gratis). Nuevos: validación de grafos (finales, alcanzabilidad, fases solo avanzan, bot acotado), cross-tenant del editor (ADR-001), 409 al desactivar con pedidos activos, aviso fuera de ventana | — |
| Migración de datos | — | `V21__flujos_estado.sql`: crea tablas; por cada local inserta el flujo Clásico con 6 estados (+ uno para `CONFIRMADO` inactivo); backfill `pedidos.estado_local_id` por `(local, estado)`; `pedidos.canal` = `WHATSAPP` para `origen_pedido = 'BOT'` viejos (aproximación documentada), `PANEL` para `LOCAL`. `NOT NULL` en `estado_local_id` recién en una migración posterior | Bajo: `pedidos.estado` no se toca |

### 5.8 Estrategia incremental

**v1 — para la entrega (≈ 1 semana de trabajo, M)**
1. `V21` con `flujos_estado` + `estados_local` + `pedidos.estado_local_id` + `pedidos.canal` + historial (sin `transiciones_local`).
2. Editor "Estados de pedidos": elegir plantilla, renombrar, color, apagar "En preparación"/"En camino", aviso on/off con texto.
3. `PedidoStateMachine` igual + la arista NUEVO→LISTO cuando PREPARACIÓN está apagada (mismos roles que PREPARACIÓN→LISTO).
4. Front: tableros y badges leen nombres/colores de `GET /api/local/flujo`; acciones siguen por fase.
5. Aviso por canal dentro de la ventana de 24 h (reemplaza el webhook n8n como default) + `consultar_estado_pedido` con nombre visible.
6. Demo: aplicar la plantilla Heladería en vivo y ver cambiar el tablero y el mensaje del bot.

**v2 — después de la entrega (L)**
- Sub-estados propios, transiciones y roles editables, flujo por modalidad (con SALÓN), retrocesos de gestión, columnas configurables, etiquetas de botón, reporte de tiempos por estado, plantillas WhatsApp para avisos fuera de ventana.

**Riesgos**

| Riesgo | Mitigación |
|---|---|
| El admin arma un flujo roto (pedidos varados) | Validación de grafo al guardar + plantillas + "restaurar plantilla" |
| Front y back desfasados | Una sola fuente (`GET /api/local/flujo`); se borran las tablas espejo |
| Reportes que dejan de ser comparables | Ingreso, stock y activos dependen de la fase, nunca del estado custom |
| Spam o bloqueo de Meta por avisos | Avisos apagados por defecto salvo LISTO/EN CAMINO; tope de 1 aviso por estado; respetar ventana de 24 h |
| Romper la demo a 1 mes de la entrega | v1 no toca `pedidos.estado` ni el grafo por defecto; la plantilla Clásico reproduce ADR-007 y sus tests |
| Confusión del bot con nombres custom | `descripcion_bot` corta y la regla de explicar por fase |
| Concurrencia: dos personas mueven el mismo pedido | Igual que hoy (transacción + validación de origen); sumar `SELECT … FOR UPDATE` del pedido en `cambiarEstado` |

---

## 6. Otras capacidades "superbot"

| Capacidad | Valor por rubro | Complejidad | Depende de | Prioridad |
|---|---|:-:|---|---|
| **Extras visibles para el bot** (menú del prompt con opciones por producto; `extras_ids` en `modificar_pedido`) | Todos; hoy roto (H1, H2) | S | — | **Antes de la entrega** |
| **Pedido programado (hoy)**: guardar la hora pedida y mostrarla en el ticket; arreglar cruce de medianoche | Sushi, rotisería, café, food truck, bares (H3, H4) | S | — | **Antes de la entrega** |
| **Plantilla de rubro** (prompt, análisis de imagen y textos sin "hamburguesería") | Todos | S | — | **Antes de la entrega** |
| **Estados editables v1** | Todos (pedido explícito del dueño) | M | `pedidos.canal` para avisos | **Antes de la entrega** |
| **Avisos al cliente por canal** | Todos; hoy dependen de n8n | M | `pedidos.canal`, ventana 24 h | Antes (dentro de estados v1) |
| **Grupos de modificadores** (tamaño, sabores con mín/máx, obligatorios, precio por opción, regla mitad y mitad) | Heladería, café, pizzería, sushi, burger, restaurante | L | Validación en `PedidoService`, tool `crear_pedido` con `opciones`, UI de producto, prompt | Después (primera de la lista) |
| **Opción con stock** (interruptor por opción v1; receta por opción v2) | Heladería (sabores), pizzería, café (leches) | M | Modificadores | Después |
| **Cantidad decimal y unidades g/kg/ml/L** | Heladería, panadería, rotisería, bar (barril), café | M | Migración `pedido_items.cantidad NUMERIC`, `UnidadMedida` ampliado, conversión de unidades en recetas | Después |
| **Combos con elección** | Burger, café (desayuno), rotisería, pizzería | M | Modificadores (opción = producto) | Después |
| **Menú por franja horaria** (categoría visible en una franja; menú del día) | Café, restaurante, rotisería | S–M | `categorias.hora_desde/hasta/dias` | Después |
| **Pedidos programados a N días** + capacidad por día | Pastelería, rotisería, sushi | M | Programado (hoy) + columna "Programados" | Después |
| **Encargos con seña** (monto, estado de pago, saldo) | Pastelería, catering, tortas | M | `EstadoPago` + programados; pago online opcional | Después |
| **Modalidad SALÓN + QR en mesa** (QR → WhatsApp con "Mesa N") | Restaurante, café, bar | M | `pedidos.mesa_id`, flujo de salón | Después |
| **Cuenta abierta** (rondas, cierre, propina, división) | Restaurante, bar, café | L | SALÓN, nueva entidad `cuentas` | Después |
| **Estaciones de cocina** (cada ítem a una estación: barra/horno/fría; tablero por estación) | Restaurante, bar, sushi, pizzería con empanadas | L | `productos.estacion_id`, estado por ítem | Después |
| **Tiempos de preparación** (por producto y por local; ETA al cliente; alerta de demora) | Todos; pizzería y sushi los más sensibles | S–M | Historial de estados (5.5) para medir | Después (S: tiempo fijo por local en v1 del bot) |
| **Multi-marca** (varias marcas → un local operativo con stock y tablero compartidos) | Dark kitchen | L | Enrutar por `entry.id` (ADR-016), `marcas` | Después |
| **Tienda online / menú web** (link público del menú con carrito → pedido) | Todos; QR de salón; clientes que no usan WhatsApp | L | Modificadores (si no, el carrito es pobre), pagos | Después |
| **Pagos online** (link de pago; seña; `CONFIRMADO` al acreditarse, ya previsto en DEMO-DEFENSA §8) | Encargos, delivery | L | Proveedor de pagos, webhooks | Después |
| **Ubicación/horario por fecha** | Food truck, ferias | S | `configuracion` por fecha | Después |
| **Alérgenos y etiquetas** (sin TACC, vegano) en producto | Sushi, restaurante, panadería | S | — | Después |

---

## 7. Seed de prueba por rubro

Supuestos: precios de referencia en ARS para fines de 2026 (ajustar antes de la demo); productos con receta salvo que diga "simple"; extras representables **hoy** (precio fijo, asociados a productos, sin máximo ni obligatoriedad validada); usuarios con el patrón del seed actual (`admin_x`/`Admin123!`, `cocina_x`/`Cocina123!`, `mostrador_x`/`Mostrador123!`). El seed actual no soporta categorías, promos ni personalización (H10): sumar esas claves a `initial-data.json`/`DataInitializer` es S y conviene hacerlo junto con estos locales.

### 7.1 Heladería "Lucca Helados" — plan ESTÁNDAR — 13:00 a 01:00 (⚠ cruza medianoche, H4) — retiro y delivery

| Producto | Precio | Tipo / receta |
|---|---:|---|
| ¼ kg (hasta 3 gustos) | 7.500 | Con receta: 1 "Pote ¼" + 250 "Helado base (g)" — unidad `UNIDAD` usada como gramo |
| ½ kg (hasta 3 gustos) | 13.000 | 1 "Pote ½" + 500 helado |
| 1 kg (hasta 4 gustos) | 24.000 | 1 "Pote 1 kg" + 1000 helado |
| Cucurucho 2 bochas | 5.000 | 1 cucurucho + 140 helado |
| Vasito 1 bocha | 3.200 | 1 vasito + 70 helado |
| Palito bombón | 2.800 | Simple |
| Almendrado (porción) | 4.500 | Simple |
| Agua mineral 500 ml | 1.800 | Simple |

Extras (a $0 salvo indicado, asociados a los potes y cucuruchos): Dulce de leche, DDL granizado, Chocolate, Chocolate amargo, Sambayón, Frutilla al agua, Limón, Menta granizada, **Pistacho (+1.500)**, Cucurucho bañado (+900), Salsa de chocolate (+600).
**No representable:** máximo de gustos por envase (va en `notas` del bot), stock por sabor (el pistacho se apaga a mano desactivando el extra), descuento por gramos reales por sabor, pedido nocturno programado.

### 7.2 Café "Café Bruma" — plan ESTÁNDAR — 07:30 a 20:00 — retiro (+ salón por observaciones)

| Producto | Precio | Tipo |
|---|---:|---|
| Café chico (jarrito) | 2.600 | Receta: 9 "Café (g)" |
| Café con leche | 3.800 | 9 café + 150 "Leche (ml)" |
| Flat white | 4.300 | 18 café + 120 leche |
| Medialuna de manteca | 1.200 | Lote: 1 "Medialuna manteca" (stock diario 120) |
| Tostado de jamón y queso | 6.500 | Pan de miga, jamón, queso |
| Desayuno clásico (café con leche + 2 medialunas) | 6.200 | Receta combinada; **promo 5.200 lunes a viernes 07:30–11:00** |
| Jugo de naranja exprimido | 3.900 | 3 "Naranja" |
| Alfajor de maicena | 2.200 | Simple |

Extras: Leche de almendras (+700), Leche descremada ($0), Extra shot (+900), Tamaño grande (+800, en café con leche y flat white), Crema (+600).
**No representable:** elegir leche como obligatorio, tamaño como variante con precio propio (va como extra "Tamaño grande"), mesa ("Mesa 4" en observaciones), menú de desayuno visible solo de mañana (la promo sí es por franja).

### 7.3 Restaurante "Bodegón Don Ernesto" — plan PREMIUM — 12:00 a 00:00 — retiro, delivery y reservas (12 mesas)

| Producto | Precio | Tipo |
|---|---:|---|
| Milanesa napolitana con papas fritas | 17.500 | Receta (milanesa, jamón, queso, salsa, papas) |
| Bife de chorizo con guarnición | 24.000 | Receta (bife 400 g como `PORCION`) |
| Ravioles de ricota con salsa | 13.500 | Receta |
| Provoleta | 9.000 | Receta |
| Ensalada mixta | 6.500 | Receta |
| Flan casero con dulce de leche | 5.500 | Lote: 1 "Porción flan" (stock 24) |
| Menú ejecutivo (principal del día + bebida + postre) | 14.000 | Lote "Menú del día" (stock 40); **promo 12.500 lun–vie 12:00–15:00** |
| Agua sin gas 500 ml | 2.000 | Simple |
| Copa de vino de la casa | 4.000 | Simple |

Extras: Huevo frito (+1.200), Puré en lugar de papas ($0), Salsa extra (+1.500), Punto: jugoso / a punto / cocido ($0 cada uno, asociados al bife).
**No representable:** pedido de salón por mesa y cuenta abierta (rondas como pedidos sueltos con "Mesa 6" en observaciones), cursos, pase, propina, cubierto, guarnición obligatoria. Reservas sí (ADR-012).

### 7.4 Pizzería "La Esquina de Pompeya" — plan ESTÁNDAR — 19:00 a 01:00 (⚠ H4) — retiro y delivery

| Producto | Precio | Tipo |
|---|---:|---|
| Muzzarella grande | 12.500 | Receta: bollo grande, 0,40 "Muzzarella (kg)", salsa |
| Napolitana grande | 14.500 | + tomate, ajo |
| Fugazzeta grande | 15.000 | + cebolla |
| Muzzarella chica | 8.500 | Bollo chico, 0,25 muzza |
| Grande mitad y mitad | 15.000 | Receta genérica (bollo + muzza); gustos en observaciones |
| Empanada de carne | 1.700 | Lote: 1 "Empanada carne" |
| Empanada de jamón y queso | 1.700 | Lote |
| Docena surtida | 18.000 | Simple; gustos en observaciones |
| Fainá (porción) | 1.800 | Simple |
| Cerveza 1 L | 4.500 | Simple |

Extras: Doble muzzarella (+2.500), Jamón (+2.000), Aceitunas (+800), Huevo (+1.000), Media masa ($0).
**No representable:** mitad y mitad con precio por regla y stock por mitad, docena con composición validada y stock por gusto, tamaño como variante, hora programada (y además H4).

### 7.5 Hamburguesería "Dio Burger" — reutilizar Palermo/Recoleta del seed actual (ESTÁNDAR/PREMIUM)

Ajustes sugeridos al seed existente: precios a valores actuales (Simple 9.500, Clásica 11.500, Doble cheddar 13.500, Bacon 14.000, Papas con cheddar y panceta 7.000, Coca 500 ml 2.500 simple), **combo** "Doble + papas + Coca" 18.500 con receta fija, extras actuales (cheddar +1.200, bacon +1.800, huevo +1.000, cebolla caramelizada +900) y "Punto: jugosa/a punto" a $0.
**No representable:** combo con bebida a elegir, extras que descuentan stock, simple/doble como variante.

### 7.6 Qué agregar al seed para mostrar estados editables

Una vez exista v1 (5.8): cada local trae su plantilla (`"plantillaEstados": "HELADERIA" | "CAFE" | "RESTAURANTE" | "PIZZERIA" | "CLASICO"`) y 3–5 pedidos demo en estados distintos para que el tablero no arranque vacío.

---

## 8. Preguntas para el dueño

Priorizadas: las 1–6 bloquean lo que entra antes de la entrega.

1. **¿Qué entra antes de la entrega?**
   (a) Solo arreglos S (extras visibles al bot, hora programada guardada, textos sin "hamburguesería") + estados editables v1. (b) Lo anterior + grupos de modificadores. (c) Solo arreglos S.
   **Recomiendo (a):** cumple el pedido explícito de estados editables sin arriesgar la demo; los modificadores son L y tocan bot, panel y precios a la vez.
2. **¿Qué puede editar el admin en v1?**
   (a) Nombre, color, aviso al cliente y omitir pasos opcionales, sobre el flujo base. (b) Además, crear estados y transiciones propios. (c) Solo nombres.
   **Recomiendo (a):** da el efecto "mi local, mis estados" sin romper ingresos, stock ni tests; (b) queda para v2.
3. **¿Los estados custom se apoyan en fases fijas del sistema (NUEVO/PREPARACIÓN/LISTO/DESPACHO/CERRADO/CANCELADO)?**
   (a) Sí. (b) No, estados totalmente libres con flags (cuenta como ingreso, devuelve stock…).
   **Recomiendo (a):** mantiene reportes (L8), stock (ADR-008) y bot coherentes entre locales y evita que un admin "borre ingresos" moviendo un pedido.
4. **¿Avisamos al cliente por el canal en que pidió (WhatsApp/IG/Messenger) cuando cambia el estado?**
   (a) Sí, dentro de la ventana de 24 h, con texto editable y on/off por estado. (b) Sí, y fuera de la ventana con plantillas pagas de WhatsApp. (c) Seguir con el webhook a n8n.
   **Recomiendo (a):** cubre casi todos los pedidos (el cliente escribió hace minutos), es gratis y no depende de n8n; (b) después.
5. **¿El bot puede cancelar en qué fases?**
   (a) Como hoy: NUEVO y PREPARACIÓN, con la anticipación mínima del local. (b) Solo NUEVO. (c) Configurable por local entre (a) y (b).
   **Recomiendo (c) con (a) por defecto:** una pizzería no quiere cancelaciones con la pizza en el horno; un café no tiene problema.
6. **¿Se habilitan retrocesos (ej. LISTO → EN PREPARACIÓN por error)?**
   (a) Sí, solo gestión y a la fase anterior. (b) No.
   **Recomiendo (a):** es el error más común del cocinero en tablet y hoy obliga a cancelar y recrear (ADR-007 abierta 4).
7. **¿Cómo modelamos opciones (tamaño, sabores, leche, mitad y mitad)?**
   (a) Grupos de modificadores con mín/máx, obligatoriedad y precio por opción. (b) Seguir con productos separados + extras.
   **Recomiendo (a):** es la base de heladería, café y pizzería; sin esto esos rubros quedan en "workaround".
8. **Mitad y mitad: ¿cómo se cobra por defecto?**
   (a) La mitad más cara. (b) Promedio. (c) Configurable con (a) por defecto.
   **Recomiendo (c):** (a) es lo habitual, pero hay locales que promedian.
9. **Heladería: ¿vendemos por envase con máximo de sabores o por peso libre?**
   (a) Envase con máximo. (b) Peso libre. **Recomiendo (a):** es como se vende y se puede validar.
10. **¿Agregamos la modalidad SALÓN (mesa/QR) y la cuenta abierta?**
    (a) SALÓN con QR → WhatsApp "Mesa N" primero y cuenta abierta después. (b) Las dos juntas. (c) No, Platto se enfoca en retiro/delivery.
    **Recomiendo (a):** abre café/bar/restaurante con poco código (reusa el bot); la cuenta con rondas y propina es L.
11. **Pedidos programados: ¿hasta cuándo?**
    (a) Solo para hoy. (b) Hasta 7 días (configurable). (c) Sin límite.
    **Recomiendo (a) ya (es un bug: hoy la hora se pierde) y (b) después**, con columna "Programados" y entrada a cocina X minutos antes.
12. **Encargos con seña: ¿la seña es un estado o un pago?**
    (a) Pago (`montoSeña` + estado de pago) separado del estado de producción. (b) Estado "Seña pagada".
    **Recomiendo (a):** evita duplicar estados y prepara el pago online.
13. **¿Vendemos por peso (g/kg/ml) con cantidades decimales?**
    (a) Sí, en ítems y recetas. (b) No; se resuelve con productos "¼, ½, 1 kg".
    **Recomiendo (b) para la entrega y (a) después:** (b) ya funciona; (a) toca stock (ADR-008) y precios.
14. **¿Cómo se elige el rubro de un local?**
    (a) Al dar de alta el local (superadmin) se elige una plantilla que precarga estados, preguntas del bot y textos; todo editable. (b) Rubro como campo con lógica propia en el código.
    **Recomiendo (a):** un solo producto configurable, sin ramas de código por rubro.
15. **Dark kitchens multi-marca: ¿las soportamos?**
    (a) Por ahora un local por marca (funciona hoy). (b) Marcas dentro de un local con stock y tablero compartidos.
    **Recomiendo (a)** hasta que haya un cliente real que lo pida; (b) es L y toca el enrutamiento de Meta (ADR-016).
