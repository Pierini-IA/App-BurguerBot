package com.dioburger.inbox;

/**
 * Evento de aplicación que {@link InboxService} publica dentro de la transacción; lo envía
 * {@link InboxEventosListener} por WebSocket recién cuando la transacción confirma.
 *
 * @param telefonoLocal teléfono del local (arma el topic {@code /topic/inbox/{telefonoLocal}})
 * @param evento        payload que recibe el panel
 */
public record InboxEventoPublicado(String telefonoLocal, InboxDTO.Evento evento) {
}
