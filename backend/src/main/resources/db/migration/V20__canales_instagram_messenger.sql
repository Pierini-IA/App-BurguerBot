-- ============================================================================
-- V20 - Instagram Direct y Messenger como canales de pedido (ADR-016)
--
-- 1. Configuración por local:
--    - ig_account_id: ID de la cuenta profesional de Instagram (no es secreto). Si está
--      cargado, el webhook de Instagram descarta eventos de otra cuenta.
--    - El envío por Messenger e Instagram Direct usa el token de la página que ya existía
--      (fb_page_access_token, V9) y fb_page_id; no hace falta otro token.
--    - Interruptores por canal, apagados por defecto: el local los prende cuando conecta
--      la página en Meta. El interruptor general del bot (bot_activo) sigue mandando.
-- 2. Inbox: el CHECK de canal suma INSTAGRAM_DM y MESSENGER.
-- ============================================================================

ALTER TABLE configuracion_local
    ADD COLUMN ig_account_id VARCHAR(100),
    ADD COLUMN instagram_dm_activo BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN messenger_activo BOOLEAN NOT NULL DEFAULT FALSE;

COMMENT ON COLUMN configuracion_local.ig_account_id IS
'ID de la cuenta profesional de Instagram vinculada a la página (Instagram Direct, ADR-016)';
COMMENT ON COLUMN configuracion_local.instagram_dm_activo IS
'Si el bot atiende los mensajes directos de Instagram (ADR-016)';
COMMENT ON COLUMN configuracion_local.messenger_activo IS
'Si el bot atiende los mensajes de Messenger de la página (ADR-016)';

ALTER TABLE inbox_conversaciones DROP CONSTRAINT chk_inbox_conversacion_canal;
ALTER TABLE inbox_conversaciones
    ADD CONSTRAINT chk_inbox_conversacion_canal
    CHECK (canal IN ('WHATSAPP', 'INSTAGRAM_COMMENT', 'FACEBOOK_COMMENT', 'INSTAGRAM_DM', 'MESSENGER'));
