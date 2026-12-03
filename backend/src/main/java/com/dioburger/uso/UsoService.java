package com.dioburger.uso;

import com.dioburger.channels.ChannelName;
import com.dioburger.config.ZonaHoraria;
import com.dioburger.model.entity.Local;
import com.dioburger.repository.LocalRepository;
import jakarta.persistence.EntityManager;
import jakarta.persistence.Query;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.YearMonth;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

/**
 * Medición del uso del canal de chat por local y por mes (ADR-020): conversaciones, mensajes,
 * pedidos y reservas que tomó el bot, y para comparar los pedidos cargados a mano y en el salón.
 *
 * <p>Todo sale de tablas que ya existían ({@code inbox_mensajes}, {@code inbox_conversaciones},
 * {@code pedidos}, {@code reservas}) con consultas agregadas; no se guarda nada aparte. Las horas
 * se guardan en hora argentina ({@link ZonaHoraria}), así que el mes M va de M-01 00:00 a
 * (M+1)-01 00:00 excluido.</p>
 *
 * <p><b>Conversación</b>: una ventana de 24 h en la que el cliente escribió. La abre el primer
 * mensaje del cliente en esa conversación del inbox (local + canal + cliente) y todo lo que el
 * cliente mande en las 24 h siguientes cae en la misma; el primer mensaje después de las 24 h
 * abre otra. Cuenta en el mes (y en el día) en que se abrió. Es como Meta cuenta las ventanas
 * de servicio, así que el número se puede comparar con la factura de Meta.</p>
 */
@Service
@RequiredArgsConstructor
public class UsoService {

    /** Largo de una conversación (ventana de servicio de Meta). */
    static final Duration VENTANA = Duration.ofHours(24);

    /**
     * Cuánto se mira hacia atrás del inicio del mes para saber si una ventana venía abierta del
     * mes anterior. Una cadena de ventanas pegadas más larga que esto (un cliente escribiendo
     * todos los días durante más de un mes) puede correr el inicio de una ventana unas horas.
     */
    static final Duration HISTORIA_PREVIA = Duration.ofDays(31);

    /** Texto con el que {@code InboxService.derivarAHumano} deja el aviso de sistema. */
    static final String PREFIJO_DERIVACION = "El bot derivó la conversación%";

    /** Las reservas del bot tienen requestId {@code <id del mensaje>:crear-reserva} (BurgerToolsService). */
    static final String SUFIJO_RESERVA_BOT = "%:crear-reserva";

    private final EntityManager em;
    private final LocalRepository localRepository;

    // ======================================================================
    // API
    // ======================================================================

    /**
     * Parsea {@code YYYY-MM}; null o vacío = mes actual en Argentina.
     *
     * @throws IllegalArgumentException si no tiene el formato (→ 400)
     */
    public static YearMonth parsearMes(String mes) {
        if (mes == null || mes.isBlank()) {
            return YearMonth.now(ZonaHoraria.ZONA);
        }
        try {
            return YearMonth.parse(mes.trim());
        } catch (DateTimeParseException e) {
            throw new IllegalArgumentException("El mes tiene que tener el formato YYYY-MM (por ejemplo 2026-12)");
        }
    }

    /** Uso de un local en el mes, con el mes anterior para comparar, el desglose por canal y la serie diaria. */
    @Transactional(readOnly = true)
    public UsoDTO.Resumen resumen(Local local, YearMonth mes) {
        Acumulado actual = medir(mes, local.getId()).getOrDefault(local.getId(), new Acumulado());
        YearMonth mesAnterior = mes.minusMonths(1);
        Acumulado anterior = medir(mesAnterior, local.getId()).getOrDefault(local.getId(), new Acumulado());

        List<UsoDTO.Dia> diario = new ArrayList<>();
        for (int d = 1; d <= mes.lengthOfMonth(); d++) {
            LocalDate fecha = mes.atDay(d);
            long[] valores = actual.porDia.getOrDefault(fecha, new long[2]);
            diario.add(new UsoDTO.Dia(fecha, valores[0], valores[1]));
        }

        List<UsoDTO.Canal> porCanal = new ArrayList<>();
        actual.porCanal.forEach((canal, v) -> porCanal.add(new UsoDTO.Canal(canal, nombreCanal(canal), v[0], v[1], v[2])));
        porCanal.sort(Comparator.comparingLong(UsoDTO.Canal::conversaciones).reversed()
                .thenComparing(UsoDTO.Canal::canal));

        return new UsoDTO.Resumen(mes.toString(), local.getNombre(), local.getTelefono(),
                actual.totales(mes), anterior.totales(mesAnterior), porCanal, diario);
    }

