package com.dioburger.inbox;

/**
 * Quién atiende una conversación del inbox (ADR-013).
 */
public enum EstadoConversacion {
    /** Responde el bot (estado por defecto). */
    BOT,
    /** La tomó una persona desde el panel: el bot guarda los mensajes pero no contesta. */
    HUMANO
}
