-- V14 (L11 emails P0, ADR-011).
-- 1) Email opcional en usuarios (bienvenida y recuperar contraseña) y en locales (bienvenida
--    del local). Ninguna de las dos tablas lo tenía (V1..V12). Un email identifica a una sola
--    cuenta: sin eso, "recuperar contraseña" no sabría a qué usuario resetear.
-- 2) email_envios: registro de cada email transaccional. dedupe_key único = el mismo email
--    lógico no sale dos veces. Los FALLIDO se reintentan con tope de intentos.
-- 3) password_reset_tokens: tokens de un solo uso, guardados como SHA-256 (nunca en claro).

ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS email VARCHAR(255);
CREATE UNIQUE INDEX IF NOT EXISTS ux_usuarios_email_lower ON usuarios (LOWER(email));

ALTER TABLE locales ADD COLUMN IF NOT EXISTS email VARCHAR(255);

CREATE TABLE email_envios (
    id              BIGSERIAL PRIMARY KEY,
    destinatario    VARCHAR(255) NOT NULL,
    tipo            VARCHAR(40)  NOT NULL,
    asunto          VARCHAR(255) NOT NULL,
    dedupe_key      VARCHAR(200) NOT NULL,
    estado          VARCHAR(20)  NOT NULL DEFAULT 'PENDIENTE',
    intentos        INTEGER      NOT NULL DEFAULT 0,
    ultimo_error    VARCHAR(1000),
    -- Cuerpo guardado para poder reintentar. NULL en emails con datos sensibles (link de
    -- reseteo): esos no se reintentan, el usuario pide otro.
    cuerpo_html     TEXT,
    cuerpo_texto    TEXT,
    creado_en       TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    actualizado_en  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    enviado_en      TIMESTAMP,
    CONSTRAINT ux_email_envios_dedupe UNIQUE (dedupe_key),
    CONSTRAINT chk_email_envios_estado CHECK (estado IN ('PENDIENTE', 'ENVIADO', 'FALLIDO')),
    CONSTRAINT chk_email_envios_intentos CHECK (intentos >= 0)
);

CREATE INDEX idx_email_envios_estado ON email_envios (estado, intentos);

CREATE TABLE password_reset_tokens (
    id          BIGSERIAL PRIMARY KEY,
    usuario_id  BIGINT      NOT NULL REFERENCES usuarios (id) ON DELETE CASCADE,
    token_hash  VARCHAR(64) NOT NULL,
    expira_en   TIMESTAMP   NOT NULL,
    usado_en    TIMESTAMP,
    creado_en   TIMESTAMP   NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT ux_password_reset_tokens_hash UNIQUE (token_hash)
);

CREATE INDEX idx_password_reset_tokens_usuario ON password_reset_tokens (usuario_id);
