-- V18: configuración por local de reservas y resúmenes por email (ADR-015).
--
-- duracion_reserva_minutos: cuánto ocupa una reserva sus mesas ([hora, hora + duración)).
--   Antes era global (app.reservas.duracion-minutos). Default 120, entre 15 y 480 minutos.
-- resumen_diario_activo / resumen_semanal_activo: el local puede apagar cada resumen.
--   Los locales existentes quedan con ambos prendidos (comportamiento previo).

ALTER TABLE configuracion_local
    ADD COLUMN duracion_reserva_minutos INTEGER NOT NULL DEFAULT 120,
    ADD COLUMN resumen_diario_activo BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN resumen_semanal_activo BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE configuracion_local
    ADD CONSTRAINT ck_configuracion_local_duracion_reserva
        CHECK (duracion_reserva_minutos BETWEEN 15 AND 480);

COMMENT ON COLUMN configuracion_local.duracion_reserva_minutos IS
    'Minutos que una reserva ocupa sus mesas (15 a 480, default 120)';
COMMENT ON COLUMN configuracion_local.resumen_diario_activo IS
    'Si el local recibe el resumen diario por email';
COMMENT ON COLUMN configuracion_local.resumen_semanal_activo IS
    'Si el local recibe el resumen semanal por email (además requiere REPORTES_AVANZADOS)';
