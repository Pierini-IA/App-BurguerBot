package com.dioburger.security;

import com.dioburger.security.PinAttemptService.Freno;
import com.dioburger.security.PinAttemptService.Motivo;
import com.dioburger.security.PinAttemptService.Origen;
import org.junit.jupiter.api.Test;

import java.time.Duration;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * ADR-023 — límite de intentos del ingreso con PIN: por origen (dispositivo o IP) y local, más un
 * freno global por local separado entre orígenes sin vincular y dispositivos vinculados.
 */
class PinAttemptServiceTest {

    LoginAttemptServiceTest.RelojManual reloj = new LoginAttemptServiceTest.RelojManual();
    PinAttemptService service = new PinAttemptService(5, Duration.ofMinutes(10), Duration.ofMinutes(10),
            new Freno(10, Duration.ofSeconds(60), Duration.ofMinutes(60)),
            new Freno(30, Duration.ofSeconds(30), Duration.ofMinutes(5)),
            Duration.ofMinutes(60), reloj);

    static final String LOCAL = "+5491187654321";
    static final Origen ATACANTE = Origen.ip("203.0.113.7");
    static final Origen TABLET = Origen.dispositivo("tablet-salon");
    static final Origen CELU = Origen.dispositivo("celu-mozo");

    void fallar(Origen origen, int veces) {
        for (int i = 0; i < veces; i++) {
            service.registrarFallo(LOCAL, origen);
        }
    }

    /** IP distinta por intento: fuerza bruta repartida. */
    void fallarDesdeIpsDistintas(int desde, int veces) {
        for (int i = 0; i < veces; i++) {
            service.registrarFallo(LOCAL, Origen.ip("198.51.100." + (desde + i)));
        }
    }

    Motivo motivo(Origen origen) {
        PinAttemptService.Bloqueo b = service.bloqueoVigente(LOCAL, origen);
        return b == null ? null : b.motivo();
    }

    @Test
    void bloqueaAlOrigenAlQuintoFalloYPorDiezMinutos() {
        fallar(ATACANTE, 4);
        assertThat(motivo(ATACANTE)).isNull();
        fallar(ATACANTE, 1);
        assertThat(motivo(ATACANTE)).isEqualTo(Motivo.ORIGEN);
        assertThat(service.bloqueoVigente(LOCAL, ATACANTE).restante()).isEqualTo(Duration.ofMinutes(10));

        reloj.avanzar(Duration.ofMinutes(9).plusSeconds(59));
        assertThat(motivo(ATACANTE)).isEqualTo(Motivo.ORIGEN);
        reloj.avanzar(Duration.ofSeconds(1));
        assertThat(motivo(ATACANTE)).isNull();

        // Vencido el bloqueo se arranca de cero: un fallo más no vuelve a bloquear
        fallar(ATACANTE, 1);
        assertThat(motivo(ATACANTE)).isNull();
    }

    @Test
    void unAtacanteExternoNoBloqueaALosDispositivosVinculados() {
        // Lo que antes dejaba al local sin PIN: 5 fallos (y muchos más) desde afuera
        fallar(ATACANTE, 5);
        fallarDesdeIpsDistintas(0, 50);
        assertThat(motivo(ATACANTE)).isEqualTo(Motivo.ORIGEN);
        assertThat(motivo(TABLET)).isNull();
        assertThat(motivo(CELU)).isNull();
    }

    @Test
    void elBloqueoDeUnDispositivoNoAfectaAOtro() {
        fallar(TABLET, 5);
        assertThat(motivo(TABLET)).isEqualTo(Motivo.ORIGEN);
        assertThat(motivo(CELU)).isNull();
        assertThat(motivo(Origen.ip("10.0.0.2"))).isNull();
    }

    @Test
    void losFallosViejosNoCuentan() {
        fallar(TABLET, 4);
        reloj.avanzar(Duration.ofMinutes(11));
        fallar(TABLET, 4);
        assertThat(motivo(TABLET)).isNull();
        fallar(TABLET, 1);
        assertThat(motivo(TABLET)).isEqualTo(Motivo.ORIGEN);
    }

