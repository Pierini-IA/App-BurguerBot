-- ADR-024: ubica en el mapa del salón las mesas de los locales de demo en bases que ya existían
-- antes de V28 (local y Render). En una base nueva no hace nada: Flyway corre antes del seed y
-- todavía no hay locales; ahí las posiciones salen de data/initial-data.json (DataInitializer).
--
-- Reglas:
-- - Los locales de demo se identifican por teléfono (único en locales).
-- - Solo se tocan locales donde NINGUNA mesa tiene posición: un mapa que un admin ya armó,
--   aunque sea a medias, no se pisa.
-- - Solo se ubican las mesas cuyo número está en la tabla de abajo; las que agregó un admin
--   quedan sin ubicar.
--
-- Mantener igual a las mesas de data/initial-data.json (lo verifica DemoMapaSeedTest).
-- Grilla de 24 x 16 (pos_x 0-23, pos_y 0-15); se usa la esquina superior izquierda con filas
-- vacías como pasillo entre grupos. 2 lugares = REDONDA, 4 = CUADRADA, 6 u 8 = RECTANGULAR.

UPDATE mesas m
SET pos_x = d.pos_x,
    pos_y = d.pos_y,
    forma = d.forma,
    sector = d.sector
FROM (VALUES
    -- Burger Express Centro
    ('+5491112345678', 3, 0, 0, 'CUADRADA', 'Salón'),
    ('+5491112345678', 4, 1, 0, 'CUADRADA', 'Salón'),
    ('+5491112345678', 1, 0, 2, 'REDONDA', 'Vereda'),
    ('+5491112345678', 2, 1, 2, 'REDONDA', 'Vereda'),
    -- Dio Burger & Pizza Palermo
    ('+5491187654321', 4, 0, 0, 'CUADRADA', 'Salón'),
    ('+5491187654321', 5, 1, 0, 'CUADRADA', 'Salón'),
    ('+5491187654321', 6, 2, 0, 'CUADRADA', 'Salón'),
    ('+5491187654321', 7, 0, 2, 'RECTANGULAR', 'Salón'),
    ('+5491187654321', 8, 2, 2, 'RECTANGULAR', 'Salón'),
    ('+5491187654321', 1, 0, 4, 'REDONDA', 'Vereda'),
    ('+5491187654321', 2, 1, 4, 'REDONDA', 'Vereda'),
    ('+5491187654321', 3, 2, 4, 'REDONDA', 'Vereda'),
    -- Dio Gourmet Recoleta
    ('+5491198765432', 5, 0, 0, 'CUADRADA', 'Salón'),
    ('+5491198765432', 6, 1, 0, 'CUADRADA', 'Salón'),
    ('+5491198765432', 7, 2, 0, 'CUADRADA', 'Salón'),
    ('+5491198765432', 8, 3, 0, 'CUADRADA', 'Salón'),
    ('+5491198765432', 9, 0, 2, 'RECTANGULAR', 'Salón'),
    ('+5491198765432', 10, 1, 2, 'RECTANGULAR', 'Salón'),
    ('+5491198765432', 11, 3, 2, 'RECTANGULAR', 'Salón'),
    ('+5491198765432', 12, 0, 4, 'RECTANGULAR', 'Salón'),
    ('+5491198765432', 13, 2, 4, 'RECTANGULAR', 'Salón'),
    ('+5491198765432', 1, 0, 6, 'REDONDA', 'Vereda'),
    ('+5491198765432', 2, 1, 6, 'REDONDA', 'Vereda'),
    ('+5491198765432', 3, 2, 6, 'REDONDA', 'Vereda'),
    ('+5491198765432', 4, 3, 6, 'REDONDA', 'Vereda')
) AS d (telefono, numero, pos_x, pos_y, forma, sector)
JOIN locales l ON l.telefono = d.telefono
WHERE m.local_id = l.id
  AND m.numero = d.numero
  AND NOT EXISTS (
      SELECT 1 FROM mesas o
      WHERE o.local_id = l.id
        AND (o.pos_x IS NOT NULL OR o.pos_y IS NOT NULL)
  );
