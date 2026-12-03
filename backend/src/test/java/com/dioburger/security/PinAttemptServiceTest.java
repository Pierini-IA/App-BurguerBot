package com.dioburger.security;

import org.junit.jupiter.api.Test;

import java.time.Duration;

import static org.assertj.core.api.Assertions.assertThat;

/** ADR-023 — límite de intentos del ingreso con PIN, por local. */
class PinAttemptServiceTest {

    LoginAttemptServiceTest.RelojManual reloj = new LoginAttemptServiceTest.RelojManual();
    PinAttemptService service = new PinAttemptService(5, Duration.ofMinutes(10), Duration.ofMinutes(10), reloj);

    static final String LOCAL = "+5491187654321";

    void fallar(int veces) {
        for (int i = 0; i < veces; i++) {
            service.registrarFallo(LOCAL);
        }
    }

    @Test
    void bloqueaAlQuintoFalloYPorDiezMinutos() {
        fallar(4);
        assertThat(service.estaBloqueado(LOCAL)).isFalse();
        fallar(1);
        assertThat(service.estaBloqueado(LOCAL)).isTrue();

        reloj.avanzar(Duration.ofMinutes(9).plusSeconds(59));
        assertThat(service.estaBloqueado(LOCAL)).isTrue();
        reloj.avanzar(Duration.ofSeconds(1));
        assertThat(service.estaBloqueado(LOCAL)).isFalse();

        // Vencido el bloqueo se arranca de cero: un fallo más no vuelve a bloquear
        fallar(1);
        assertThat(service.estaBloqueado(LOCAL)).isFalse();
    }

    @Test
    void losFallosViejosNoCuentan() {
        fallar(4);
        reloj.avanzar(Duration.ofMinutes(11));
        fallar(4);
        assertThat(service.estaBloqueado(LOCAL)).isFalse();
        fallar(1);
        assertThat(service.estaBloqueado(LOCAL)).isTrue();
    }

    @Test
    void esPorLocalYUnIngresoCorrectoLimpia() {
        fallar(4);
        assertThat(service.estaBloqueado("+5491198765432")).isFalse();
        service.registrarExito(" " + LOCAL + " ");
        fallar(4);
        assertThat(service.estaBloqueado(LOCAL)).isFalse();
        assertThat(service.estaBloqueado(null)).isFalse();
    }
}
