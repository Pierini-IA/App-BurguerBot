-- V13 (L10 personalización del bot por local, ADR-010).
-- Configuración tipada del bot (voz, mensajes, datos del negocio) guardada como JSONB en la
-- configuración del local. El contenido lo valida el backend (PersonalizacionBotDTO, con
-- límites de largo por campo): nunca es un prompt libre. '{}' = todo en default.
ALTER TABLE configuracion_local
    ADD COLUMN personalizacion JSONB NOT NULL DEFAULT '{}'::jsonb;
