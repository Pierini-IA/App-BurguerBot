package com.dioburger.ai.personalizacion;

import com.dioburger.exception.LimiteSimulacionException;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Tope diario del simulador (ADR-015), sin Spring. */
class TopeSimulacionBotTest {

    private static final LocalDate HOY = LocalDate.of(2026, 12, 2);

    @Test
    @DisplayName("Cuenta por local y por día: al superar el tope lanza; otro local y otro día arrancan de cero")
    void cuentaPorLocalYPorDia() {
        TopeSimulacionBot tope = new TopeSimulacionBot(2);

        assertThat(tope.registrar(1L, HOY)).isEqualTo(1);
        assertThat(tope.registrar(1L, HOY)).isEqualTo(2);
        assertThatThrownBy(() -> tope.registrar(1L, HOY))
                .isInstanceOf(LimiteSimulacionException.class)
                .hasMessageContaining("límite diario de 2 pruebas");
        // El rechazo no suma.
        assertThatThrownBy(() -> tope.registrar(1L, HOY)).isInstanceOf(LimiteSimulacionException.class);

        assertThat(tope.registrar(2L, HOY)).isEqualTo(1);
        assertThat(tope.registrar(1L, HOY.plusDays(1))).isEqualTo(1);
    }

    @Test
    @DisplayName("Tope 0: ninguna simulación pasa")
    void topeCero() {
        TopeSimulacionBot tope = new TopeSimulacionBot(0);
        assertThatThrownBy(() -> tope.registrar(1L, HOY)).isInstanceOf(LimiteSimulacionException.class);
    }
}
