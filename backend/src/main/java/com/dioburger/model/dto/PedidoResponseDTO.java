package com.dioburger.model.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.math.BigDecimal;
import java.time.LocalDateTime;

/**
 * DTO de respuesta al crear un pedido exitosamente.
 * Devuelve información básica del pedido creado.
 *
 * @author Dio Burger Team
 * @version 1.0
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class PedidoResponseDTO {

    /**
     * ID único del pedido en la base de datos.
     */
    private Long id;

    /**
     * Request ID usado para garantizar idempotencia.
     */
    private String requestId;

    /**
     * Estado actual del pedido.
     */
    private String estado;

    /**
     * Total a pagar en pesos argentinos (ítems + envío).
     */
    private BigDecimal total;

    /**
     * Costo de envío incluido en el total (solo DELIVERY; 0 = sin costo). ADR-015.
     */
    private BigDecimal costoEnvio;

    /**
     * Hora en que se registró el pedido.
     */
    private LocalDateTime horaPedido;

    /**
     * Hora para la que el cliente programó el pedido (solo hoy, ADR-017); null = lo antes posible.
     */
    private LocalDateTime horaProgramada;

    /**
     * Modalidad del pedido (DELIVERY, RETIRAR o SALON).
     */
    private String modalidad;

    /**
     * Número de mesa si el pedido es una comanda del salón (ADR-019); null en el resto.
     */
    private Integer mesaNumero;

    /**
     * Medio de pago seleccionado.
     */
    private String medioPago;

    /**
     * Estado del pago (PENDIENTE, PAGADO, RECHAZADO).
     */
    private String estadoPago;
}
