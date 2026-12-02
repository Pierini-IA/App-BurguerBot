package com.dioburger.mail;

import lombok.extern.slf4j.Slf4j;

/**
 * Transporte de desarrollo: sin {@code SMTP_HOST} el email no sale, se loguea. El texto plano
 * se loguea completo para poder seguir links (por ejemplo, el de recuperar contraseña) en dev.
 * En el perfil {@code prod} nunca se usa: {@link MailConfig} falla al arrancar.
 */
@Slf4j
public class LogEmailTransport implements EmailTransport {

    @Override
    public void enviar(String destinatario, String asunto, String html, String texto) {
        log.info("📧 [SMTP no configurado, solo log] Para: {} | Asunto: {}\n{}", destinatario, asunto, texto);
    }

    @Override
    public boolean esReal() {
        return false;
    }
}
