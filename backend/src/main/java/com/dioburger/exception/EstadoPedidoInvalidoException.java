package com.dioburger.exception;

/**
 * El pedido no admite la operación pedida en su estado actual: transición inexistente en la
 * máquina de estados (ej. ENTREGADO → EN_PREPARACION), mismo estado, modalidad incompatible
 * o modificación de un pedido que ya no está PENDIENTE. Se responde 409 Conflict.
 *
 * <p>Ver docs/DECISIONS.md (ADR-007).
 */
public class EstadoPedidoInvalidoException extends RuntimeException {

    public EstadoPedidoInvalidoException(String message) {
        super(message);
    }
}
