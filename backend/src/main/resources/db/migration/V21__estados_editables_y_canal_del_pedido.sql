-- ============================================================================
-- V21 - Estados de pedido editables v1, canal del pedido y rubro del local (ADR-017)
--
-- Las fases del pedido siguen siendo el enum de siempre (pedidos.estado): la máquina de
-- estados (ADR-007/015), el stock (ADR-008) y los reportes (L8) no cambian. Cada local edita,
-- por fase, cómo se ve y qué hace: nombre visible, color (token de una paleta cerrada), aviso
-- al cliente por el canal en que pidió (on/off + texto) y si el paso se saltea. Qué fases se
-- pueden saltear y qué transiciones existen lo decide el sistema, no esta tabla.
--
-- Los locales existentes quedan con la plantilla "Clásico" (= el comportamiento previo).
-- Un local sin filas (por ejemplo, uno creado por el seed después de esta migración) también
-- se lee como Clásico: el servicio completa las fases que falten con esos valores.
-- ============================================================================

CREATE TABLE estados_local (
    id           BIGSERIAL    PRIMARY KEY,
    local_id     BIGINT       NOT NULL REFERENCES locales(id) ON DELETE CASCADE,
    -- Fase del sistema = valor de pedidos.estado (CONFIRMADO no es fase: ADR-015).
    fase         VARCHAR(20)  NOT NULL,
    nombre       VARCHAR(30)  NOT NULL,
    -- Token de la paleta accesible (no un hex libre).
    color        VARCHAR(20)  NOT NULL,
    aviso_activo BOOLEAN      NOT NULL DEFAULT FALSE,
    aviso_texto  VARCHAR(300),
    salteado     BOOLEAN      NOT NULL DEFAULT FALSE,
    actualizado_en TIMESTAMP  NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT uq_estados_local_fase UNIQUE (local_id, fase),
    CONSTRAINT chk_estados_local_fase CHECK (fase IN
        ('PENDIENTE', 'EN_PREPARACION', 'LISTO', 'EN_CAMINO', 'ENTREGADO', 'CANCELADO')),
    -- Solo se saltean los pasos opcionales; el resto lo valida además el servicio.
    CONSTRAINT chk_estados_local_salteable CHECK (NOT salteado OR fase IN ('EN_PREPARACION', 'LISTO', 'EN_CAMINO'))
);

-- Rubro del local (informativo: con él se eligió la plantilla al darlo de alta).
ALTER TABLE locales ADD COLUMN rubro VARCHAR(30);

-- Canal por el que entró el pedido, para avisarle al cliente por el mismo (ChannelName).
-- NULL = cargado en el panel o en el mostrador. El id del cliente en ese canal ya está en
-- clientes.telefono (teléfono en WhatsApp, IGSID/PSID en Instagram/Messenger, ADR-016).
ALTER TABLE pedidos ADD COLUMN canal VARCHAR(20);
ALTER TABLE pedidos ADD CONSTRAINT chk_pedidos_canal
    CHECK (canal IS NULL OR canal IN ('WHATSAPP', 'INSTAGRAM_DM', 'MESSENGER'));

-- Backfill del canal de los pedidos del bot: el de la conversación del inbox de ese cliente en
-- ese local (la más reciente si hubiera varias); si no hay conversación, WhatsApp, que era el
-- único canal de pedidos antes de ADR-016 (aproximación documentada en ADR-017).
UPDATE pedidos p
SET canal = COALESCE(
        (SELECT ic.canal
           FROM inbox_conversaciones ic
           JOIN clientes c ON c.id = p.cliente_id
          WHERE ic.local_id = p.local_id
            AND ic.cliente_externo_id = c.telefono
            AND ic.canal IN ('WHATSAPP', 'INSTAGRAM_DM', 'MESSENGER')
          ORDER BY ic.ultimo_mensaje_en DESC
          LIMIT 1),
        'WHATSAPP')
WHERE p.origen_pedido = 'BOT';

-- Plantilla Clásico para todos los locales existentes: mismos nombres que el panel, avisos
-- donde antes salía el webhook a n8n (listo para retirar y en camino), ningún paso salteado.
INSERT INTO estados_local (local_id, fase, nombre, color, aviso_activo, aviso_texto, salteado)
SELECT l.id, f.fase, f.nombre, f.color, f.aviso_activo, f.aviso_texto, FALSE
FROM locales l
CROSS JOIN (VALUES
    ('PENDIENTE',      'Pendiente',      'gris',    FALSE, NULL),
    ('EN_PREPARACION', 'En preparación', 'dorado',  FALSE, '¡Hola {nombre}! Ya estamos preparando tu pedido #{numero}.'),
    ('LISTO',          'Listo',          'verde',   TRUE,  '¡Hola {nombre}! Tu pedido #{numero} ya está listo para retirar en {local}.'),
    ('EN_CAMINO',      'En camino',      'violeta', TRUE,  '¡Hola {nombre}! Tu pedido #{numero} ya salió para tu casa.'),
    ('ENTREGADO',      'Entregado',      'apagado', FALSE, '¡Gracias por tu pedido, {nombre}! Que lo disfrutes.'),
    ('CANCELADO',      'Cancelado',      'rojo',    FALSE, 'Hola {nombre}, tu pedido #{numero} fue cancelado. Cualquier duda, escribinos.')
) AS f(fase, nombre, color, aviso_activo, aviso_texto)
ON CONFLICT (local_id, fase) DO NOTHING;
