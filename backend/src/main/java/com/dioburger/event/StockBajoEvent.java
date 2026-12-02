package com.dioburger.event;

import com.dioburger.model.enums.UnidadMedida;

import java.math.BigDecimal;

/**
 * Evento de dominio: un ingrediente cruzó su stock mínimo al descontar stock (L4, ADR-008).
 *
 * <p>Se publica una sola vez por cruce: cuando el stock pasa de estar por encima del mínimo a
 * quedar en o por debajo de él. Si el ingrediente no tiene {@code stockMinimo} configurado,
 * nunca se publica. Lo consumirá la capa de emails; hoy solo hay un listener que loguea.
 *
 * <p>Lleva datos planos (no la entidad) para que el listener pueda correr después del commit,
 * fuera de la sesión de Hibernate.
 */
public record StockBajoEvent(
        Long localId,
        Long ingredienteId,
        String nombreIngrediente,
        BigDecimal stockActual,
        BigDecimal stockMinimo,
        UnidadMedida unidadMedida
) {
}
