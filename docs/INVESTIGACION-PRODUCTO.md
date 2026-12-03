# Investigación de producto (2026-12-02)

Cuatro búsquedas en la web para decidir qué sigue en Platto: app de mozo, funciones de la
competencia, modelo de precios por uso y navegación horizontal. Lo marcado "sin verificar" salió
de resúmenes de búsqueda y no de la fuente original.

## 1. App de mozo (Fudo y similares)

- **Fudo** (verificado en su centro de ayuda): app nativa solo para camareros. Login con usuario y
  contraseña; mesas en mapa o lista con color por estado; abrir mesa con cantidad de comensales;
  ítems por búsqueda o categoría con comentario; la comanda se imprime al confirmar; cobro total o
  parcial (por monto, persona o ítem) y propina. No documenta unir/mover mesas, offline ni aviso
  de plato listo.
- **Qamarero** (España, verificado): es una webapp, con teléfono + PIN, pases a cocina (solo viaja
  lo nuevo), dividir, unir y trasladar mesas. Sin offline.
- **Toast Go / Square / Loyverse**: apps nativas con offline, cursos y división de cuenta.
- **Maxirest, Toteat, Bistrosoft, Poster**: sin detalle verificable.

**Mínimo para una pantalla de mozo:** login rápido con PIN, mesas con estado, abrir mesa con
comensales, cargar ítems con extras y nota, enviar a cocina solo lo nuevo, pedir la cuenta, cobro
con propina, mover mesa.

**Primero (web pensada para el celular, sin app nativa):** todo lo anterior sobre el tablero de
cocina que ya existe, con aviso de "listo" en tiempo real. **Después:** dividir cuenta, unir
mesas, pases, mapa visual, instalable con notificaciones. **Al final:** offline.

Fuentes: intercom.help/fudoapp (aplicación móvil), qamarero.com/comandero-digital,
pos.toasttab.com/hardware/toast-go, squareup.com (tableside), help.loyverse.com (open tickets).

## 2. Qué tiene la competencia que Platto no

Dato clave: **Fudo ya publicita pedidos por WhatsApp con chatbot e IA**, reservas y campañas por
WhatsApp. El bot solo ya no alcanza como diferencial.

| Función | Importancia | Esfuerzo |
|---|---|---|
| Cobro con Mercado Pago (link o QR en el chat) | Alta | M |
| Caja: apertura, cierre, arqueo, medios de pago | Alta | M |
| CRM, cupones y campañas por WhatsApp/IG | Alta | M |
| Repartidores: asignación, estados, rendición | Alta | S-M |
| Tienda online / menú QR con el mismo catálogo | Alta | M |
| Costos y margen por producto (ya hay recetas) | Alta | S-M |
| Factura electrónica ARCA | Alta | L |
| Mozos y mesas (ver punto 1) | Media | M |
| Agregadores (PedidosYa, Rappi) | Media | L |
| Compras y proveedores | Media | M |
| Reseñas de clientes | Media | S |
| Modo offline | Media | L |
| Multi-sucursal, turnos de personal | Baja | L / M |

Importancia y esfuerzo son estimaciones, no datos de las fuentes.

Fuentes: fu.do/es-ar/funcionalidades, maxirest.com.ar, bistrosoft.com, toteat.com, joinposter.com,
squareup.com/us/en/point-of-sale/restaurants.

## 3. Modelo de precios por uso

- **Meta volvió a cobrar las respuestas dentro de las 24 h desde el 1/10/2026.** Hay 1.000
  mensajes de servicio gratis por número y por mes. Tarifa de servicio para Argentina: ~USD 0,026
  por mensaje (dato de un tercero, por confirmar en la tabla oficial). Cambia de nuevo el
  1/1/2027. Instagram y Messenger: no se encontró tarifario (sin verificar que sean gratis).
- **Fudo** (ARS/mes): Inicial $23.900, Avanzado $46.500, Pro $93.500; módulos aparte (Mesas
  $8.500, Facturación $13.500, Delivery Apps $19.500, Recepcionista IA $60.000).
- **Bots por uso:** Botmaker USD 149 con 3.000 conversaciones (extra USD 0,07); Zenvia USD 130 con
  500; Wati USD 45–239 por créditos de IA.
- **Contra qué compara el local:** PedidosYa y Rappi cobran 25–35 % de la venta.

**Estructuras posibles (números ilustrativos):**
1. Gratis + packs: gestión a $0 con 100 conversaciones; packs de 500 por USD 25.
2. Por pedido con tope: USD 0,15–0,25 por pedido del bot, tope USD 60 al mes.
3. Híbrido: base USD 15–20 con 300 conversaciones y excedente de USD 0,06.

**Qué hay que medir para cobrar:** conversaciones (ventana de 24 h por contacto y canal con
respuesta del bot), pedidos creados por el bot y confirmados, tokens del modelo y mensajes
enviados por conversación. Más un contador visible para el local y avisos al 80 % y 100 %.

Fuentes: developers.facebook.com (WhatsApp pricing), fu.do/es-ar/precios, botmaker.com/es/precios,
zenvia.com/es/precios, wati.io/pricing, iprofesional.com (comisiones de delivery).

## 4. Navegación horizontal y responsive

En el código, todo el menú vive en `front/components/layout/app-shell.tsx` y `nav-config.ts`.
El cambio es mediano y acotado: reescribir el shell, regrupar el menú y ajustar unos tests E2E.
Cocina y Mostrador no usan este menú.

**Propuesta: 5 secciones con subtabs**

| Sección | Subtabs |
|---|---|
| Inicio | Dashboard |
| Pedidos | Pedidos · Inbox · Cocina · Mostrador |
| Menú | Productos · Categorías · Extras · Ingredientes |
| Salón | Mesas · Reservas |
| Negocio | Reportes · Bot · Estados de pedidos · Configuración |

- **≥1024 px:** barra fija arriba con logo y las 5 secciones (ícono + texto); debajo, fila de
  subtabs también fija. A la derecha: local, plan, tema y cuenta.
- **640–1023 px:** lo mismo, más compacto; subtabs con scroll horizontal.
- **<640 px:** barra superior mínima y **barra inferior fija con las 5 secciones**; subtabs
  scrolleables arriba, con zonas táctiles de 44 px. Sin menú hamburguesa.
- **Tooltips:** la etiqueta siempre visible; el tooltip suma una línea de descripción. Obligatorio
  en botones de solo ícono. Nada esencial va solo en tooltip, porque en el celular no existen.

Advertencia de las fuentes: la barra horizontal funciona con 2 a 7 secciones; por eso los 15
ítems actuales se agrupan en 5.

Fuentes: nngroup.com/articles/vertical-nav, nngroup.com/articles/tooltip-guidelines,
shopify.dev (navigation), w3.org WCAG 2.2 (target size, content on hover).
