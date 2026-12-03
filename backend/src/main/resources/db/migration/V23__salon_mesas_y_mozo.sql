-- ADR-019: salón. El mozo toma pedidos en la mesa; cada envío a cocina es un pedido nuevo
-- (una "comanda") atado a la mesa, y la cuenta es la suma de las comandas abiertas.

-- 1. Sesión actual de la mesa. Todo NULL = mesa LIBRE; abierta_en con valor = OCUPADA;
--    cuenta_pedida_en con valor = CUENTA_PEDIDA. Al cobrar o mover se vuelven a NULL.
ALTER TABLE mesas ADD COLUMN abierta_en TIMESTAMP;
ALTER TABLE mesas ADD COLUMN comensales INTEGER;
ALTER TABLE mesas ADD COLUMN cuenta_pedida_en TIMESTAMP;
ALTER TABLE mesas ADD COLUMN mozo VARCHAR(100);
ALTER TABLE mesas ADD CONSTRAINT chk_mesas_comensales CHECK (comensales IS NULL OR comensales >= 1);

-- 2. Comandas: el pedido apunta a su mesa. cuenta_cerrada_en = cuándo se cobró la cuenta
--    (NULL = comanda abierta). La propina se guarda en la última comanda de la cuenta y no
--    forma parte del total.
ALTER TABLE pedidos ADD COLUMN mesa_id BIGINT;
ALTER TABLE pedidos ADD CONSTRAINT fk_pedidos_mesa FOREIGN KEY (mesa_id) REFERENCES mesas (id);
ALTER TABLE pedidos ADD COLUMN cuenta_cerrada_en TIMESTAMP;
ALTER TABLE pedidos ADD COLUMN propina DECIMAL(10,2);
ALTER TABLE pedidos ADD CONSTRAINT chk_pedidos_propina CHECK (propina IS NULL OR propina >= 0);

-- Comandas abiertas de una mesa (lo que consulta la pantalla del salón todo el tiempo).
CREATE INDEX IF NOT EXISTS idx_pedidos_mesa_abiertas
    ON pedidos (mesa_id)
    WHERE mesa_id IS NOT NULL AND cuenta_cerrada_en IS NULL;

-- 3. Modalidad SALON y rol ROLE_MOZO: pedidos.modalidad y usuarios.rol son VARCHAR(20) sin
--    CHECK ni tipo enum, así que los valores nuevos entran sin tocar el esquema.
