package com.dioburger.exception;

/**
 * La reserva no admite la operación en su estado actual (por ejemplo, cancelar una reserva
 * FINALIZADA o registrar el gasto de una CANCELADA). Se responde 409 Conflict.
 *
 * <p>Ver docs/DECISIONS.md (ADR-012).
 */
public class EstadoReservaInvalidoException extends RuntimeException {

    public EstadoReservaInvalidoException(String message) {
        super(message);
    }
}
