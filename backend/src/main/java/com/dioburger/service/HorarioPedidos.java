package com.dioburger.service;

import com.dioburger.exception.HorarioNoDisponibleException;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.List;

/**
 * Reglas puras del horario de pedidos (sin base ni Spring, para testearlas con cualquier "ahora").
 *
 * <h2>Horario que cruza medianoche (H4, ADR-017)</h2>
 * Si el cierre es anterior a la apertura (ej. 19:00–02:00) el local está abierto desde la apertura
 * hasta las 23:59 y desde las 00:00 hasta el cierre. Apertura igual al cierre = abierto todo el día.
 *
 * <h2>Hora programada (H3, ADR-017)</h2>
 * {@code hora_pedido} se acepta como {@code HH:mm} (o con fecha: {@code yyyy-MM-dd HH:mm} /
 * {@code yyyy-MM-ddTHH:mm[:ss]}) y se resuelve a la <b>próxima</b> fecha y hora en que el local
 * está abierto a esa hora. Se acepta solo si cae en la <b>jornada de hoy</b>: la que está abierta
 * ahora o la que abre hoy más tarde. Con un local 19:00–02:00, a las 23:00 "01:30" es de esta
 * jornada (mañana a la 01:30 de calendario); a las 21:00 "20:00" ya pasó y sería la jornada de
 * mañana → se rechaza. Una hora que pasó hace {@link #TOLERANCIA_MINUTOS} minutos o menos se
 * toma como "ahora" (el cliente pidió "para las 21" a las 21:05).
 */
public final class HorarioPedidos {

    /** Minutos de atraso que se toleran en una hora pedida para hoy (relojes, demora del chat). */
    public static final int TOLERANCIA_MINUTOS = 15;

    private static final DateTimeFormatter HH_MM = DateTimeFormatter.ofPattern("HH:mm");
    private static final DateTimeFormatter FECHA_HORA = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm");

    private HorarioPedidos() {
    }

    /** {@code true} si el horario cierra después de medianoche (cierre anterior a la apertura). */
    public static boolean cruzaMedianoche(LocalTime apertura, LocalTime cierre) {
        return cierre.isBefore(apertura);
    }

    /**
     * ¿El local está abierto a esa hora? Bordes incluidos (abre 19:00 → 19:00 vale; cierra 02:00 →
     * 02:00 vale), igual que antes.
     */
    public static boolean dentroDelHorario(LocalTime hora, LocalTime apertura, LocalTime cierre) {
        if (apertura.equals(cierre)) {
            return true;
        }
        if (cruzaMedianoche(apertura, cierre)) {
            return !hora.isBefore(apertura) || !hora.isAfter(cierre);
        }
        return !hora.isBefore(apertura) && !hora.isAfter(cierre);
    }

    /**
     * Inicio de la jornada a la que pertenece un instante dentro del horario: si el horario cruza
     * medianoche y la hora es de la madrugada, la jornada empezó el día anterior.
     */
    static LocalDateTime inicioDeJornada(LocalDateTime instante, LocalTime apertura, LocalTime cierre) {
        LocalDate fecha = instante.toLocalDate();
        if (cruzaMedianoche(apertura, cierre) && instante.toLocalTime().isBefore(apertura)) {
            fecha = fecha.minusDays(1);
        }
        return fecha.atTime(apertura);
    }

