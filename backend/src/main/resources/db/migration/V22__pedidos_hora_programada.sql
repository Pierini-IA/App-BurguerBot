-- ADR-017 (H3): la hora "para las 21:30" que pide el cliente se guardaba solo al modificar y
-- pisando hora_pedido. Ahora va en su propia columna; hora_pedido sigue siendo cuándo se
-- registró el pedido. NULL = lo antes posible. Solo pedidos de la jornada de hoy.
-- (V21 queda para la migración de estados editables, que se trabaja en paralelo.)
ALTER TABLE pedidos ADD COLUMN hora_programada TIMESTAMP;

-- El conteo de pedidos por franja (cupo por intervalo) mira la hora efectiva del pedido.
CREATE INDEX IF NOT EXISTS idx_pedidos_local_hora_programada
    ON pedidos (local_id, hora_programada)
    WHERE hora_programada IS NOT NULL;
