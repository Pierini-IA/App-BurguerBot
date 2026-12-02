package com.dioburger.event;

import com.dioburger.channels.ChannelName;

import java.time.LocalDateTime;

/**
 * Evento de dominio: el bot no pudo responderle bien a un cliente (ADR-014).
 *
 * <p>Lo publica el motor del bot (o el webhook, si el procesamiento explota) en el mismo punto
 * donde se captura el error, sin saber nada de emails. Un listener de la capa de mail avisa al
 * administrador del local.
 *
 * <p>A propósito no lleva datos del cliente (ni teléfono, ni nombre, ni el texto del mensaje):
 * solo el canal y la hora. El detalle técnico va al log, no al email.
 *
 * @param localId local (tenant) al que le escribieron
 * @param canal   canal por el que entró el mensaje ({@code null} si no se conoce)
 * @param tipo    qué falló
 * @param momento hora argentina del fallo ({@code ZonaHoraria.ahora()})
 */
public record BotErrorEvent(
        Long localId,
        ChannelName canal,
        Tipo tipo,
        LocalDateTime momento
) {

    /** Tipos de falla. Cada uno tiene su propio dedupe por hora. */
    public enum Tipo {
        /** El modelo (OpenAI) no respondió: API key ausente, error HTTP, timeout o respuesta vacía. */
        MODELO_NO_RESPONDE,
        /** El loop de tool-calling llegó al máximo de iteraciones sin una respuesta final. */
        MAX_ITERACIONES,
        /** Excepción inesperada procesando el mensaje (base, imagen...). */
        PROCESAMIENTO,
        /** El bot armó la respuesta pero Meta rechazó el envío (token vencido, ventana de 24 h...). */
        ENVIO_META;

        /** Texto legible para el email. */
        public String descripcion() {
            return switch (this) {
                case MODELO_NO_RESPONDE -> "El modelo de IA no respondió (clave de OpenAI, cuota o servicio caído)";
                case MAX_ITERACIONES -> "El bot se trabó armando la respuesta (demasiados pasos)";
                case PROCESAMIENTO -> "Error inesperado al procesar el mensaje";
                case ENVIO_META -> "Meta no aceptó la respuesta del bot (no le llegó al cliente)";
            };
        }
    }
}
