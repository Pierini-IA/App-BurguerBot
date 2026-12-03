package com.dioburger.exception;

/**
 * La mesa no admite la operación en su estado actual: pedir la cuenta o cobrar una mesa libre,
 * mover a una mesa ocupada, entregar una comanda que no está lista, o borrar/deshabilitar una
 * mesa con la cuenta abierta. Se responde 409 Conflict.
 *
 * <p>Ver docs/DECISIONS.md (ADR-019).
 */
public class MesaOcupadaException extends RuntimeException {

    public MesaOcupadaException(String message) {
        super(message);
    }
}
