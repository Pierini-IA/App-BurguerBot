package com.dioburger.mail;

import com.dioburger.model.enums.UnidadMedida;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/**
 * Números de un local para el resumen diario o semanal (ADR-014). Datos planos, ya calculados
 * dentro de la transacción de lectura: el email se arma y se encola afuera.
 *
 * @param pedidos        pedidos que cuentan como ingreso ({@code ReportesService.ESTADOS_CON_INGRESO})
 * @param ingresos       suma de esos pedidos
 * @param ticketPromedio ingresos / pedidos (0 si no hubo)
 * @param cancelados     pedidos CANCELADO del período (informativo)
 * @param topProductos   hasta 5 productos por unidades vendidas en pedidos con ingreso
 * @param stockBajo      ingredientes que hoy están en o por debajo de su mínimo
 * @param destinatarios  a quién mandarlo (local + ADMIN con email)
 */
public record ResumenLocal(
        Long localId,
        String nombreLocal,
        LocalDate desde,
        LocalDate hasta,
        long pedidos,
        BigDecimal ingresos,
        BigDecimal ticketPromedio,
        long cancelados,
        List<ProductoVendido> topProductos,
        List<IngredienteBajo> stockBajo,
        List<DestinatariosLocal.Destinatario> destinatarios
) {

    public record ProductoVendido(String nombre, long unidades) {
    }

    public record IngredienteBajo(String nombre, BigDecimal stockActual, BigDecimal stockMinimo,
                                  UnidadMedida unidadMedida) {
    }
}
