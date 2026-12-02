package com.dioburger.mail;

/**
 * Tipos de email transaccional. Se guarda como texto en {@code email_envios.tipo}
 * (VARCHAR(40), sin CHECK): agregar un tipo no requiere migración.
 */
public enum TipoEmail {
    BIENVENIDA_USUARIO,
    BIENVENIDA_LOCAL,
    RECUPERAR_PASSWORD,
    // P1 (ADR-014)
    STOCK_BAJO,
    ERROR_BOT,
    RESUMEN_DIARIO,
    RESUMEN_SEMANAL,
    CONTACTO,
    CONTACTO_ACUSE
}
