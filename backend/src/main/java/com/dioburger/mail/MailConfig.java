package com.dioburger.mail;

import jakarta.mail.internet.AddressException;
import jakarta.mail.internet.InternetAddress;
import lombok.extern.slf4j.Slf4j;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;

import java.util.Properties;
import java.util.concurrent.Executor;

/**
 * Configuración de emails (ADR-011).
 *
 * <p>No se usan las claves {@code spring.mail.*} a propósito: con {@code spring.mail.host}
 * vacío Spring Boot igual crea un {@code JavaMailSender} y un health indicator que deja
 * {@code /actuator/health} en DOWN. Acá el {@link JavaMailSenderImpl} se arma a mano y solo
 * si hay {@code SMTP_HOST}.
 *
 * <ul>
 *   <li>Con {@code SMTP_HOST}: {@link SmtpEmailTransport}.</li>
 *   <li>Sin {@code SMTP_HOST} y sin perfil {@code prod}: {@link LogEmailTransport} (no falla).</li>
 *   <li>Sin {@code SMTP_HOST} con perfil {@code prod}: la app no arranca.</li>
 * </ul>
 */
@Configuration
@EnableScheduling
@Slf4j
public class MailConfig {

    static final String MENSAJE_SIN_SMTP_EN_PROD =
            "SMTP_HOST no está configurado y el perfil 'prod' está activo. En producción los emails "
                    + "(bienvenida, recuperar contraseña) son obligatorios: definí SMTP_HOST, SMTP_PORT, "
                    + "SMTP_USER, SMTP_PASSWORD y SMTP_FROM.";

    @Bean
    public EmailTransport emailTransport(Environment env) {
        boolean prod = env.acceptsProfiles(Profiles.of("prod"));
        return crearTransporte(
                env.getProperty("app.mail.smtp.host", ""),
                env.getProperty("app.mail.smtp.port", Integer.class, 587),
                env.getProperty("app.mail.smtp.username", ""),
                env.getProperty("app.mail.smtp.password", ""),
                env.getProperty("app.mail.from", "Platto <no-reply@platto.local>"),
                prod);
    }

    static EmailTransport crearTransporte(String host, int port, String usuario, String password,
                                          String from, boolean prod) {
        if (host == null || host.isBlank()) {
            if (prod) {
                throw new IllegalStateException(MENSAJE_SIN_SMTP_EN_PROD);
            }
            log.warn("📧 SMTP_HOST no configurado: los emails se loguean y no se envían (solo desarrollo).");
            return new LogEmailTransport();
        }

        InternetAddress remitente;
        try {
            remitente = new InternetAddress(from, true);
        } catch (AddressException e) {
            throw new IllegalStateException("SMTP_FROM no es una dirección válida: " + from, e);
        }

        JavaMailSenderImpl sender = new JavaMailSenderImpl();
        sender.setHost(host.trim());
        sender.setPort(port);
        sender.setDefaultEncoding("UTF-8");
        boolean conAuth = usuario != null && !usuario.isBlank();
        if (conAuth) {
            sender.setUsername(usuario);
            sender.setPassword(password);
        }
        Properties props = sender.getJavaMailProperties();
        props.put("mail.smtp.auth", String.valueOf(conAuth));
        if (port == 465) {
            props.put("mail.smtp.ssl.enable", "true");
        } else {
            // STARTTLS si el servidor lo ofrece (587 en Brevo, SendGrid, Gmail, etc.).
            props.put("mail.smtp.starttls.enable", "true");
        }
        props.put("mail.smtp.connectiontimeout", "10000");
        props.put("mail.smtp.timeout", "10000");
        props.put("mail.smtp.writetimeout", "10000");

        log.info("📧 Emails por SMTP: {}:{} (remitente {})", host, port, remitente.getAddress());
        return new SmtpEmailTransport(sender, remitente);
    }

    /** Pool chico para mandar emails fuera del hilo del request (el SMTP puede tardar segundos). */
    @Bean(name = "mailTaskExecutor")
    public Executor mailTaskExecutor() {
        ThreadPoolTaskExecutor executor = new ThreadPoolTaskExecutor();
        executor.setCorePoolSize(1);
        executor.setMaxPoolSize(2);
        executor.setQueueCapacity(200);
        executor.setThreadNamePrefix("mail-");
        executor.initialize();
        return executor;
    }
}
