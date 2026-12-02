package com.dioburger.channels;

import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;

import static org.assertj.core.api.Assertions.assertThat;

class MensajesProcesadosTest {

    static class Reloj extends Clock {
        Instant ahora = Instant.parse("2026-12-02T12:00:00Z");
        @Override public ZoneId getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(ZoneId zone) { return this; }
        @Override public Instant instant() { return ahora; }
    }

    Reloj reloj = new Reloj();
    MensajesProcesados dedupe = new MensajesProcesados(Duration.ofHours(24), 3, reloj);

    @Test
    void elMismoIdSeProcesaUnaSolaVez() {
        assertThat(dedupe.primeraVez("WHATSAPP", "m1")).isTrue();
        assertThat(dedupe.primeraVez("WHATSAPP", "m1")).isFalse();
    }

    @Test
    void elMismoIdEnOtroCanalEsOtroEvento() {
        assertThat(dedupe.primeraVez("WHATSAPP", "m1")).isTrue();
        assertThat(dedupe.primeraVez("INSTAGRAM_COMMENT", "m1")).isTrue();
    }

    @Test
    void idNuloSiempreSeProcesa() {
        assertThat(dedupe.primeraVez("WHATSAPP", null)).isTrue();
        assertThat(dedupe.primeraVez("WHATSAPP", null)).isTrue();
    }

    @Test
    void vencidoElTtlSeVuelveAProcesar() {
        dedupe.primeraVez("WHATSAPP", "m1");
        reloj.ahora = reloj.ahora.plus(Duration.ofHours(25));
        assertThat(dedupe.primeraVez("WHATSAPP", "m1")).isTrue();
    }

    @Test
    void respetaElTopeDeEntradas() {
        for (int i = 0; i < 10; i++) dedupe.primeraVez("WHATSAPP", "m" + i);
        // m0 salió por el tope; m9 sigue registrado
        assertThat(dedupe.primeraVez("WHATSAPP", "m0")).isTrue();
        assertThat(dedupe.primeraVez("WHATSAPP", "m9")).isFalse();
    }
}
