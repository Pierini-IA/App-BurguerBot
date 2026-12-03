-- ADR-021: cobro con Mercado Pago dentro del chat (Checkout Pro, un link por pedido).

-- 1. Cuenta de Mercado Pago de cada local. Se guarda igual que las credenciales de Meta (V9):
--    en texto en la base y nunca se devuelve al front (solo "conectado" y los últimos 4).
--    La plata va directo a la cuenta del local: Platto no la toca.
CREATE TABLE mercado_pago_cuentas (
    id              BIGSERIAL PRIMARY KEY,
    local_id        BIGINT       NOT NULL UNIQUE REFERENCES locales (id),
    access_token    VARCHAR(500) NOT NULL,
    -- Clave secreta de los webhooks (Tus integraciones › Webhooks). Sin ella no se valida la
    -- firma x-signature, pero igual se consulta el pago a la API antes de marcar nada.
    webhook_secret  VARCHAR(500),
    activo          BOOLEAN      NOT NULL DEFAULT TRUE,
    actualizado_en  TIMESTAMP    NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE mercado_pago_cuentas IS
'Credenciales de Mercado Pago de cada local (ADR-021). El access token es secreto: no se expone en la API.';

-- 2. Pago de cada pedido por Mercado Pago.
--    mp_referencia = external_reference de la preferencia: aleatoria y única, para que nadie
--    pueda adivinar a qué pedido apunta un pago (no es el id del pedido).
ALTER TABLE pedidos ADD COLUMN mp_referencia VARCHAR(64);
ALTER TABLE pedidos ADD COLUMN mp_preference_id VARCHAR(100);
ALTER TABLE pedidos ADD COLUMN mp_payment_id VARCHAR(50);
ALTER TABLE pedidos ADD COLUMN link_pago TEXT;
ALTER TABLE pedidos ADD COLUMN pagado_en TIMESTAMP;

CREATE UNIQUE INDEX IF NOT EXISTS uq_pedidos_mp_referencia
    ON pedidos (mp_referencia)
    WHERE mp_referencia IS NOT NULL;

-- 3. MedioPago.MERCADO_PAGO: pedidos.medio_pago es VARCHAR(20) sin CHECK ni tipo enum
--    (V1), así que el valor nuevo entra sin tocar el esquema.
