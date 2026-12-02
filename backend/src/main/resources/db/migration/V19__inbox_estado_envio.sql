-- ============================================================================
-- V19 - Inbox: estado de envío, ventana de 24 h y mensajes de sistema (ADR-015)
--
-- 1. inbox_mensajes.estado_envio: los salientes (bot o persona) quedan ENVIADO o
--    FALLIDO según lo que respondió Meta. Hasta ahora los adapters tragaban el
--    error y el panel mostraba como enviado algo que Meta había rechazado (p. ej.
--    fuera de la ventana de 24 h de WhatsApp). Entrantes y de sistema: NULL.
-- 2. Autor y dirección SISTEMA: avisos que ve el panel pero NO el cliente ("El bot
--    derivó la conversación", "Volvió al bot por inactividad").
-- 3. inbox_conversaciones.ultimo_mensaje_cliente_en: cuándo escribió el cliente por
--    última vez. Define la ventana de 24 h de WhatsApp sin consultar los mensajes
--    en cada fila del listado.
-- ============================================================================

ALTER TABLE inbox_mensajes
    ADD COLUMN estado_envio VARCHAR(16);

UPDATE inbox_mensajes SET estado_envio = 'ENVIADO' WHERE direccion = 'SALIENTE';

ALTER TABLE inbox_mensajes
    ADD CONSTRAINT chk_inbox_mensaje_estado_envio
        CHECK (estado_envio IS NULL OR estado_envio IN ('ENVIADO', 'FALLIDO'));

ALTER TABLE inbox_mensajes DROP CONSTRAINT chk_inbox_mensaje_autor;
ALTER TABLE inbox_mensajes
    ADD CONSTRAINT chk_inbox_mensaje_autor CHECK (autor IN ('CLIENTE', 'BOT', 'HUMANO', 'SISTEMA'));

ALTER TABLE inbox_mensajes DROP CONSTRAINT chk_inbox_mensaje_direccion;
ALTER TABLE inbox_mensajes
    ADD CONSTRAINT chk_inbox_mensaje_direccion CHECK (direccion IN ('ENTRANTE', 'SALIENTE', 'SISTEMA'));

ALTER TABLE inbox_conversaciones
    ADD COLUMN ultimo_mensaje_cliente_en TIMESTAMP;

UPDATE inbox_conversaciones c
SET ultimo_mensaje_cliente_en = (
    SELECT MAX(m.creado_en) FROM inbox_mensajes m
    WHERE m.conversacion_id = c.id AND m.autor = 'CLIENTE'
);

-- Devolución automática: conversaciones en HUMANO (las pocas que hay) por fecha de toma.
CREATE INDEX idx_inbox_conversaciones_humano
    ON inbox_conversaciones (tomada_en)
    WHERE estado = 'HUMANO';

COMMENT ON COLUMN inbox_mensajes.estado_envio IS
    'Salientes: ENVIADO o FALLIDO (Meta rechazó el envío). Entrantes y de sistema: NULL (ADR-015)';
COMMENT ON COLUMN inbox_conversaciones.ultimo_mensaje_cliente_en IS
    'Último mensaje del cliente: define la ventana de 24 h de WhatsApp (ADR-015)';
