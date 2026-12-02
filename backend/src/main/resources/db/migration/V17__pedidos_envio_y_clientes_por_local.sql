-- ADR-015 — Pedidos y menú: costo de envío, precio cobrado por item, productos simples y
-- clientes por local.

-- ============================================================================================
-- 1. Costo de envío del pedido
-- ============================================================================================
-- Los DELIVERY suman el costoEnvio de la personalización del bot del local (ADR-010). Se guarda
-- en el pedido para que tickets y reportes no dependan de la configuración actual. Los pedidos
-- anteriores no cobraban envío: quedan en 0 y su total no cambia.
ALTER TABLE pedidos ADD COLUMN costo_envio NUMERIC(10, 2) NOT NULL DEFAULT 0;
ALTER TABLE pedidos ADD CONSTRAINT chk_pedidos_costo_envio CHECK (costo_envio >= 0);
COMMENT ON COLUMN pedidos.costo_envio IS 'Costo de envío incluido en el total (solo DELIVERY; 0 = sin costo). ADR-015';

-- ============================================================================================
-- 2. Precio cobrado por item
-- ============================================================================================
-- Hasta acá el subtotal se calculaba siempre con el precio actual del producto, así que no había
-- dónde guardar el precio de promoción. Se congela el precio unitario (sin extras) al armar el
-- item. Los items viejos se completan con el precio actual del producto, que es lo mismo que
-- veían hasta ahora.
ALTER TABLE pedido_items ADD COLUMN precio_producto NUMERIC(10, 2);
UPDATE pedido_items pi
SET precio_producto = p.precio
FROM productos p
WHERE p.id = pi.producto_id;
COMMENT ON COLUMN pedido_items.precio_producto IS 'Precio unitario cobrado (promo incluida, sin extras) al crear el item. ADR-015';

-- ============================================================================================
-- 3. Productos simples (sin receta)
-- ============================================================================================
-- Antes un producto sin receta se recalculaba siempre como agotado, así que su esta_agotado = TRUE
-- no era una decisión del local. Ahora están disponibles mientras su interruptor esté prendido:
-- se prenden una vez para arrancar desde un estado coherente.
UPDATE productos p
SET esta_agotado = FALSE
WHERE NOT EXISTS (SELECT 1 FROM recetas r WHERE r.producto_id = p.id);

-- ============================================================================================
-- 4. Clientes por local: único por (local_id, telefono)
-- ============================================================================================
ALTER TABLE clientes ADD COLUMN local_id BIGINT;

-- El unique global por teléfono (V1) se cae antes de duplicar clientes.
ALTER TABLE clientes DROP CONSTRAINT IF EXISTS clientes_telefono_key;

-- Locales en los que aparece cada cliente (por sus pedidos y sus reservas; las reservas tienen
-- local propio desde V15).
CREATE TEMPORARY TABLE tmp_cliente_locales AS
SELECT DISTINCT cliente_id, local_id FROM pedidos
UNION
SELECT DISTINCT cliente_id, local_id FROM reservas;

-- La fila existente se queda con el primer local (el de menor id).
UPDATE clientes c
SET local_id = (SELECT MIN(cl.local_id) FROM tmp_cliente_locales cl WHERE cl.cliente_id = c.id);

-- Para cada otro local se crea una copia del cliente con su propio id...
CREATE TEMPORARY TABLE tmp_cliente_copias AS
SELECT cl.cliente_id AS cliente_original,
       cl.local_id,
       nextval(pg_get_serial_sequence('clientes', 'id')) AS cliente_nuevo
FROM tmp_cliente_locales cl
JOIN clientes c ON c.id = cl.cliente_id
WHERE cl.local_id <> c.local_id;

INSERT INTO clientes (id, nombre, telefono, local_id)
SELECT cc.cliente_nuevo, c.nombre, c.telefono, cc.local_id
FROM tmp_cliente_copias cc
JOIN clientes c ON c.id = cc.cliente_original;

-- ...y los pedidos y reservas de ese local pasan a apuntar a la copia.
UPDATE pedidos p
SET cliente_id = cc.cliente_nuevo
FROM tmp_cliente_copias cc
WHERE p.cliente_id = cc.cliente_original
  AND p.local_id = cc.local_id;

UPDATE reservas r
SET cliente_id = cc.cliente_nuevo
FROM tmp_cliente_copias cc
WHERE r.cliente_id = cc.cliente_original
  AND r.local_id = cc.local_id;

DROP TABLE tmp_cliente_copias;
DROP TABLE tmp_cliente_locales;

-- Clientes sin pedidos ni reservas: no tienen local derivable, ningún local los ve y se vuelven
-- a crear solos con el próximo pedido o reserva. Se eliminan (mismo criterio que V15 con las
-- reservas sin mesas).
DELETE FROM clientes WHERE local_id IS NULL;

ALTER TABLE clientes ALTER COLUMN local_id SET NOT NULL;
ALTER TABLE clientes
    ADD CONSTRAINT fk_clientes_local FOREIGN KEY (local_id) REFERENCES locales(id) ON DELETE CASCADE;
-- El unique crea el índice (local_id, telefono), que sirve para la búsqueda por teléfono del local
-- y para la FK.
ALTER TABLE clientes
    ADD CONSTRAINT uk_clientes_local_telefono UNIQUE (local_id, telefono);
COMMENT ON COLUMN clientes.local_id IS 'Local dueño del cliente: el cliente es único por (local, teléfono). ADR-015';
