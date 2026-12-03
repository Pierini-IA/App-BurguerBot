package com.dioburger.salon;

import com.fasterxml.jackson.annotation.JsonInclude;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;

/**
 * Contratos de {@code /api/salon} (ADR-019). Los nombres de los campos son los que consume la
 * pantalla del mozo: no renombrar sin cambiar el front.
 */
public final class SalonDTO {

    private SalonDTO() {
    }

    /** Estado de una mesa en el salón; sale de las columnas de sesión de {@code mesas}. */
    public enum EstadoMesa {
        LIBRE, OCUPADA, CUENTA_PEDIDA
    }

    /**
     * Una mesa del salón. En la grilla ({@code GET /mesas}) no viaja {@code comandasDetalle};
     * en el detalle sí (lista vacía si la mesa está libre).
     *
     * @param total          suma de las comandas abiertas (0 si está libre)
     * @param comandas       cantidad de comandas abiertas
     * @param comandasListas comandas abiertas en LISTO: para llevar a la mesa
     */
    public record Mesa(Long id, Integer numero, Integer capacidad, EstadoMesa estado, Integer comensales,
                       LocalDateTime abiertaEn, String mozo, BigDecimal total, int comandas, int comandasListas,
                       @JsonInclude(JsonInclude.Include.NON_NULL) List<Comanda> comandasDetalle) {
    }

    /**
     * Una comanda abierta de la mesa (un pedido SALON).
     *
     * @param estadoNombre nombre que el local le puso a ese estado (estados editables, ADR-017)
     */
    public record Comanda(Long id, String estado, String estadoNombre, LocalDateTime horaPedido,
                          BigDecimal total, List<Item> items) {
    }

    public record Item(Integer cantidad, String producto, List<String> extras, String observaciones,
                       BigDecimal subtotal) {
    }

    /** Cuerpo de {@code POST /mesas/{id}/comandas}. {@code comensales} es obligatorio si la mesa está libre. */
    public record NuevaComanda(Integer comensales, List<ItemNuevo> items) {
    }

    public record ItemNuevo(Long productoId, Integer cantidad, List<Long> extrasIds, String observaciones) {
    }

    /** Cuerpo de {@code POST /mesas/{id}/cobrar}. La propina es opcional. */
    public record Cobrar(String medioPago, BigDecimal propina) {
    }

    /** Cuerpo de {@code POST /mesas/{id}/mover}. */
    public record Mover(Long destinoMesaId) {
    }

    /** Respuesta de cobrar: lo que se cobró y cuántas comandas se cerraron. */
    public record Cobro(Long mesaId, Integer numero, BigDecimal total, BigDecimal propina, String medioPago,
                        int comandas) {
    }
}