    /** Uso de todos los locales en el mes, de más a menos conversaciones (superadmin). */
    @Transactional(readOnly = true)
    public UsoDTO.PorLocal porLocal(YearMonth mes) {
        Map<Long, Acumulado> medido = medir(mes, null);
        List<UsoDTO.FilaLocal> filas = new ArrayList<>();
        for (Local local : localRepository.findAll()) {
            Acumulado a = medido.getOrDefault(local.getId(), new Acumulado());
            filas.add(new UsoDTO.FilaLocal(local.getId(), local.getNombre(), local.getTelefono(),
                    local.getPlanSuscripcion() != null ? local.getPlanSuscripcion().name() : null,
                    a.totales(mes)));
        }
        filas.sort(Comparator.comparingLong((UsoDTO.FilaLocal f) -> f.totales().conversaciones()).reversed()
                .thenComparing(f -> f.totales().pedidosBot(), Comparator.reverseOrder())
                .thenComparing(UsoDTO.FilaLocal::nombre, Comparator.nullsLast(Comparator.naturalOrder())));
        return new UsoDTO.PorLocal(mes.toString(), filas);
    }

    // ======================================================================
    // Conteo de conversaciones (puro, testeable sin base)
    // ======================================================================

    /**
     * Inicios de ventana de una conversación, a partir de los mensajes del cliente en orden.
     * Un mensaje abre ventana si es el primero o si llegó 24 h o más después del inicio de la
     * ventana vigente.
     */
    static List<LocalDateTime> iniciosDeVentana(List<LocalDateTime> mensajesCliente) {
        List<LocalDateTime> inicios = new ArrayList<>();
        LocalDateTime vigente = null;
        for (LocalDateTime t : mensajesCliente) {
            if (vigente == null || !t.isBefore(vigente.plus(VENTANA))) {
                vigente = t;
                inicios.add(t);
            }
        }
        return inicios;
    }

    // ======================================================================
    // Medición
    // ======================================================================

    /**
     * Mide un mes para un local ({@code localId}) o para todos ({@code null}). Devuelve solo los
     * locales con algún dato.
     */
    Map<Long, Acumulado> medir(YearMonth mes, Long localId) {
        LocalDateTime inicio = mes.atDay(1).atStartOfDay();
        LocalDateTime fin = mes.plusMonths(1).atDay(1).atStartOfDay();
        Map<Long, Acumulado> resultado = new HashMap<>();

        contarConversaciones(resultado, inicio, fin, localId);
        contarMensajes(resultado, inicio, fin, localId);
        contarPedidos(resultado, inicio, fin, localId);
        contarPedidosBotPorDiaYCanal(resultado, inicio, fin, localId);
        contarReservasBot(resultado, inicio, fin, localId);
        return resultado;
    }

