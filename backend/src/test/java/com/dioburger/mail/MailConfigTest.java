package com.dioburger.mail;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@DisplayName("L11 — MailConfig: transporte según SMTP_HOST y perfil")
class MailConfigTest {

    private final MailConfig config = new MailConfig();

    @Test
    @DisplayName("Sin SMTP_HOST en dev: solo log, no falla")
    void sinHostEnDevLoguea() {
        EmailTransport t = config.emailTransport(new MockEnvironment());
        assertThat(t).isInstanceOf(LogEmailTransport.class);
        assertThat(t.esReal()).isFalse();
    }

    @Test
    @DisplayName("Sin SMTP_HOST con perfil prod: falla al arrancar con mensaje claro")
    void sinHostEnProdFalla() {
        MockEnvironment env = new MockEnvironment();
        env.setActiveProfiles("prod");
        assertThatThrownBy(() -> config.emailTransport(env))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("SMTP_HOST")
                .hasMessageContaining("prod");
    }

    @Test
    @DisplayName("Con SMTP_HOST: SMTP real (también en prod)")
    void conHostUsaSmtp() {
        MockEnvironment env = new MockEnvironment()
                .withProperty("app.mail.smtp.host", "smtp.ejemplo.test")
                .withProperty("app.mail.smtp.port", "587")
                .withProperty("app.mail.from", "Platto <hola@platto.test>");
        env.setActiveProfiles("prod");
        EmailTransport t = config.emailTransport(env);
        assertThat(t).isInstanceOf(SmtpEmailTransport.class);
        assertThat(t.esReal()).isTrue();
    }

    @Test
    @DisplayName("SMTP_FROM inválido: falla con mensaje claro")
    void fromInvalido() {
        MockEnvironment env = new MockEnvironment()
                .withProperty("app.mail.smtp.host", "smtp.ejemplo.test")
                .withProperty("app.mail.from", "no es un email <<");
        assertThatThrownBy(() -> config.emailTransport(env))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("SMTP_FROM");
    }
}
