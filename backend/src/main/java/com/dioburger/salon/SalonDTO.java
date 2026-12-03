package com.dioburger.salon;

import com.fasterxml.jackson.annotation.JsonCreator;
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
     * @param posX           columna en el mapa del salón (ADR-024); null = sin ubicar
     * @param posY           fila en el mapa del salón; null = sin ubicar
     * @param forma          CUADRADA, REDONDA o RECTANGULAR
     * @param sector         "Salón", "Vereda"...; null = sin sector
     */
    public record Mesa(Long id, Integer numero, Integer capacidad, EstadoMesa estado, Integer comensales,
                       LocalDateTime abiertaEn, String mozo, BigDecimal total, int comandas, int comandasListas,
                       @JsonInclude(JsonInclude.Include.NON_NULL) List<Comanda> comandasDetalle,
                       Integer posX, Integer posY, String forma, String sector) {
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

    /**
     * Cuerpo de {@code POST /mesas/{id}/comandas}. {@code comensales} es obligatorio si la mesa está libre.
     *
     * @param requestId opcional: id que genera el celular del mozo para no duplicar la comanda si
     *                  reintenta después de perder la respuesta (ADR-024). Repetido = no se crea
     *                  nada y se devuelve la mesa.
     */
    public record NuevaComanda(Integer comensales, List<ItemNuevo> items, String requestId) {

        @JsonCreator
        public NuevaComanda {
        }

        /** Comanda sin requestId (cada envío es una comanda nueva). */
        public NuevaComanda(Integer comensales, List<ItemNuevo> items) {
            this(comensales, items, null);
        }
    }

    public record ItemNuevo(Long productoId, Integer cantidad, List<Long> extrasIds, String observaciones) {
    }

    /**
     * Cuerpo de {@code POST /mesas/{id}/cobrar}. La propina es opcional y es de la mesa entera.
     *
     * <ul>
     *   <li>Un solo pago: {@code {"medioPago": "EFECTIVO", "propina": 1500}}.</li>
     *   <li>Cuenta dividida (ADR-023): {@code {"pagos": [{"medioPago": "EFECTIVO", "monto": 10000},
     *       {"medioPago": "QR", "monto": 15000}], "propina": 1500}}. Los montos tienen que sumar
     *       exactamente el total de la mesa; con {@code pagos} se ignora {@code medioPago}.</li>
     * </ul>
     */
    public record Cobrar(String medioPago, BigDecimal propina, List<PagoNuevo> pagos) {

        @JsonCreator
        public Cobrar {
        }

        /** Un solo pago (el cuerpo de siempre). */
        public Cobrar(String medioPago, BigDecimal propina) {
            this(medioPago, propina, null);
        }

        /** ¿Viene la cuenta dividida? */
        public boolean dividida() {
            return pagos != null && !pagos.isEmpty();
        }
    }

    /** Una parte de la cuenta dividida. */
    public record PagoNuevo(String medioPago, BigDecimal monto) {
    }

    /** Cuerpo de {@code POST /mesas/{id}/mover}. */
    public record Mover(Long destinoMesaId) {
    }

    /** Cuerpo de {@code POST /mesas/{id}/unir}: la mesa que se suma a esta (ADR-023). */
    public record Unir(Long origenMesaId) {
    }

    /**
     * Respuesta de cobrar: lo que se cobró y cuántas comandas se cerraron.
     *
     * @param medioPago el del pago más grande (es el que queda en las comandas)
     * @param pagos     los pagos de la cuenta; uno solo si no se dividió
     */
    public record Cobro(Long mesaId, Integer numero, BigDecimal total, BigDecimal propina, String medioPago,
                        int comandas, List<Pago> pagos) {
    }

    /** Un pago registrado de la cuenta. */
    public record Pago(String medioPago, BigDecimal monto) {
    }
}
