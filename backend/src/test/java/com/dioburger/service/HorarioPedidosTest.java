package com.dioburger.service;

import com.dioburger.exception.HorarioNoDisponibleException;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Reglas puras del horario de pedidos (ADR-017): horarios que cruzan medianoche (H4) y hora
 * programada solo para la jornada de hoy (H3). "Ahora" fijo, sin depender del reloj.
 */
@DisplayName("HorarioPedidos - medianoche y hora programada (ADR-017)")
class HorarioPedidosTest {

    static final LocalDate HOY = LocalDate.of(2026, 12, 2);
    static final LocalTime ONCE = LocalTime.of(11, 0);
    static final LocalTime VEINTITRES = LocalTime.of(23, 0);
    static final LocalTime DIECINUEVE = LocalTime.of(19, 0);
    static final LocalTime DOS = LocalTime.of(2, 0);

    static LocalDateTime hoyA(int h, int m) {
        return HOY.atTime(h, m);
    }

    @Nested
    @DisplayName("dentroDelHorario")
    class DentroDelHorario {

        @Test
        @DisplayName("Horario normal 11:00–23:00: bordes incluidos, fuera antes y después")
        void horarioNormal() {
            assertThat(HorarioPedidos.dentroDelHorario(LocalTime.of(11, 0), ONCE, VEINTITRES)).isTrue();
            assertThat(HorarioPedidos.dentroDelHorario(LocalTime.of(23, 0), ONCE, VEINTITRES)).isTrue();
            assertThat(HorarioPedidos.dentroDelHorario(LocalTime.of(10, 59), ONCE, VEINTITRES)).isFalse();
            assertThat(HorarioPedidos.dentroDelHorario(LocalTime.of(23, 1), ONCE, VEINTITRES)).isFalse();
        }

        @Test
        @DisplayName("H4: 19:00–02:00 acepta 21:30, 00:00 y 01:30; rechaza 02:30 y 18:00")
        void cruzaMedianoche() {
            assertThat(HorarioPedidos.cruzaMedianoche(DIECINUEVE, DOS)).isTrue();
            assertThat(HorarioPedidos.dentroDelHorario(LocalTime.of(21, 30), DIECINUEVE, DOS)).isTrue();
            assertThat(HorarioPedidos.dentroDelHorario(LocalTime.MIDNIGHT, DIECINUEVE, DOS)).isTrue();
            assertThat(HorarioPedidos.dentroDelHorario(LocalTime.of(1, 30), DIECINUEVE, DOS)).isTrue();
            assertThat(HorarioPedidos.dentroDelHorario(LocalTime.of(2, 0), DIECINUEVE, DOS)).isTrue();
            assertThat(HorarioPedidos.dentroDelHorario(LocalTime.of(2, 30), DIECINUEVE, DOS)).isFalse();
            assertThat(HorarioPedidos.dentroDelHorario(LocalTime.of(18, 0), DIECINUEVE, DOS)).isFalse();
        }

        @Test
        @DisplayName("Apertura igual al cierre = abierto las 24 h")
        void veinticuatroHoras() {
            assertThat(HorarioPedidos.dentroDelHorario(LocalTime.of(4, 0), LocalTime.MIDNIGHT, LocalTime.MIDNIGHT)).isTrue();
        }
    }

    @Nested
    @DisplayName("resolverHoraProgramada")
    class Resolver {

        @Test
        @DisplayName("H3: 21:30 pedido a las 19:10 queda programado para hoy a las 21:30")
        void hoyMasTarde() {
            LocalDateTime r = HorarioPedidos.resolverHoraProgramada("21:30", ONCE, VEINTITRES, hoyA(19, 10));
            assertThat(r).isEqualTo(hoyA(21, 30));
        }

        @Test
        @DisplayName("Antes de abrir se puede programar para la jornada de hoy")
        void antesDeAbrir() {
            LocalDateTime r = HorarioPedidos.resolverHoraProgramada("12:15", ONCE, VEINTITRES, hoyA(9, 0));
            assertThat(r).isEqualTo(hoyA(12, 15));
        }

        @Test
        @DisplayName("Una hora que pasó hace 15 minutos o menos se toma como de hoy")
        void tolerancia() {
            assertThat(HorarioPedidos.resolverHoraProgramada("21:00", ONCE, VEINTITRES, hoyA(21, 10)))
                    .isEqualTo(hoyA(21, 0));
        }

        @Test
        @DisplayName("Una hora de hoy que ya pasó → 400 'ya pasaron'")
        void yaPaso() {
            assertThatThrownBy(() -> HorarioPedidos.resolverHoraProgramada("13:00", ONCE, VEINTITRES, hoyA(21, 0)))
                    .isInstanceOf(HorarioNoDisponibleException.class)
                    .hasMessageContaining("solo se toman pedidos programados para hoy")
                    .hasMessageContaining("las 13:00 de hoy ya pasaron");
        }