    @Test
    void esPorLocalYUnIngresoCorrectoLimpiaSoloEseOrigen() {
        fallar(TABLET, 4);
        assertThat(service.bloqueoVigente("+5491198765432", TABLET)).isNull();
        service.registrarExito(" " + LOCAL + " ", TABLET);
        fallar(TABLET, 4);
        assertThat(motivo(TABLET)).isNull();
        assertThat(service.bloqueoVigente(null, TABLET)).isNull();
    }

    @Test
    void fuerzaBrutaRepartidaFrenaElCarrilSinVincularConEsperaCreciente() {
        fallarDesdeIpsDistintas(0, 9);
        Origen nueva = Origen.ip("192.0.2.1");
        assertThat(motivo(nueva)).isNull();

        fallarDesdeIpsDistintas(9, 1); // décimo fallo sin vincular en la ventana
        assertThat(motivo(nueva)).isEqualTo(Motivo.LOCAL);
        assertThat(service.bloqueoVigente(LOCAL, nueva).restante()).isEqualTo(Duration.ofSeconds(60));
        // Los dispositivos vinculados no se enteran
        assertThat(motivo(TABLET)).isNull();

        reloj.avanzar(Duration.ofSeconds(60));
        assertThat(motivo(nueva)).isNull();

        // Se repite: la espera se duplica
        fallarDesdeIpsDistintas(20, 10);
        assertThat(service.bloqueoVigente(LOCAL, nueva).restante()).isEqualTo(Duration.ofMinutes(2));
        reloj.avanzar(Duration.ofMinutes(2));
        fallarDesdeIpsDistintas(40, 10);
        assertThat(service.bloqueoVigente(LOCAL, nueva).restante()).isEqualTo(Duration.ofMinutes(4));

        // Una hora sin frenos: vuelve a la espera inicial
        reloj.avanzar(Duration.ofMinutes(4).plusMinutes(60));
        fallarDesdeIpsDistintas(60, 10);
        assertThat(service.bloqueoVigente(LOCAL, nueva).restante()).isEqualTo(Duration.ofSeconds(60));
    }

    @Test
    void laEsperaTieneTope() {
        Freno sinVincular = new Freno(10, Duration.ofSeconds(60), Duration.ofMinutes(60));
        assertThat(PinAttemptService.espera(sinVincular, 0)).isEqualTo(Duration.ofMinutes(1));
        assertThat(PinAttemptService.espera(sinVincular, 5)).isEqualTo(Duration.ofMinutes(32));
        assertThat(PinAttemptService.espera(sinVincular, 6)).isEqualTo(Duration.ofMinutes(60));
        assertThat(PinAttemptService.espera(sinVincular, 40)).isEqualTo(Duration.ofMinutes(60));
        Freno vinculados = new Freno(30, Duration.ofSeconds(30), Duration.ofMinutes(5));
        assertThat(PinAttemptService.espera(vinculados, 3)).isEqualTo(Duration.ofMinutes(4));
        assertThat(PinAttemptService.espera(vinculados, 4)).isEqualTo(Duration.ofMinutes(5));
    }

    @Test
    void losDispositivosVinculadosTienenSuPropioTopeMasAlto() {
        // 30 fallos repartidos en 8 dispositivos (ninguno llega a 5) frenan solo a los vinculados
        for (int i = 0; i < 30; i++) {
            service.registrarFallo(LOCAL, Origen.dispositivo("d" + (i % 8)));
        }
        assertThat(motivo(TABLET)).isEqualTo(Motivo.LOCAL);
        assertThat(service.bloqueoVigente(LOCAL, TABLET).restante()).isEqualTo(Duration.ofSeconds(30));
        assertThat(motivo(Origen.ip("10.0.0.9"))).isNull();
    }

    @Test
    void unIngresoCorrectoNoLimpiaElFrenoDelLocal() {
        fallarDesdeIpsDistintas(0, 10);
        Origen otra = Origen.ip("192.0.2.50");
        service.registrarExito(LOCAL, otra);
        assertThat(motivo(otra)).isEqualTo(Motivo.LOCAL);
    }
}