    /** Ventanas de 24 h y mensajes del cliente, por local, canal y día. */
    private void contarConversaciones(Map<Long, Acumulado> resultado, LocalDateTime inicio, LocalDateTime fin,
                                      Long localId) {
        Query q = em.createNativeQuery("""
                SELECT m.local_id, m.conversacion_id, c.canal, m.creado_en
                FROM inbox_mensajes m
                JOIN inbox_conversaciones c ON c.id = m.conversacion_id
                WHERE m.autor = 'CLIENTE'
                  AND m.creado_en >= :desde AND m.creado_en < :fin
                """ + filtroLocal("m", localId) + """
                 ORDER BY m.conversacion_id, m.creado_en, m.id
                """);
        q.setParameter("desde", inicio.minus(HISTORIA_PREVIA));
        q.setParameter("fin", fin);
        conLocal(q, localId);

        // Filas agrupadas por conversación (vienen ordenadas): se cierra cada grupo al cambiar de id.
        Long conversacionActual = null;
        Long localActual = null;
        String canalActual = null;
        List<LocalDateTime> mensajes = new ArrayList<>();
        for (Object fila : q.getResultList()) {
            Object[] f = (Object[]) fila;
            Long conversacion = aLong(f[1]);
            if (!conversacion.equals(conversacionActual)) {
                cerrarConversacion(resultado, localActual, canalActual, mensajes, inicio, fin);
                conversacionActual = conversacion;
                localActual = aLong(f[0]);
                canalActual = (String) f[2];
                mensajes = new ArrayList<>();
            }
            mensajes.add(aFechaHora(f[3]));
        }
        cerrarConversacion(resultado, localActual, canalActual, mensajes, inicio, fin);
    }

    private static void cerrarConversacion(Map<Long, Acumulado> resultado, Long localId, String canal,
                                           List<LocalDateTime> mensajes, LocalDateTime inicio, LocalDateTime fin) {
        if (localId == null || mensajes.isEmpty()) {
            return;
        }
        Acumulado a = resultado.computeIfAbsent(localId, k -> new Acumulado());
        long[] delCanal = a.porCanal.computeIfAbsent(canal, k -> new long[3]);
        for (LocalDateTime t : mensajes) {
            if (dentro(t, inicio, fin)) {
                a.mensajesCliente++;
                delCanal[1]++;
            }
        }
        for (LocalDateTime abre : iniciosDeVentana(mensajes)) {
            if (dentro(abre, inicio, fin)) {
                a.conversaciones++;
                delCanal[0]++;
                a.porDia.computeIfAbsent(abre.toLocalDate(), k -> new long[2])[0]++;
            }
        }
        if (delCanal[0] == 0 && delCanal[1] == 0 && delCanal[2] == 0) {
            // Solo tenía historia del mes anterior: no aparece en el desglose.
            a.porCanal.remove(canal);
        }
    }

    /** Respuestas del bot y de personas, derivaciones y conversaciones atendidas a mano. */
    private void contarMensajes(Map<Long, Acumulado> resultado, LocalDateTime inicio, LocalDateTime fin,
                                Long localId) {
        Query q = em.createNativeQuery("""
                SELECT m.local_id,
                       COUNT(*) FILTER (WHERE m.autor = 'BOT'
                                          AND (m.estado_envio IS NULL OR m.estado_envio <> 'FALLIDO')),
                       COUNT(*) FILTER (WHERE m.autor = 'HUMANO'
                                          AND (m.estado_envio IS NULL OR m.estado_envio <> 'FALLIDO')),
                       COUNT(*) FILTER (WHERE m.autor = 'SISTEMA' AND m.texto LIKE :prefijoDerivacion),
                       COUNT(DISTINCT m.conversacion_id) FILTER (WHERE m.autor = 'HUMANO')
                FROM inbox_mensajes m
                WHERE m.autor IN ('BOT', 'HUMANO', 'SISTEMA')
                  AND m.creado_en >= :inicio AND m.creado_en < :fin
                """ + filtroLocal("m", localId) + """
                 GROUP BY m.local_id
                """);
        q.setParameter("prefijoDerivacion", PREFIJO_DERIVACION);
        q.setParameter("inicio", inicio);
        q.setParameter("fin", fin);
        conLocal(q, localId);
        for (Object fila : q.getResultList()) {
            Object[] f = (Object[]) fila;
            Acumulado a = resultado.computeIfAbsent(aLong(f[0]), k -> new Acumulado());
            a.mensajesBot += aLong(f[1]);
            a.mensajesPersona += aLong(f[2]);
            a.derivaciones += aLong(f[3]);
            a.conversacionesConPersona += aLong(f[4]);
        }
    }

