package com.dioburger.caja;

import com.fasterxml.jackson.annotation.JsonInclude;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;

/**
 * Contratos de {@code /api/caja} (ADR-022). Los nombres de los campos son los que consume la
 * pantalla de caja del front: no renombrar sin cambiar {@code front/lib/api/caja.ts}.
 */
public final class CajaDTO {

    private CajaDTO() {
    }

    /**
     * Una caja con su resumen. Abierta: el resumen es en vivo (hasta ahora). Cerrada: es el que
     * se congeló al cerrar.
     *
     * @param ventasPorMedio   los cinco medios de pago, en el orden del enum (0 si no hubo ventas)
     * @param totalVentas      suma de los totales de los pedidos que cuentan (sin propinas)
     * @param propinas         propinas de esos pedidos, aparte del total
     * @param ingresos         suma de los movimientos INGRESO
     * @param egresos          suma de los movimientos EGRESO
     * @param efectivoEsperado monto inicial + ventas en EFECTIVO + ingresos − egresos
     * @param pedidos          cantidad de pedidos que cuentan
     * @param diferencia       efectivo contado − efectivo esperado (null si está abierta)
     * @param movimientos      null en el historial (no viaja)
     */
    public record Detalle(Long id, boolean abierta, LocalDateTime abiertaEn, String abiertaPor,
                          BigDecimal montoInicial, LocalDateTime cerradaEn, String cerradaPor,
                          BigDecimal efectivoContado, BigDecimal diferencia, String observaciones,
                          List<VentaPorMedio> ventasPorMedio, BigDecimal totalVentas, BigDecimal propinas,
                          BigDecimal ingresos, BigDecimal egresos, BigDecimal efectivoEsperado, int pedidos,
                          @JsonInclude(JsonInclude.Include.NON_NULL) List<Movimiento> movimientos) {
    }

    /** Ventas de un medio de pago en el turno. */
    public record VentaPorMedio(String medioPago, long cantidad, BigDecimal total) {
    }

    public record Movimiento(Long id, String tipo, BigDecimal monto, String concepto,
                             LocalDateTime creadoEn, String creadoPor) {
    }

    /** Cuerpo de {@code POST /abrir}. */
    public record Abrir(BigDecimal montoInicial) {
    }

    /** Cuerpo de {@code POST /movimientos}. {@code tipo}: INGRESO o EGRESO. */
    public record NuevoMovimiento(String tipo, BigDecimal monto, String concepto) {
    }

    /** Cuerpo de {@code POST /cerrar}. Las observaciones son opcionales. */
    public record Cerrar(BigDecimal efectivoContado, String observaciones) {
    }
}
