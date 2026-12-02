package com.dioburger.exception;

/**
 * El plan del local está inactivo o vencido → HTTP 402.
 *
 * <p>Extiende {@link IllegalStateException} por compatibilidad con el código que ya la
 * capturaba así (por ejemplo, el webhook de Meta).
 */
public class PlanInactivoException extends IllegalStateException {
    public PlanInactivoException(String message) {
        super(message);
    }
}
