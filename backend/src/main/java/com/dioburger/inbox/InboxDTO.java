package com.dioburger.inbox;

import com.dioburger.channels.ChannelName;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import java.time.LocalDateTime;
import java.util.List;

/** Contrato de {@code /api/local/inbox} y de los eventos de {@code /topic/inbox/{telefonoLocal}} (ADR-013). */
public final class InboxDTO {

    /** Largo máximo de una respuesta a mano (WhatsApp acepta hasta 4096 caracteres). */
    public static final int MAX_TEXTO_RESPUESTA = 4096;

    private InboxDTO() {
    }

    /**
     * Fila del listado y cabecera del detalle.
     *
     * @param tomadaPor   username de quien la tomó (null si la atiende el bot)
     * @param tomadaPorId id del usuario que la tomó, para que el front sepa si es suya
     *                    (HUMANO con {@code tomadaPorId} null = la derivó el bot y nadie la tomó)
     * @param ultimoMensajeClienteEn cuándo escribió el cliente por última vez (ADR-015)
     * @param fueraDeVentana chat privado (WhatsApp, Instagram, Messenger) y pasaron más de 24 h desde el último mensaje del cliente:
     *                       Meta no acepta respuestas libres (ADR-015). Siempre false en comentarios.
     */
    public record Conversacion(
            Long id,
            ChannelName canal,
            String clienteId,
            String clienteNombre,
            EstadoConversacion estado,
            Long tomadaPorId,
            String tomadaPor,
            LocalDateTime tomadaEn,
            String ultimoMensaje,
            AutorMensaje ultimoMensajeAutor,
            LocalDateTime ultimoMensajeEn,
            int noLeidos,
            LocalDateTime ultimoMensajeClienteEn,
            boolean fueraDeVentana
    ) {
    }

    /**
     * Un mensaje de la conversación. {@code usuario} es el username de quien respondió a mano.
     * {@code estadoEnvio}: solo salientes, ENVIADO o FALLIDO (Meta rechazó el envío); null en
     * entrantes y en avisos de SISTEMA (ADR-015).
     */
    public record Mensaje(
            Long id,
            Long conversacionId,
            DireccionMensaje direccion,
            AutorMensaje autor,
            String texto,
            String usuario,
            LocalDateTime creadoEn,
            EstadoEnvio estadoEnvio
    ) {
    }

    /** Página del listado (sin exponer el {@code Page} de Spring). */
    public record Pagina(
            List<Conversacion> contenido,
            int pagina,
            int tamanio,
            long totalElementos,
            int totalPaginas
    ) {
    }

    /** Mensajes en orden cronológico; {@code hayAnteriores} habilita "cargar más". */
    public record Mensajes(
            List<Mensaje> mensajes,
            boolean hayAnteriores
    ) {
    }

    /** Body de {@code POST /{id}/responder}. */
    public record Respuesta(
            @NotBlank(message = "El mensaje no puede estar vacío")
            @Size(max = MAX_TEXTO_RESPUESTA, message = "El mensaje no puede superar los 4096 caracteres")
            String texto
    ) {
    }

    public enum TipoEvento {
        /** Llegó o salió un mensaje: viene la conversación actualizada y el mensaje. */
        MENSAJE_NUEVO,
        /** Cambió el estado (tomada, devuelta) o se marcó como leída: viene solo la conversación. */
        CONVERSACION_ACTUALIZADA
    }

    /** Evento que se publica en {@code /topic/inbox/{telefonoLocal}}. */
    public record Evento(
            TipoEvento tipo,
            Conversacion conversacion,
            Mensaje mensaje
    ) {
    }
}
