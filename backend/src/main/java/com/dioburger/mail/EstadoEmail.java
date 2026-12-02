package com.dioburger.mail;

/** Estado de un registro de {@code email_envios}. */
public enum EstadoEmail {
    /** Registrado, todavía no se intentó (o se está enviando). */
    PENDIENTE,
    /** El servidor SMTP lo aceptó (o, sin SMTP en dev, se logueó). */
    ENVIADO,
    /** Falló el último intento. Se reintenta si guarda el cuerpo y no llegó al tope. */
    FALLIDO
}
