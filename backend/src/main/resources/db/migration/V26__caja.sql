-- ADR-022: caja. Un "turno de caja" se abre con un monto inicial, durante el turno se cargan
-- ingresos y egresos de efectivo a mano, y al cerrar se cuenta el efectivo y se guarda la
-- diferencia contra lo esperado.
--
-- Las ventas NO se copian acá: el resumen se calcula con los pedidos del local cuyo momento de
-- pago cae en la ventana del turno (abierta_en → cerrada_en). Al cerrar, los totales se
-- congelan en las columnas de resumen para que editar un pedido después no cambie un turno
-- cerrado.

CREATE TABLE cajas (
    id                 BIGSERIAL     PRIMARY KEY,
    local_id           BIGINT        NOT NULL REFERENCES locales(id) ON DELETE CASCADE,
    abierta_en         TIMESTAMP     NOT NULL,
    abierta_por        VARCHAR(100)  NOT NULL,
    monto_inicial      DECIMAL(12,2) NOT NULL,
    -- Cierre. Todo NULL = la caja sigue abierta.
    cerrada_en         TIMESTAMP,
    cerrada_por        VARCHAR(100),
    efectivo_contado   DECIMAL(12,2),
    -- efectivo_contado − efectivo_esperado: negativo = faltante, positivo = sobrante.
    diferencia         DECIMAL(12,2),
    observaciones      VARCHAR(500),
    -- Resumen congelado al cerrar (NULL mientras está abierta: se calcula en vivo).
    total_ventas       DECIMAL(12,2),
    propinas           DECIMAL(12,2),
    ingresos           DECIMAL(12,2),
    egresos            DECIMAL(12,2),
    efectivo_esperado  DECIMAL(12,2),
    pedidos            INTEGER,
    -- JSON: [{"medioPago":"EFECTIVO","cantidad":3,"total":45000.00}, ...]
    ventas_por_medio   TEXT,

    CONSTRAINT chk_cajas_monto_inicial CHECK (monto_inicial >= 0),
    CONSTRAINT chk_cajas_efectivo_contado CHECK (efectivo_contado IS NULL OR efectivo_contado >= 0),
    CONSTRAINT chk_cajas_cierre CHECK (
        (cerrada_en IS NULL AND efectivo_contado IS NULL)
        OR (cerrada_en IS NOT NULL AND efectivo_contado IS NOT NULL AND cerrada_en >= abierta_en)
    )
);

-- Como mucho UNA caja abierta por local.
CREATE UNIQUE INDEX uq_cajas_una_abierta_por_local
    ON cajas (local_id)
    WHERE cerrada_en IS NULL;

-- Historial: turnos del local por fecha de apertura.
CREATE INDEX idx_cajas_local_abierta_en ON cajas (local_id, abierta_en DESC);

CREATE TABLE caja_movimientos (
    id          BIGSERIAL     PRIMARY KEY,
    caja_id     BIGINT        NOT NULL REFERENCES cajas(id) ON DELETE CASCADE,
    -- INGRESO (cambio, aporte) | EGRESO (pago a proveedor, retiro)
    tipo        VARCHAR(10)   NOT NULL,
    monto       DECIMAL(12,2) NOT NULL,
    concepto    VARCHAR(200)  NOT NULL,
    creado_en   TIMESTAMP     NOT NULL,
    creado_por  VARCHAR(100)  NOT NULL,

    CONSTRAINT chk_caja_movimientos_tipo CHECK (tipo IN ('INGRESO', 'EGRESO')),
    CONSTRAINT chk_caja_movimientos_monto CHECK (monto > 0)
);

CREATE INDEX idx_caja_movimientos_caja ON caja_movimientos (caja_id, creado_en);
