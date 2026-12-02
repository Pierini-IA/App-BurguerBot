package com.dioburger.exception;

/**
 * La conversación no admite la operación en su estado actual (responder sin haberla tomado,
 * tomar una que ya atiende otra persona). Se responde 409 Conflict. Ver ADR-013.
 */
public class EstadoConversacionInvalidoException extends RuntimeException {

    public EstadoConversacionInvalidoException(String message) {
        super(message);
    }
}
