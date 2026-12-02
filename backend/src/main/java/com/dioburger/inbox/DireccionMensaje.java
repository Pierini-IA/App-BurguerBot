package com.dioburger.inbox;

/**
 * Sentido de un mensaje del inbox respecto del local.
 */
public enum DireccionMensaje {
    /** Lo mandó el cliente. */
    ENTRANTE,
    /** Lo mandó el local (el bot o una persona). */
    SALIENTE,
    /** Aviso interno del panel: no sale hacia el cliente (ADR-015). */
    SISTEMA
}
