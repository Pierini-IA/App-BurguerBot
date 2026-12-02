package com.dioburger.inbox;

import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.LocalDateTime;

/**
 * Devolución automática al bot (ADR-015): una conversación en HUMANO sin actividad del local
 * (la toma o la última respuesta a mano) por más de {@code app.inbox.devolucion-automatica-minutos}
 * (default 120) vuelve sola al bot, con un aviso de sistema en el historial ("Volvió al bot por
 * inactividad") y el evento de WebSocket de siempre. {@code 0} la apaga (los tests la apagan).
 *
 * <p>Corre cada minuto. Cada conversación se devuelve en su propia transacción, con la fila
 * bloqueada: si alguien respondió justo entre la búsqueda y el cambio, no se toca. Un error
 * en una no corta al resto. Como el resto de los programados (ADR-014), asume una instancia;
 * con varias, el bloqueo de fila evita devolver dos veces la misma.</p>
 */
@Component
@Slf4j
public class DevolucionAutomaticaInbox {

    private final InboxService inboxService;
    private final int minutos;

    public DevolucionAutomaticaInbox(InboxService inboxService,
                                     @Value("${app.inbox.devolucion-automatica-minutos:120}") int minutos) {
        this.inboxService = inboxService;
        this.minutos = minutos;
    }

    @Scheduled(fixedDelayString = "${app.inbox.devolucion-automatica-intervalo-ms:60000}",
            initialDelayString = "${app.inbox.devolucion-automatica-intervalo-ms:60000}")
    public void programada() {
        ejecutar(LocalDateTime.now());
    }

    /**
     * Devuelve al bot las conversaciones inactivas a {@code ahora}.
     *
     * @return cuántas devolvió (0 si está apagada)
     */
    public int ejecutar(LocalDateTime ahora) {
        if (minutos <= 0) {
            return 0;
        }
        LocalDateTime limite = ahora.minusMinutes(minutos);
        int devueltas = 0;
        for (Long id : inboxService.conversacionesInactivas(limite)) {
            try {
                if (inboxService.devolverPorInactividad(id, limite)) {
                    devueltas++;
                }
            } catch (Exception e) {
                log.warn("⚠️ No se pudo devolver al bot la conversación {}: {}", id, e.getMessage());
            }
        }
        if (devueltas > 0) {
            log.info("🤖 Devolución automática: {} conversación(es) volvieron al bot", devueltas);
        }
        return devueltas;
    }
}
