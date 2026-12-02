-- V12 (L4 stock y recetas, ADR-008).
-- 1) Umbral opcional de "stock bajo" por ingrediente. NULL = sin alerta.
-- 2) El stock nunca puede ser negativo. La versión anterior de descontarStock(producto, cantidad)
--    no validaba suficiencia, así que una base existente puede tener valores negativos:
--    se normalizan a 0 antes de agregar el CHECK (si no, la migración falla).
ALTER TABLE ingredientes ADD COLUMN stock_minimo DECIMAL(10, 2);

UPDATE ingredientes SET stock_actual = 0 WHERE stock_actual < 0;

ALTER TABLE ingredientes
    ADD CONSTRAINT chk_ingredientes_stock_actual_no_negativo CHECK (stock_actual >= 0);
ALTER TABLE ingredientes
    ADD CONSTRAINT chk_ingredientes_stock_minimo_no_negativo CHECK (stock_minimo IS NULL OR stock_minimo >= 0);
