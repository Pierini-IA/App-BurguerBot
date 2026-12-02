package com.dioburger.security;

import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;

import static org.assertj.core.api.Assertions.assertThat;

class LoginAttemptServiceTest {

    /** Reloj manual para avanzar el tiempo en el test. */
    static class RelojManual extends Clock {
        Instant ahora = Instant.parse("2026-12-01T12:00:00Z");
        @Override public java.time.ZoneId getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(java.time.ZoneId zone) { return this; }
        @Override public Instant instant() { return ahora; }
        void avanzar(Duration d) { ahora = ahora.plus(d); }
    }

    RelojManual reloj = new RelojManual();
    LoginAttemptService service = new LoginAttemptService(3, Duration.ofMinutes(15), reloj);

    @Test
    void bloqueaAlLlegarAlMaximoDeFallos() {
        service.registrarFallo("admin", "1.1.1.1");
        service.registrarFallo("admin", "1.1.1.1");
        assertThat(service.estaBloqueado("admin", "1.1.1.1")).isFalse();
        service.registrarFallo("admin", "1.1.1.1");
        assertThat(service.estaBloqueado("admin", "1.1.1.1")).isTrue();
    }

    @Test
    void elBloqueoEsPorUsuarioEIp() {
        for (int i = 0; i < 3; i++) service.registrarFallo("admin", "1.1.1.1");
        assertThat(service.estaBloqueado("ADMIN", "1.1.1.1")).isTrue(); // username sin distinguir mayúsculas
        assertThat(service.estaBloqueado("admin", "2.2.2.2")).isFalse();
        assertThat(service.estaBloqueado("otro", "1.1.1.1")).isFalse();
    }

    @Test
    void laVentanaVence() {
        for (int i = 0; i < 3; i++) service.registrarFallo("admin", "1.1.1.1");
        reloj.avanzar(Duration.ofMinutes(16));
        assertThat(service.estaBloqueado("admin", "1.1.1.1")).isFalse();
    }

    @Test
    void unLoginExitosoLimpiaLosFallos() {
        service.registrarFallo("admin", "1.1.1.1");
        service.registrarFallo("admin", "1.1.1.1");
        service.registrarExito("admin", "1.1.1.1");
        service.registrarFallo("admin", "1.1.1.1");
        assertThat(service.estaBloqueado("admin", "1.1.1.1")).isFalse();
    }
}
