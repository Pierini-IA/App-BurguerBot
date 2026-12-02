package com.dioburger.exception;

/**
 * La transición existe en la máquina de estados, pero el rol que la pide no tiene permiso
 * (ej. COCINA intentando ENTREGADO). Se responde 403 con un mensaje que explica qué rol puede.
 *
 * <p>Ver docs/DECISIONS.md (ADR-007).
 */
public class TransicionNoPermitidaException extends RuntimeException {

    public TransicionNoPermitidaException(String message) {
        super(message);
    }
}
