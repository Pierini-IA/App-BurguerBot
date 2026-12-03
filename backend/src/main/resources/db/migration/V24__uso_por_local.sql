-- ============================================================================
-- V24 - Uso del canal por local (ADR-020)
--
-- La medición de conversaciones, mensajes, pedidos y reservas del bot sale de tablas que ya
-- existían (inbox_mensajes, inbox_conversaciones, pedidos, reservas). No hay tablas nuevas:
-- solo índices para las consultas por mes.
-- ============================================================================

-- Ventanas de 24 h: los mensajes del cliente de cada conversación, en orden.
CREATE INDEX IF NOT EXISTS idx_inbox_mensajes_cliente_conversacion
    ON inbox_mensajes (conversacion_id, creado_en)
    WHERE autor = 'CLIENTE';

-- Uso de todos los locales en un mes (superadmin): rango de fechas sin filtrar por local.
CREATE INDEX IF NOT EXISTS idx_inbox_mensajes_fecha
    ON inbox_mensajes (creado_en);

-- Pedidos de un local en un mes (hasta ahora había (local_id, estado) y (hora_pedido) por separado).
CREATE INDEX IF NOT EXISTS idx_pedidos_local_hora
    ON pedidos (local_id, hora_pedido);
