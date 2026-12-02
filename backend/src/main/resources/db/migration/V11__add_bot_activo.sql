-- V11: interruptor del bot por local (L9).
-- Pausado = el webhook de Meta recibe el evento y responde 200, pero el bot no contesta.
ALTER TABLE configuracion_local ADD COLUMN bot_activo BOOLEAN NOT NULL DEFAULT TRUE;
