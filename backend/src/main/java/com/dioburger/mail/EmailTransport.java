package com.dioburger.mail;

/**
 * Canal físico de salida de un email. Dos implementaciones:
 * {@link SmtpEmailTransport} (SMTP real) y {@link LogEmailTransport} (sin SMTP configurado,
 * solo en desarrollo: loguea y no falla). La elige {@link MailConfig}.
 */
public interface EmailTransport {

    /**
     * Envía un email HTML con alternativa en texto plano.
     *
     * @throws Exception si el envío falla (el llamador lo marca FALLIDO y lo reintenta)
     */
    void enviar(String destinatario, String asunto, String html, String texto) throws Exception;

    /** {@code true} si el email realmente sale (SMTP); {@code false} si solo se loguea. */
    boolean esReal();
}
