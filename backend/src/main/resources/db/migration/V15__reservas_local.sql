-- L7 — Reservas con local propio (ADR-012).
-- Hasta acá la reserva no guardaba el local: se derivaba de sus mesas, así que una reserva
-- sin mesas quedaba sin dueño y cada consulta por local hacía un JOIN que repetía filas.

-- 1. Columna nueva, nullable para poder backfillear.
ALTER TABLE reservas ADD COLUMN local_id BIGINT;

-- 2. Backfill desde las mesas asignadas (todas las mesas de una reserva son del mismo local).
UPDATE reservas r
SET local_id = (
    SELECT MIN(m.local_id)
    FROM reserva_mesas rm
    JOIN mesas m ON m.id = rm.mesa_id
    WHERE rm.reserva_id = r.id
);

-- 3. Reservas sin mesas: no tienen local derivable y ningún usuario de local podía verlas.
--    Se eliminan (sus filas de reserva_mesas no existen por definición).
DELETE FROM reservas WHERE local_id IS NULL;

-- 4. NOT NULL + FK + índice para las consultas por día.
ALTER TABLE reservas ALTER COLUMN local_id SET NOT NULL;
ALTER TABLE reservas
    ADD CONSTRAINT fk_reservas_local FOREIGN KEY (local_id) REFERENCES locales(id) ON DELETE CASCADE;
CREATE INDEX idx_reservas_local_hora ON reservas (local_id, hora_reserva);

-- 5. mesas.disponible deja de ser "ocupada ahora" (lo marcaban/desmarcaban las reservas) y pasa
--    a ser "habilitada para reservar". La ocupación se calcula por franja horaria. Las mesas que
--    quedaron en false por reservas viejas se vuelven a habilitar.
UPDATE mesas SET disponible = TRUE WHERE disponible = FALSE;
