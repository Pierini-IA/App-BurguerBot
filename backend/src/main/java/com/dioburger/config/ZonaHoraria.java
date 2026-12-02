package com.dioburger.config;

import jakarta.annotation.PostConstruct;
import org.springframework.context.annotation.Configuration;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.TimeZone;

/**
 * Zona horaria del negocio: todos los locales operan en Argentina.
 *
 * <p>Las horas de pedidos y reservas se guardan como {@link LocalDateTime} (sin zona), así que
 * "qué día es" depende de la zona con la que se tomó {@code now()}. Para que un pedido de las
 * 23:30 de Argentina cuente en ese día (y no en el siguiente, como pasaría con un servidor en
 * UTC), la JVM se fija en {@code America/Argentina/Buenos_Aires} al arrancar, sin depender de la
 * variable {@code TZ} del host (Render y Docker la setean, pero una máquina de desarrollo o el CI
 * no necesariamente). El código de fechas de negocio usa {@link #hoy()} / {@link #ahora()}.</p>
 */
@Configuration
public class ZonaHoraria {

    /** Zona de negocio. */
    public static final ZoneId ZONA = ZoneId.of("America/Argentina/Buenos_Aires");

    /** Fija la zona por defecto de la JVM; se llama desde {@code main} y al levantar el contexto. */
    public static void aplicarComoDefault() {
        TimeZone.setDefault(TimeZone.getTimeZone(ZONA));
    }

    /** Fecha actual en Argentina. */
    public static LocalDate hoy() {
        return LocalDate.now(ZONA);
    }

    /** Fecha y hora actual en Argentina. */
    public static LocalDateTime ahora() {
        return LocalDateTime.now(ZONA);
    }

    /** Fecha argentina de un instante absoluto (p. ej. 02:30 UTC del 3/12 → 2/12). */
    public static LocalDate fechaDe(Instant instante) {
        return instante.atZone(ZONA).toLocalDate();
    }

    @PostConstruct
    void configurarJvm() {
        aplicarComoDefault();
    }
}
