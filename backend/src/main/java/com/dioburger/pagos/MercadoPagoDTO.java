package com.dioburger.pagos;

import jakarta.validation.constraints.Size;

/**
 * DTOs de la conexión con Mercado Pago del local (ADR-021).
 *
 * <p>El access token nunca vuelve al front: el GET devuelve {@code conectado} y los últimos 4
 * caracteres.</p>
 */
public final class MercadoPagoDTO {

    private MercadoPagoDTO() {
    }

    /**
     * Estado de la conexión ({@code GET /api/local/mercado-pago}).
     *
     * @param conectado                hay un access token guardado
     * @param activo                   el bot ofrece Mercado Pago (conectado y prendido)
     * @param tokenUltimos4            últimos 4 caracteres del token, para reconocerlo; null si no hay
     * @param webhookSecretConfigurado hay clave secreta para validar la firma de los webhooks
     */
    public record Conexion(boolean conectado, boolean activo, String tokenUltimos4,
                           boolean webhookSecretConfigurado) {
    }

    /**
     * ¿Se puede cobrar con Mercado Pago? ({@code GET /api/local/mercado-pago/disponible}).
     *
     * @param activo conectado y prendido: el alta manual ofrece Mercado Pago
     */
    public record Disponibilidad(boolean activo) {
    }

    /**
     * Conectar o editar ({@code PUT /api/local/mercado-pago}). Campos null o vacíos = no cambiar.
     * La primera vez el access token es obligatorio.
     */
    public record Guardar(@Size(max = 500) String accessToken,
                          @Size(max = 500) String webhookSecret,
                          Boolean activo) {
    }
}