    /**
     * Resuelve la hora pedida a una fecha y hora de la jornada de hoy.
     *
     * @param horaPedido {@code HH:mm} o fecha y hora ({@code yyyy-MM-dd HH:mm} / ISO)
     * @param apertura   apertura de pedidos del local
     * @param cierre     cierre de pedidos del local (puede ser después de medianoche)
     * @param ahora      fecha y hora actual en Argentina
     * @return la fecha y hora programada
     * @throws IllegalArgumentException     (400) si el formato no es válido
     * @throws HorarioNoDisponibleException (400) si está fuera del horario o no es de hoy
     */
    public static LocalDateTime resolverHoraProgramada(String horaPedido, LocalTime apertura, LocalTime cierre,
                                                       LocalDateTime ahora) {
        String texto = horaPedido == null ? "" : horaPedido.trim();
        LocalDate fechaPedida = null;
        LocalTime hora;
        try {
            if (texto.length() <= 5) {
                hora = LocalTime.parse(texto.length() == 4 ? "0" + texto : texto, HH_MM);
            } else {
                LocalDateTime fechaHora = texto.contains("T")
                        ? LocalDateTime.parse(texto)
                        : LocalDateTime.parse(texto, FECHA_HORA);
                fechaPedida = fechaHora.toLocalDate();
                hora = fechaHora.toLocalTime().withSecond(0).withNano(0);
            }
        } catch (DateTimeParseException e) {
            throw new IllegalArgumentException(
                    "La hora del pedido \"" + texto + "\" no es válida: usá el formato HH:mm (ej. 21:30)");
        }

        if (!dentroDelHorario(hora, apertura, cierre)) {
            throw new HorarioNoDisponibleException(String.format(
                    "El horario %s está fuera del horario de atención (%s - %s)",
                    hora.format(HH_MM), apertura.format(HH_MM), cierre.format(HH_MM)));
        }

        LocalDateTime programada;
        boolean yaPasoHoy = false;
        if (fechaPedida != null) {
            programada = fechaPedida.atTime(hora);
        } else {
            // Próxima vez que el reloj marca esa hora, con tolerancia para "hace un ratito".
            programada = ahora.toLocalDate().atTime(hora);
            if (programada.isBefore(ahora.minusMinutes(TOLERANCIA_MINUTOS))) {
                programada = programada.plusDays(1);
                yaPasoHoy = true;
            }
        }

        if (!esDeLaJornadaDeHoy(programada, apertura, cierre, ahora)) {
            String motivo = yaPasoHoy || programada.isBefore(ahora)
                    ? "las " + hora.format(HH_MM) + " de hoy ya pasaron"
                    : "el " + programada.format(DateTimeFormatter.ofPattern("dd/MM")) + " a las "
                            + hora.format(HH_MM) + " no es de la jornada de hoy";
            throw new HorarioNoDisponibleException("Por ahora solo se toman pedidos programados para hoy: "
                    + motivo + ". Si es para otro día, el cliente tiene que pedirlo ese día.");
        }
        return programada;
    }

    /**
     * La jornada de la hora programada es la que está abierta ahora o la que abre hoy, y la hora no
     * quedó en el pasado (más allá de la tolerancia).
     */
    private static boolean esDeLaJornadaDeHoy(LocalDateTime programada, LocalTime apertura, LocalTime cierre,
                                             LocalDateTime ahora) {
        if (programada.isBefore(ahora.minusMinutes(TOLERANCIA_MINUTOS))) {
            return false;
        }
        LocalDateTime inicio = inicioDeJornada(programada, apertura, cierre);
        boolean abreHoy = inicio.toLocalDate().equals(ahora.toLocalDate());
        boolean abiertaAhora = !inicio.isAfter(ahora);
        return abreHoy || abiertaAhora && inicio.toLocalDate().equals(ahora.toLocalDate().minusDays(1));
    }

    /**
     * Inicio de cada franja de una jornada, desde la apertura y antes del cierre, cada
     * {@code intervaloMinutos}. Si el horario cruza medianoche sigue después de las 00:00 (del día
     * siguiente); apertura igual al cierre = 24 h.
     */
    public static List<LocalDateTime> slots(LocalDate jornada, LocalTime apertura, LocalTime cierre,
                                            int intervaloMinutos) {
        List<LocalDateTime> slots = new ArrayList<>();
        if (intervaloMinutos <= 0) {
            return slots;
        }
        LocalDateTime inicio = jornada.atTime(apertura);
        LocalDateTime fin = jornada.atTime(cierre);
        if (!fin.isAfter(inicio)) {
            fin = fin.plusDays(1);
        }
        for (LocalDateTime slot = inicio; slot.isBefore(fin); slot = slot.plusMinutes(intervaloMinutos)) {
            slots.add(slot);
        }
        return slots;
    }
}
