package com.dioburger.inbox;

import com.dioburger.channels.ChannelName;
import com.dioburger.channels.ChannelRegistryService;
import com.dioburger.channels.ResultadoEnvio;
import com.dioburger.model.entity.Local;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

/**
 * Lo que hace la tool {@code derivar_a_humano} del bot (ADR-015), fuera de cualquier
 * transacción: primero pasa la conversación a HUMANO sin dueño ({@link InboxService}, que
 * publica el evento del inbox) y después le manda al cliente un aviso fijo por el canal, que
 * queda en el historial como mensaje del bot.
 *
 * <p>El aviso lo manda esta clase y no el modelo: con la conversación ya en HUMANO, el webhook
 * descarta la respuesta final del bot (vuelve a mirar el estado antes de enviar), así que el
 * cliente recibe un único mensaje, siempre el mismo.</p>
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class DerivacionHumanoService {

    /** Lo que recibe el cliente cuando el bot deriva la conversación. */
    public static final String AVISO_AL_CLIENTE =
            "Te va a responder una persona del local en cuanto pueda. ¡Gracias por la paciencia!";

    private final InboxService inboxService;
    private final ChannelRegistryService channelRegistry;

    /**
     * @param canal     canal de la conversación
     * @param clienteId teléfono del cliente (WhatsApp) o su IGSID/PSID (Instagram/Messenger)
     * @param nombre    nombre del cliente si se conoce
     * @param motivo    motivo corto que eligió el modelo (queda como aviso interno en el panel)
     */
    public Resultado derivar(Local local, ChannelName canal, String clienteId, String nombre, String motivo) {
        boolean derivada = inboxService.derivarAHumano(local, canal, clienteId, motivo);
        if (!derivada) {
            // Ya estaba en manos de una persona: no se manda otro aviso.
            return new Resultado(false, false);
        }

        ResultadoEnvio envio;
        try {
            envio = channelRegistry.getAdapter(canal).send(clienteId, AVISO_AL_CLIENTE, local.getConfiguracion());
        } catch (Exception e) {
            envio = ResultadoEnvio.fallido(e.getMessage());
        }
        boolean enviado = envio != null && envio.enviado();
        if (!enviado) {
            log.warn("⚠️ No se pudo avisar al cliente de la derivación (local {}): {}",
                    local.getId(), envio != null ? envio.error() : "sin resultado");
        }
        try {
            inboxService.registrarRespuestaBot(local, canal, clienteId, nombre, AVISO_AL_CLIENTE,
                    enviado ? EstadoEnvio.ENVIADO : EstadoEnvio.FALLIDO);
        } catch (Exception e) {
            log.warn("⚠️ No se pudo registrar el aviso de derivación en el inbox del local {}: {}",
                    local.getId(), e.getMessage());
        }
        return new Resultado(true, enviado);
    }

    /**
     * @param derivada     true si la conversación pasó a HUMANO ahora (false si ya lo estaba)
     * @param avisoEnviado true si el aviso al cliente salió por Meta
     */
    public record Resultado(boolean derivada, boolean avisoEnviado) {
    }
}
