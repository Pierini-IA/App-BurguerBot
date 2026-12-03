-- ADR-024: mapa del salón. Cada mesa puede tener una celda en una grilla lógica de 24 columnas
-- x 16 filas (pos_x 0-23, pos_y 0-15). Las dos en NULL = mesa "sin ubicar" (el mozo la ve en
-- la lista, no en el mapa). forma es solo para el dibujo; sector agrupa ("Salón", "Vereda"...).

ALTER TABLE mesas ADD COLUMN pos_x INTEGER;
ALTER TABLE mesas ADD COLUMN pos_y INTEGER;
ALTER TABLE mesas ADD COLUMN forma VARCHAR(20) NOT NULL DEFAULT 'CUADRADA';
ALTER TABLE mesas ADD COLUMN sector VARCHAR(40);

ALTER TABLE mesas ADD CONSTRAINT chk_mesas_posicion CHECK (
    (pos_x IS NULL AND pos_y IS NULL)
    OR (pos_x BETWEEN 0 AND 23 AND pos_y BETWEEN 0 AND 15)
);
ALTER TABLE mesas ADD CONSTRAINT chk_mesas_forma CHECK (forma IN ('CUADRADA', 'REDONDA', 'RECTANGULAR'));

-- Dos mesas del mismo local no comparten celda. Los NULL no chocan entre sí (sin ubicar).
-- DEFERRABLE: "Guardar mapa" puede intercambiar dos mesas en la misma transacción; se valida
-- al commit y no fila por fila.
ALTER TABLE mesas ADD CONSTRAINT uq_mesas_posicion UNIQUE (local_id, pos_x, pos_y)
    DEFERRABLE INITIALLY DEFERRED;
