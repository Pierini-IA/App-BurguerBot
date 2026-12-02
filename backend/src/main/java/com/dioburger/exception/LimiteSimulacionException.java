package com.dioburger.exception;

/**
 * El local ya usó todas las pruebas del simulador del bot del día (ADR-015). Se responde
 * 429 Too Many Requests.
 */
public class LimiteSimulacionException extends RuntimeException {

    public LimiteSimulacionException(String message) {
        super(message);
    }
}
