package com.dioburger.mail;

import jakarta.mail.internet.InternetAddress;
import jakarta.mail.internet.MimeMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.MimeMessageHelper;

import java.nio.charset.StandardCharsets;

/** Envío real por SMTP: multipart/alternative (texto plano + HTML), UTF-8. */
public class SmtpEmailTransport implements EmailTransport {

    private final JavaMailSender sender;
    private final InternetAddress from;

    public SmtpEmailTransport(JavaMailSender sender, InternetAddress from) {
        this.sender = sender;
        this.from = from;
    }

    @Override
    public void enviar(String destinatario, String asunto, String html, String texto) throws Exception {
        MimeMessage mensaje = sender.createMimeMessage();
        MimeMessageHelper helper = new MimeMessageHelper(mensaje, true, StandardCharsets.UTF_8.name());
        helper.setFrom(from);
        helper.setTo(destinatario);
        helper.setSubject(asunto);
        helper.setText(texto, html);
        sender.send(mensaje);
    }

    @Override
    public boolean esReal() {
        return true;
    }
}
