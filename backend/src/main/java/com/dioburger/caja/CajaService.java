package com.dioburger.caja;

import com.dioburger.exception.NotFoundException;
import com.dioburger.model.entity.Local;
import com.dioburger.salon.PagoMesa;
import com.dioburger.salon.PagoMesaRepository;
import com.dioburger.model.enums.EstadoPago;
import com.dioburger.model.enums.EstadoPedido;
import com.dioburger.model.enums.MedioPago;
import com.dioburger.model.enums.Modalidad;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.EnumMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;

/**
 * Caja del local (ADR-022): abrir el turno con un monto inicial, cargar ingresos y egresos de
 * efectivo, y cerrar contando el efectivo.
 *
 * <p>Las ventas no se copian a la caja: se calculan con {@link CajaRepository#ventasPorMedio}
 * sobre los pedidos del local en la ventana del turno (abierta → cerrada, o ahora si sigue
 * abierta). Al cerrar, el resumen se congela en la fila de la caja.
 *
 * <p>{@code efectivoEsperado = montoInicial + ventas en EFECTIVO + ingresos − egresos}. Las
 * propinas se informan aparte y no entran en el esperado (en general se las lleva el mozo).
 *
 * <p>El local lo resuelve el controller con {@code TenantGuard}; una caja de otro local se
 * responde 404.
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class CajaService {

    /** Tope de DECIMAL(12,2): un monto más grande es un error de tipeo (400, no 500). */
    static final BigDecimal MONTO_MAXIMO = new BigDecimal("9999999999.99");
    static final int CONCEPTO_MAX = 200;
    static final int OBSERVACIONES_MAX = 500;
    /** Historial sin fechas: los últimos 30 días. */
    static final int DIAS_HISTORIAL_POR_DEFECTO = 30;

    private static final TypeReference<List<CajaDTO.VentaPorMedio>> LISTA_VENTAS = new TypeReference<>() {
    };

    private final CajaRepository cajaRepository;
    private final PagoMesaRepository pagoMesaRepository;
    private final CajaMovimientoRepository movimientoRepository;
    private final ObjectMapper objectMapper;

    // ==================== Lectura ====================

    /** La caja abierta del local con el resumen en vivo, o vacío si no hay ninguna abierta. */
    @Transactional(readOnly = true)
    public Optional<CajaDTO.Detalle> actual(Local local) {
        return cajaRepository.findAbierta(local).map(caja -> detalle(caja));
    }

    /** Una caja del local (abierta o cerrada) con sus movimientos. */
    @Transactional(readOnly = true)
    public CajaDTO.Detalle detalle(Local local, Long cajaId) {
        Caja caja = cajaRepository.findById(cajaId).orElse(null);
        if (caja == null || caja.getLocal() == null || !caja.getLocal().getId().equals(local.getId())) {
            if (caja != null) {
                log.warn("🚫 Intento cross-tenant en la caja: caja {} pedida desde el local {}", cajaId, local.getId());
            }
            throw new NotFoundException("Caja " + cajaId + " no encontrada");
        }
        return detalle(caja);
    }

    /**
     * Cajas cerradas del local abiertas entre {@code desde} y {@code hasta} (inclusive), la más
     * nueva primero, sin movimientos. Sin fechas: los últimos 30 días.
     *
     * @throws IllegalArgumentException {@code desde} posterior a {@code hasta} (400)
     */
    @Transactional(readOnly = true)
    public List<CajaDTO.Detalle> historial(Local local, LocalDate desde, LocalDate hasta) {
        LocalDate fin = hasta != null ? hasta : LocalDate.now();
        LocalDate inicio = desde != null ? desde : fin.minusDays(DIAS_HISTORIAL_POR_DEFECTO);
        if (inicio.isAfter(fin)) {
            throw new IllegalArgumentException("La fecha desde no puede ser posterior a la fecha hasta");
        }
        return cajaRepository.findCerradas(local, inicio.atStartOfDay(), fin.plusDays(1).atStartOfDay()).stream()
                .map(caja -> armar(caja, resumenCongelado(caja), null))
                .toList();
    }

    // ==================== Escritura ====================

    /**
     * Abre el turno de caja.
     *
     * @throws IllegalArgumentException     monto inicial faltante, negativo o enorme (400)
     * @throws CajaEstadoInvalidoException ya hay una caja abierta en el local (409)
     */
    @Transactional
    public CajaDTO.Detalle abrir(Local local, CajaDTO.Abrir pedido, String username) {
        BigDecimal montoInicial = monto(pedido != null ? pedido.montoInicial() : null, "el monto inicial", true);
        if (cajaRepository.findAbierta(local).isPresent()) {
            throw new CajaEstadoInvalidoException("Ya hay una caja abierta: cerrala antes de abrir otra");
        }
        // saveAndFlush: si otra apertura ganó la carrera, el índice único parcial salta acá
        // (DataIntegrityViolationException → 409 en el handler global).
        Caja caja = cajaRepository.saveAndFlush(Caja.builder()
                .local(local)
                .abiertaEn(ahora().truncatedTo(ChronoUnit.SECONDS))
                .abiertaPor(username)
                .montoInicial(montoInicial)
                .build());
        log.info("💰 Caja {} abierta en el local {} por {} con ${}", caja.getId(), local.getId(), username, montoInicial);
        return detalle(caja);
    }

    /**
     * Registra un ingreso o egreso de efectivo en la caja abierta.
     *
     * @throws IllegalArgumentException     tipo inválido, monto ≤ 0 o concepto vacío/largo (400)
     * @throws CajaEstadoInvalidoException no hay caja abierta (409)
     */
    @Transactional
    public CajaDTO.Detalle registrarMovimiento(Local local, CajaDTO.NuevoMovimiento pedido, String username) {
        if (pedido == null) {
            throw new IllegalArgumentException("Indicá el tipo, el monto y el concepto del movimiento");
        }
        CajaMovimiento.Tipo tipo = tipo(pedido.tipo());
        BigDecimal monto = monto(pedido.monto(), "el monto", false);
        String concepto = pedido.concepto() != null ? pedido.concepto().trim() : "";
        if (concepto.isEmpty()) {
            throw new IllegalArgumentException("Indicá el concepto del movimiento (ej. \"pago a proveedor\")");
        }
        if (concepto.length() > CONCEPTO_MAX) {
            throw new IllegalArgumentException("El concepto no puede superar los " + CONCEPTO_MAX + " caracteres");
        }

        Caja caja = cajaRepository.findAbiertaForUpdate(local)
                .orElseThrow(() -> new CajaEstadoInvalidoException("No hay una caja abierta: abrila para registrar movimientos"));
        movimientoRepository.save(CajaMovimiento.builder()
                .caja(caja)
                .tipo(tipo)
                .monto(monto)
                .concepto(concepto)
                .creadoEn(ahora())
                .creadoPor(username)
                .build());
        log.info("💰 Caja {}: {} de ${} ({}) por {}", caja.getId(), tipo, monto, concepto, username);
        return detalle(caja);
    }

    /**
     * Cierra la caja abierta con el efectivo contado. Calcula el resumen hasta ahora, lo congela
     * en la fila y guarda la diferencia contra el esperado.
     *
     * @throws IllegalArgumentException     efectivo contado faltante o negativo, observaciones largas (400)
     * @throws CajaEstadoInvalidoException no hay caja abierta (409)
     */
    @Transactional
    public CajaDTO.Detalle cerrar(Local local, CajaDTO.Cerrar pedido, String username) {
        BigDecimal contado = monto(pedido != null ? pedido.efectivoContado() : null, "el efectivo contado", true);
        String observaciones = pedido.observaciones() != null ? pedido.observaciones().trim() : null;
        if (observaciones != null && observaciones.length() > OBSERVACIONES_MAX) {
            throw new IllegalArgumentException("Las observaciones no pueden superar los " + OBSERVACIONES_MAX + " caracteres");
        }

        Caja caja = cajaRepository.findAbiertaForUpdate(local)
                .orElseThrow(() -> new CajaEstadoInvalidoException("No hay una caja abierta para cerrar"));
        LocalDateTime cierre = ahora();
        if (cierre.isBefore(caja.getAbiertaEn())) {
            cierre = caja.getAbiertaEn();
        }
        Resumen resumen = calcular(caja, cierre);

        caja.setCerradaEn(cierre);
        caja.setCerradaPor(username);
        caja.setEfectivoContado(contado);
        caja.setDiferencia(contado.subtract(resumen.efectivoEsperado()));
        caja.setObservaciones(observaciones == null || observaciones.isEmpty() ? null : observaciones);
        caja.setTotalVentas(resumen.totalVentas());
        caja.setPropinas(resumen.propinas());
        caja.setIngresos(resumen.ingresos());
        caja.setEgresos(resumen.egresos());
        caja.setEfectivoEsperado(resumen.efectivoEsperado());
        caja.setPedidos(resumen.pedidos());
        caja.setVentasPorMedio(aJson(resumen.ventasPorMedio()));
        cajaRepository.save(caja);

        log.info("💰 Caja {} cerrada por {}: esperado ${}, contado ${}, diferencia ${}",
                caja.getId(), username, resumen.efectivoEsperado(), contado, caja.getDiferencia());
        return armar(caja, resumen, movimientos(caja));
    }

    // ==================== Resumen ====================

    /** Totales de un turno. */
    record Resumen(List<CajaDTO.VentaPorMedio> ventasPorMedio, BigDecimal totalVentas, BigDecimal propinas,
                   BigDecimal ingresos, BigDecimal egresos, BigDecimal efectivoEsperado, int pedidos) {
    }

    private CajaDTO.Detalle detalle(Caja caja) {
        List<CajaMovimiento> movimientos = movimientoRepository.findByCajaOrderByCreadoEnAscIdAsc(caja);
        Resumen resumen = caja.estaAbierta() ? calcular(caja, ahora(), movimientos) : resumenCongelado(caja);
        return armar(caja, resumen, movimientos.stream().map(CajaService::movimiento).toList());
    }

    private Resumen calcular(Caja caja, LocalDateTime hasta) {
        return calcular(caja, hasta, movimientoRepository.findByCajaOrderByCreadoEnAscIdAsc(caja));
    }

    /** Resumen en vivo: ventas de los pedidos en [abiertaEn, hasta] y los movimientos cargados. */
    private Resumen calcular(Caja caja, LocalDateTime hasta, List<CajaMovimiento> movimientos) {
        Map<MedioPago, CajaDTO.VentaPorMedio> porMedio = new EnumMap<>(MedioPago.class);
        BigDecimal totalVentas = BigDecimal.ZERO;
        BigDecimal propinas = BigDecimal.ZERO;
        long pedidos = 0;
        List<Object[]> filas = cajaRepository.ventasPorMedio(caja.getLocal(), caja.getAbiertaEn(), hasta,
                EstadoPedido.CANCELADO, EstadoPago.RECHAZADO, Modalidad.SALON);
        for (Object[] fila : filas) {
            MedioPago medio = (MedioPago) fila[0];
            long cantidad = ((Number) fila[1]).longValue();
            BigDecimal total = decimal(fila[2]);
            porMedio.put(medio, new CajaDTO.VentaPorMedio(medio.name(), cantidad, total));
            totalVentas = totalVentas.add(total);
            propinas = propinas.add(decimal(fila[3]));
            pedidos += cantidad;
        }
        repartirCuentasDivididas(caja, hasta, porMedio);
        List<CajaDTO.VentaPorMedio> ventas = new ArrayList<>();
        for (MedioPago medio : MedioPago.values()) {
            ventas.add(porMedio.getOrDefault(medio, new CajaDTO.VentaPorMedio(medio.name(), 0, dosDecimales(BigDecimal.ZERO))));
        }

        BigDecimal ingresos = BigDecimal.ZERO;
        BigDecimal egresos = BigDecimal.ZERO;
        for (CajaMovimiento m : movimientos) {
            if (m.getTipo() == CajaMovimiento.Tipo.INGRESO) {
                ingresos = ingresos.add(m.getMonto());
            } else {
                egresos = egresos.add(m.getMonto());
            }
        }
        BigDecimal ventasEfectivo = porMedio.containsKey(MedioPago.EFECTIVO)
                ? porMedio.get(MedioPago.EFECTIVO).total() : BigDecimal.ZERO;
        BigDecimal esperado = caja.getMontoInicial().add(ventasEfectivo).add(ingresos).subtract(egresos);

        return new Resumen(ventas, dosDecimales(totalVentas), dosDecimales(propinas), dosDecimales(ingresos),
                dosDecimales(egresos), dosDecimales(esperado), (int) pedidos);
    }

    /**
     * Una cuenta del salón dividida en varios pagos (ADR-023) deja todas sus comandas con el medio
     * del pago más grande. Acá se pasa cada parte restante al medio con que se pagó de verdad,
     * para que el efectivo esperado no cuente lo que entró por tarjeta (ni al revés).
     */
    private void repartirCuentasDivididas(Caja caja, LocalDateTime hasta, Map<MedioPago, CajaDTO.VentaPorMedio> porMedio) {
        Map<String, List<PagoMesa>> porCuenta = new java.util.LinkedHashMap<>();
        for (PagoMesa pago : pagoMesaRepository.findByLocalAndCerradaEnBetweenOrderByCuentaAscIdAsc(
                caja.getLocal(), caja.getAbiertaEn(), hasta)) {
            porCuenta.computeIfAbsent(pago.getCuenta(), k -> new ArrayList<>()).add(pago);
        }
        for (List<PagoMesa> pagos : porCuenta.values()) {
            if (pagos.size() < 2) {
                continue;
            }
            // Mismo criterio que SalonService.cobrar: el primero de los más grandes.
            PagoMesa principal = pagos.get(0);
            for (PagoMesa pago : pagos) {
                if (pago.getMonto().compareTo(principal.getMonto()) > 0) {
                    principal = pago;
                }
            }
            for (PagoMesa pago : pagos) {
                if (pago != principal && pago.getMedioPago() != principal.getMedioPago()) {
                    sumar(porMedio, principal.getMedioPago(), pago.getMonto().negate());
                    sumar(porMedio, pago.getMedioPago(), pago.getMonto());
                }
            }
        }
    }

    private static void sumar(Map<MedioPago, CajaDTO.VentaPorMedio> porMedio, MedioPago medio, BigDecimal monto) {
        CajaDTO.VentaPorMedio actual = porMedio.get(medio);
        porMedio.put(medio, actual == null
                ? new CajaDTO.VentaPorMedio(medio.name(), 0, monto)
                : new CajaDTO.VentaPorMedio(medio.name(), actual.cantidad(), actual.total().add(monto)));
    }

    /** Resumen de una caja cerrada: lo que se guardó al cerrar, sin mirar los pedidos de nuevo. */
    private Resumen resumenCongelado(Caja caja) {
        return new Resumen(deJson(caja), cero(caja.getTotalVentas()), cero(caja.getPropinas()),
                cero(caja.getIngresos()), cero(caja.getEgresos()), cero(caja.getEfectivoEsperado()),
                caja.getPedidos() != null ? caja.getPedidos() : 0);
    }

    private CajaDTO.Detalle armar(Caja caja, Resumen r, List<CajaDTO.Movimiento> movimientos) {
        return new CajaDTO.Detalle(caja.getId(), caja.estaAbierta(), caja.getAbiertaEn(), caja.getAbiertaPor(),
                caja.getMontoInicial(), caja.getCerradaEn(), caja.getCerradaPor(), caja.getEfectivoContado(),
                caja.getDiferencia(), caja.getObservaciones(), r.ventasPorMedio(), r.totalVentas(), r.propinas(),
                r.ingresos(), r.egresos(), r.efectivoEsperado(), r.pedidos(), movimientos);
    }

    private List<CajaDTO.Movimiento> movimientos(Caja caja) {
        return movimientoRepository.findByCajaOrderByCreadoEnAscIdAsc(caja).stream()
                .map(CajaService::movimiento).toList();
    }

    private static CajaDTO.Movimiento movimiento(CajaMovimiento m) {
        return new CajaDTO.Movimiento(m.getId(), m.getTipo().name(), m.getMonto(), m.getConcepto(),
                m.getCreadoEn(), m.getCreadoPor());
    }

    // ==================== Validaciones y utilidades ====================

    /**
     * Monto con dos decimales. {@code ceroValido}: el monto inicial y el contado pueden ser 0;
     * un movimiento no.
     */
    private static BigDecimal monto(BigDecimal valor, String nombre, boolean ceroValido) {
        if (valor == null) {
            throw new IllegalArgumentException("Indicá " + nombre);
        }
        BigDecimal monto = dosDecimales(valor);
        if (ceroValido ? monto.signum() < 0 : monto.signum() <= 0) {
            throw new IllegalArgumentException(ceroValido
                    ? "El valor de " + nombre + " no puede ser negativo"
                    : "El valor de " + nombre + " tiene que ser mayor a 0");
        }
        if (monto.compareTo(MONTO_MAXIMO) > 0) {
            throw new IllegalArgumentException("El valor de " + nombre + " es demasiado grande");
        }
        return monto;
    }

    private static CajaMovimiento.Tipo tipo(String valor) {
        if (valor == null || valor.isBlank()) {
            throw new IllegalArgumentException("Indicá si el movimiento es un INGRESO o un EGRESO");
        }
        try {
            return CajaMovimiento.Tipo.valueOf(valor.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException e) {
            throw new IllegalArgumentException("Tipo de movimiento inválido: " + valor + " (INGRESO o EGRESO)");
        }
    }

    private static BigDecimal decimal(Object valor) {
        if (valor == null) {
            return dosDecimales(BigDecimal.ZERO);
        }
        if (valor instanceof BigDecimal bd) {
            return dosDecimales(bd);
        }
        return dosDecimales(new BigDecimal(valor.toString()));
    }

    private static BigDecimal cero(BigDecimal valor) {
        return valor != null ? valor : dosDecimales(BigDecimal.ZERO);
    }

    private static BigDecimal dosDecimales(BigDecimal valor) {
        return valor.setScale(2, RoundingMode.HALF_UP);
    }

    private String aJson(List<CajaDTO.VentaPorMedio> ventas) {
        try {
            return objectMapper.writeValueAsString(ventas);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("No se pudo guardar el resumen de la caja", e);
        }
    }

    private List<CajaDTO.VentaPorMedio> deJson(Caja caja) {
        if (caja.getVentasPorMedio() == null || caja.getVentasPorMedio().isBlank()) {
            return List.of();
        }
        try {
            return objectMapper.readValue(caja.getVentasPorMedio(), LISTA_VENTAS);
        } catch (JsonProcessingException e) {
            log.error("❌ Resumen ilegible en la caja {}: {}", caja.getId(), e.getMessage());
            return List.of();
        }
    }

    private static LocalDateTime ahora() {
        return LocalDateTime.now();
    }
}
