-- ============================================================================
-- V16 - Inbox de conversaciones con toma de control humana (ADR-013)
--
-- El ADMIN ve las conversaciones del bot con los clientes (WhatsApp y comentarios
-- de Instagram/Facebook), puede tomar una conversación (el bot deja de responder
-- en ESA conversación), contestar a mano desde el panel y devolverla al bot.
--
-- Es independiente de conversacion_mensajes (V10): esa tabla es la memoria corta
-- que se le pasa al modelo (vence a las 2 h y solo guarda texto user/assistant);
-- ésta es el historial completo que lee una persona, con autor y canal.
-- ============================================================================

CREATE TABLE inbox_conversaciones (
    id                          BIGSERIAL    PRIMARY KEY,
    local_id                    BIGINT       NOT NULL REFERENCES locales(id) ON DELETE CASCADE,
    -- ChannelName: WHATSAPP | INSTAGRAM_COMMENT | FACEBOOK_COMMENT
    canal                       VARCHAR(32)  NOT NULL,
    -- WhatsApp: teléfono del cliente. Comentarios: id del autor en Meta.
    cliente_externo_id          VARCHAR(128) NOT NULL,
    cliente_nombre              VARCHAR(128),
    -- BOT = responde el bot; HUMANO = la atiende una persona y el bot no contesta.
    estado                      VARCHAR(16)  NOT NULL DEFAULT 'BOT',
    tomada_por_id               BIGINT       REFERENCES usuarios(id) ON DELETE SET NULL,
    tomada_en                   TIMESTAMP,
    ultimo_mensaje_texto        VARCHAR(500),
    ultimo_mensaje_autor        VARCHAR(16),
    ultimo_mensaje_en           TIMESTAMP    NOT NULL,
    -- Comentarios: a qué comment_id se responde a mano (el último que dejó el cliente).
    ultimo_id_externo_entrante  VARCHAR(255),
    no_leidos                   INTEGER      NOT NULL DEFAULT 0,
    creada_en                   TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT uq_inbox_conversacion UNIQUE (local_id, canal, cliente_externo_id),
    CONSTRAINT chk_inbox_conversacion_estado CHECK (estado IN ('BOT', 'HUMANO')),
    CONSTRAINT chk_inbox_conversacion_canal CHECK (canal IN ('WHATSAPP', 'INSTAGRAM_COMMENT', 'FACEBOOK_COMMENT')),
    CONSTRAINT chk_inbox_conversacion_autor CHECK (ultimo_mensaje_autor IS NULL OR ultimo_mensaje_autor IN ('CLIENTE', 'BOT', 'HUMANO')),
    CONSTRAINT chk_inbox_no_leidos CHECK (no_leidos >= 0)
);

-- Listado del inbox: las conversaciones de un local, la más reciente primero.
CREATE INDEX idx_inbox_conversaciones_local_fecha
    ON inbox_conversaciones (local_id, ultimo_mensaje_en DESC, id DESC);

CREATE TABLE inbox_mensajes (
    id               BIGSERIAL    PRIMARY KEY,
    conversacion_id  BIGINT       NOT NULL REFERENCES inbox_conversaciones(id) ON DELETE CASCADE,
    -- Redundante con la conversación a propósito: todas las consultas filtran por local.
    local_id         BIGINT       NOT NULL REFERENCES locales(id) ON DELETE CASCADE,
    direccion        VARCHAR(16)  NOT NULL,
    autor            VARCHAR(16)  NOT NULL,
    texto            TEXT         NOT NULL,
    -- Id del mensaje/comentario en Meta (solo entrantes).
    id_externo       VARCHAR(255),
    -- Quién respondió a mano (solo autor HUMANO).
    usuario_id       BIGINT       REFERENCES usuarios(id) ON DELETE SET NULL,
    creado_en        TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT chk_inbox_mensaje_direccion CHECK (direccion IN ('ENTRANTE', 'SALIENTE')),
    CONSTRAINT chk_inbox_mensaje_autor CHECK (autor IN ('CLIENTE', 'BOT', 'HUMANO'))
);

CREATE INDEX idx_inbox_mensajes_conversacion
    ON inbox_mensajes (conversacion_id, id DESC);

CREATE INDEX idx_inbox_mensajes_local_fecha
    ON inbox_mensajes (local_id, creado_en DESC);

COMMENT ON TABLE inbox_conversaciones IS
    'Conversaciones del bot con clientes por canal de Meta, con estado BOT/HUMANO para la toma de control (ADR-013)';
COMMENT ON TABLE inbox_mensajes IS
    'Historial completo de mensajes del inbox: entrantes del cliente y salientes del bot o de una persona (ADR-013)';