    /**
     * Pedidos del mes por tipo: BOT (origen BOT), SALON (comandas) y MANUAL (panel o mostrador).
     * La cantidad excluye los cancelados; el monto usa la misma regla de ingreso que los reportes
     * ({@code ReportesService.ESTADOS_CON_INGRESO}: sin PENDIENTE ni CANCELADO).
     */
    private void contarPedidos(Map<Long, Acumulado> resultado, LocalDateTime inicio, LocalDateTime fin,
                               Long localId) {
        Query q = em.createNativeQuery("""
                SELECT p.local_id,
                       CASE WHEN p.origen_pedido = 'BOT' THEN 'BOT'
                            WHEN p.modalidad = 'SALON' THEN 'SALON'
                            ELSE 'MANUAL' END,
                       COUNT(*) FILTER (WHERE p.estado <> 'CANCELADO'),
                       COALESCE(SUM(p.total) FILTER (WHERE p.estado NOT IN ('PENDIENTE', 'CANCELADO')), 0)
                FROM pedidos p
                WHERE p.hora_pedido >= :inicio AND p.hora_pedido < :fin
                """ + filtroLocal("p", localId) + """
                 GROUP BY 1, 2
                """);
        q.setParameter("inicio", inicio);
        q.setParameter("fin", fin);
        conLocal(q, localId);
        for (Object fila : q.getResultList()) {
            Object[] f = (Object[]) fila;
            Acumulado a = resultado.computeIfAbsent(aLong(f[0]), k -> new Acumulado());
            long cantidad = aLong(f[2]);
            BigDecimal monto = aDecimal(f[3]);
            switch ((String) f[1]) {
                case "BOT" -> {
                    a.pedidosBot += cantidad;
                    a.ventasBot = a.ventasBot.add(monto);
                }
                case "SALON" -> {
                    a.pedidosSalon += cantidad;
                    a.ventasSalon = a.ventasSalon.add(monto);
                }
                default -> {
                    a.pedidosManuales += cantidad;
                    a.ventasManuales = a.ventasManuales.add(monto);
                }
            }
        }
    }

    /** Pedidos del bot (sin cancelados) por día y por canal, para la serie diaria y el desglose. */
    private void contarPedidosBotPorDiaYCanal(Map<Long, Acumulado> resultado, LocalDateTime inicio,
                                              LocalDateTime fin, Long localId) {
        Query q = em.createNativeQuery("""
                SELECT p.local_id, CAST(p.hora_pedido AS DATE), COALESCE(p.canal, 'WHATSAPP'), COUNT(*)
                FROM pedidos p
                WHERE p.origen_pedido = 'BOT' AND p.estado <> 'CANCELADO'
                  AND p.hora_pedido >= :inicio AND p.hora_pedido < :fin
                """ + filtroLocal("p", localId) + """
                 GROUP BY 1, 2, 3
                """);
        q.setParameter("inicio", inicio);
        q.setParameter("fin", fin);
        conLocal(q, localId);
        for (Object fila : q.getResultList()) {
            Object[] f = (Object[]) fila;
            Acumulado a = resultado.computeIfAbsent(aLong(f[0]), k -> new Acumulado());
            long cantidad = aLong(f[3]);
            a.porDia.computeIfAbsent(aFecha(f[1]), k -> new long[2])[1] += cantidad;
            a.porCanal.computeIfAbsent((String) f[2], k -> new long[3])[2] += cantidad;
        }
    }

    /**
     * Reservas que tomó el bot para el mes (por la fecha de la reserva: la tabla no guarda cuándo
     * se creó), sin las canceladas. Se reconocen por el requestId que arma la tool del bot; las
     * que llegaban por la API vieja de n8n no se pueden distinguir y no cuentan.
     */
    private void contarReservasBot(Map<Long, Acumulado> resultado, LocalDateTime inicio, LocalDateTime fin,
                                   Long localId) {
        Query q = em.createNativeQuery("""
                SELECT r.local_id, COUNT(*)
                FROM reservas r
                WHERE r.request_id LIKE :sufijoBot AND r.estado <> 'CANCELADA'
                  AND r.hora_reserva >= :inicio AND r.hora_reserva < :fin
                """ + filtroLocal("r", localId) + """
                 GROUP BY r.local_id
                """);
        q.setParameter("sufijoBot", SUFIJO_RESERVA_BOT);
        q.setParameter("inicio", inicio);
        q.setParameter("fin", fin);
        conLocal(q, localId);
        for (Object fila : q.getResultList()) {
            Object[] f = (Object[]) fila;
            resultado.computeIfAbsent(aLong(f[0]), k -> new Acumulado()).reservasBot += aLong(f[1]);
        }
    }

