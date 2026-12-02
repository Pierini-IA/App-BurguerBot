package com.dioburger.inbox;

/**
 * Resultado del envío de un mensaje saliente del inbox por Meta (ADR-015). Los entrantes y
 * los de sistema no tienen estado de envío.
 */
public enum EstadoEnvio {
    /** Meta lo aceptó (o se envió en dry-run). */
    ENVIADO,
    /** Meta lo rechazó: por ejemplo, fuera de la ventana de 24 h de WhatsApp o token vencido. */
    FALLIDO
}
