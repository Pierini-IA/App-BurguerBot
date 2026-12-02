package com.dioburger.inbox;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

/**
 * Publica los eventos del inbox en {@code /topic/inbox/{telefonoLocal}} (ADR-013).
 *
 * <p>Después del commit: si la transacción se revierte, el panel no ve un mensaje que no
 * quedó guardado. Sin transacción activa se envía igual ({@code fallbackExecution}).</p>
 *
 * <p>La suscripción a ese topic la autoriza {@code StompAuthChannelInterceptor}: solo ADMIN
 * del mismo local o SUPERADMIN (ADR-009).</p>
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class InboxEventosListener {

    private final SimpMessagingTemplate messagingTemplate;

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    public void enviar(InboxEventoPublicado publicado) {
        String topic = InboxService.TOPIC_PREFIJO + publicado.telefonoLocal();
        try {
            messagingTemplate.convertAndSend(topic, publicado.evento());
        } catch (Exception e) {
            // El panel se resincroniza al recargar; que falle el WebSocket no rompe el flujo.
            log.warn("⚠️ No se pudo emitir el evento del inbox a {}: {}", topic, e.getMessage());
        }
    }
}
