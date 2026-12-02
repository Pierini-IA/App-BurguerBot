package com.dioburger.inbox;

/**
 * Quién escribió un mensaje del inbox.
 */
public enum AutorMensaje {
    CLIENTE,
    BOT,
    HUMANO,
    /** Aviso del sistema que ve el panel y no el cliente (derivación, devolución automática). ADR-015. */
    SISTEMA
}
