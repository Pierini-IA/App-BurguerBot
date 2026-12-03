-- ADR-023: pantalla del mozo v2. PIN para entrar rápido, cuenta dividida y propinas por mozo.

-- 1. PIN del personal (mozo y mostrador). Hash BCrypt como la contraseña; NULL = sin PIN.
--    Que no se repita dentro del local lo valida la aplicación (es un hash con sal: no se
--    puede poner un UNIQUE).
ALTER TABLE usuarios ADD COLUMN pin_hash VARCHAR(100);

-- 2. Pagos de las cuentas del salón. Una fila por pago: una cuenta cobrada de una sola vez
--    tiene una fila; una cuenta dividida, una por parte. Las filas de una misma cuenta
--    comparten `cuenta`. La propina de la mesa va entera en la fila del pago más grande.
--    `mozo` es el que abrió la mesa; `cobrado_por`, el usuario que la cobró.
CREATE TABLE pagos_mesa (
    id BIGSERIAL PRIMARY KEY,
    local_id BIGINT NOT NULL REFERENCES locales (id) ON DELETE CASCADE,
    cuenta VARCHAR(36) NOT NULL,
    mesa_numero INTEGER NOT NULL,
    cerrada_en TIMESTAMP NOT NULL,
    medio_pago VARCHAR(20) NOT NULL,
    monto DECIMAL(10,2) NOT NULL,
    propina DECIMAL(10,2),
    total_cuenta DECIMAL(10,2) NOT NULL,
    mozo VARCHAR(100),
    cobrado_por VARCHAR(50),
    CONSTRAINT chk_pagos_mesa_monto CHECK (monto >= 0),
    CONSTRAINT chk_pagos_mesa_propina CHECK (propina IS NULL OR propina >= 0)
);

CREATE INDEX idx_pagos_mesa_local_cerrada ON pagos_mesa (local_id, cerrada_en);
CREATE INDEX idx_pagos_mesa_cuenta ON pagos_mesa (cuenta);

-- 3. Cuentas ya cobradas antes de esta migración: una fila por cuenta (mesa + momento del
--    cobro), con el medio de pago de sus comandas y la propina. No tienen mozo: antes no se
--    guardaba al cerrar la cuenta.
INSERT INTO pagos_mesa (local_id, cuenta, mesa_numero, cerrada_en, medio_pago, monto, propina, total_cuenta)
SELECT p.local_id,
       md5(CAST(p.mesa_id AS TEXT) || '|' || CAST(p.cuenta_cerrada_en AS TEXT)),
       m.numero,
       p.cuenta_cerrada_en,
       MAX(p.medio_pago),
       COALESCE(SUM(p.total), 0),
       SUM(p.propina),
       COALESCE(SUM(p.total), 0)
FROM pedidos p
JOIN mesas m ON m.id = p.mesa_id
WHERE p.mesa_id IS NOT NULL
  AND p.cuenta_cerrada_en IS NOT NULL
  AND p.estado <> 'CANCELADO'
GROUP BY p.local_id, p.mesa_id, m.numero, p.cuenta_cerrada_en;