    // ======================================================================
    // Auxiliares
    // ======================================================================

    private static String filtroLocal(String alias, Long localId) {
        return localId == null ? "" : "  AND " + alias + ".local_id = :localId\n";
    }

    private static void conLocal(Query q, Long localId) {
        if (localId != null) {
            q.setParameter("localId", localId);
        }
    }

    private static boolean dentro(LocalDateTime t, LocalDateTime inicio, LocalDateTime fin) {
        return !t.isBefore(inicio) && t.isBefore(fin);
    }

    private static String nombreCanal(String canal) {
        try {
            return ChannelName.valueOf(canal).getNombreVisible();
        } catch (IllegalArgumentException | NullPointerException e) {
            return canal;
        }
    }

    private static long aLong(Object o) {
        return o == null ? 0L : ((Number) o).longValue();
    }

    private static BigDecimal aDecimal(Object o) {
        if (o == null) {
            return BigDecimal.ZERO;
        }
        if (o instanceof BigDecimal b) {
            return b;
        }
        return new BigDecimal(o.toString());
    }

    /** El driver puede devolver {@link Timestamp} o {@link LocalDateTime} según la versión de Hibernate. */
    private static LocalDateTime aFechaHora(Object o) {
        if (o instanceof LocalDateTime t) {
            return t;
        }
        if (o instanceof Timestamp ts) {
            return ts.toLocalDateTime();
        }
        if (o instanceof java.time.Instant i) {
            return LocalDateTime.ofInstant(i, ZonaHoraria.ZONA);
        }
        if (o instanceof java.time.OffsetDateTime odt) {
            return odt.atZoneSameInstant(ZonaHoraria.ZONA).toLocalDateTime();
        }
        throw new IllegalStateException("Tipo de fecha inesperado: " + (o == null ? "null" : o.getClass()));
    }

    private static LocalDate aFecha(Object o) {
        if (o instanceof LocalDate d) {
            return d;
        }
        if (o instanceof java.sql.Date d) {
            return d.toLocalDate();
        }
        return aFechaHora(o).toLocalDate();
    }

    /** Lo medido de un local en un mes, mientras se arma. */
    static final class Acumulado {
        long conversaciones;
        long mensajesCliente;
        long mensajesBot;
        long mensajesPersona;
        long pedidosBot;
        BigDecimal ventasBot = BigDecimal.ZERO;
        long pedidosManuales;
        BigDecimal ventasManuales = BigDecimal.ZERO;
        long pedidosSalon;
        BigDecimal ventasSalon = BigDecimal.ZERO;
        long reservasBot;
        long derivaciones;
        long conversacionesConPersona;
        /** canal → {conversaciones, mensajes del cliente, pedidos del bot}. Ordenado para que la salida sea estable. */
        final Map<String, long[]> porCanal = new TreeMap<>();
        /** día → {conversaciones, pedidos del bot}. */
        final Map<LocalDate, long[]> porDia = new LinkedHashMap<>();

        UsoDTO.Totales totales(YearMonth mes) {
            long pedidos = pedidosBot + pedidosManuales + pedidosSalon;
            Double porcentaje = pedidos == 0 ? null
                    : BigDecimal.valueOf(pedidosBot * 100L)
                        .divide(BigDecimal.valueOf(pedidos), 1, RoundingMode.HALF_UP)
                        .doubleValue();
            return new UsoDTO.Totales(mes.toString(), conversaciones, mensajesCliente, mensajesBot, mensajesPersona,
                    pedidosBot, ventasBot, pedidosManuales, ventasManuales, pedidosSalon, ventasSalon,
                    porcentaje, reservasBot, derivaciones, conversacionesConPersona);
        }
    }
}
