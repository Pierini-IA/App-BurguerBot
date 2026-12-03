package com.dioburger.caja;

/**
 * La caja no admite la operación en su estado: abrir con otra ya abierta, o cargar un
 * movimiento / cerrar sin caja abierta. Se responde 409 Conflict (ver {@link CajaController}).
 */
public class CajaEstadoInvalidoException extends RuntimeException {

    public CajaEstadoInvalidoException(String message) {
        super(message);
    }
}