        @Test
        @DisplayName("Con fecha de mañana o pasado → 400 claro")
        void otroDia() {
            assertThatThrownBy(() -> HorarioPedidos.resolverHoraProgramada("2026-12-03 21:00", ONCE, VEINTITRES, hoyA(19, 0)))
                    .isInstanceOf(HorarioNoDisponibleException.class)
                    .hasMessageContaining("solo se toman pedidos programados para hoy")
                    .hasMessageContaining("03/12");
            assertThatThrownBy(() -> HorarioPedidos.resolverHoraProgramada("2026-12-04T21:00:00", ONCE, VEINTITRES, hoyA(19, 0)))
                    .isInstanceOf(HorarioNoDisponibleException.class)
                    .hasMessageContaining("04/12");
        }

        @Test
        @DisplayName("Con fecha de hoy (ISO o con espacio) vale igual que HH:mm")
        void conFechaDeHoy() {
            assertThat(HorarioPedidos.resolverHoraProgramada("2026-12-02T21:30:00", ONCE, VEINTITRES, hoyA(19, 0)))
                    .isEqualTo(hoyA(21, 30));
            assertThat(HorarioPedidos.resolverHoraProgramada("2026-12-02 21:30", ONCE, VEINTITRES, hoyA(19, 0)))
                    .isEqualTo(hoyA(21, 30));
        }

        @Test
        @DisplayName("Fuera del horario de atención → 400 con el horario")
        void fueraDeHorario() {
            assertThatThrownBy(() -> HorarioPedidos.resolverHoraProgramada("23:30", ONCE, VEINTITRES, hoyA(19, 0)))
                    .isInstanceOf(HorarioNoDisponibleException.class)
                    .hasMessageContaining("fuera del horario de atención (11:00 - 23:00)");
        }

        @Test
        @DisplayName("Formato inválido → IllegalArgumentException (400)")
        void formatoInvalido() {
            assertThatThrownBy(() -> HorarioPedidos.resolverHoraProgramada("a las nueve", ONCE, VEINTITRES, hoyA(19, 0)))
                    .isInstanceOf(IllegalArgumentException.class)
                    .hasMessageContaining("HH:mm");
        }

        @Test
        @DisplayName("H4: local 19:00–02:00, a las 23:00 '01:30' es de esta jornada (mañana de calendario)")
        void medianocheDespuesDeLas24() {
            assertThat(HorarioPedidos.resolverHoraProgramada("01:30", DIECINUEVE, DOS, hoyA(23, 0)))
                    .isEqualTo(HOY.plusDays(1).atTime(1, 30));
        }

        @Test
        @DisplayName("H4: local 19:00–02:00, a las 00:30 '01:30' sigue siendo la jornada abierta")
        void medianocheYaPasada() {
            LocalDateTime ahora = HOY.atTime(0, 30);
            assertThat(HorarioPedidos.resolverHoraProgramada("01:30", DIECINUEVE, DOS, ahora))
                    .isEqualTo(HOY.atTime(1, 30));
        }

        @Test
        @DisplayName("H4: local 19:00–02:00, a las 21:00 '20:00' ya pasó → 400")
        void medianocheHoraPasada() {
            assertThatThrownBy(() -> HorarioPedidos.resolverHoraProgramada("20:00", DIECINUEVE, DOS, hoyA(21, 0)))
                    .isInstanceOf(HorarioNoDisponibleException.class)
                    .hasMessageContaining("ya pasaron");
        }

        @Test
        @DisplayName("H4: local 19:00–02:00, '22:00' dentro del horario (antes fallaba toda hora pedida)")
        void medianocheHoraNocturna() {
            assertThat(HorarioPedidos.resolverHoraProgramada("22:00", DIECINUEVE, DOS, hoyA(18, 0)))
                    .isEqualTo(hoyA(22, 0));
        }
    }

    @Nested
    @DisplayName("slots")
    class Slots {

        @Test
        @DisplayName("Horario normal: desde la apertura y antes del cierre")
        void normales() {
            List<LocalDateTime> s = HorarioPedidos.slots(HOY, LocalTime.of(20, 0), LocalTime.of(21, 0), 30);
            assertThat(s).containsExactly(hoyA(20, 0), hoyA(20, 30));
        }

        @Test
        @DisplayName("H4: 23:00–01:00 sigue después de medianoche (antes devolvía la lista vacía)")
        void cruzanMedianoche() {
            List<LocalDateTime> s = HorarioPedidos.slots(HOY, VEINTITRES, LocalTime.of(1, 0), 30);
            assertThat(s).containsExactly(hoyA(23, 0), hoyA(23, 30),
                    HOY.plusDays(1).atTime(0, 0), HOY.plusDays(1).atTime(0, 30));
        }

        @Test
        @DisplayName("Intervalo inválido no cuelga: lista vacía")
        void intervaloInvalido() {
            assertThat(HorarioPedidos.slots(HOY, ONCE, VEINTITRES, 0)).isEmpty();
        }
    }
}
