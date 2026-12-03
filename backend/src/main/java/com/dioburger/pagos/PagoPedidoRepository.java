package com.dioburger.pagos;

import com.dioburger.model.entity.Pedido;
import com.dioburger.model.enums.EstadoPago;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.Repository;
import org.springframework.data.repository.query.Param;

import java.time.LocalDateTime;
import java.util.Optional;

/**
 * Consultas de pedidos que usa solo Mercado Pago (ADR-021). Aparte de {@code PedidoRepository}
 * para no mezclar el cobro con el resto del flujo de pedidos.
 */
public interface PagoPedidoRepository extends Repository<Pedido, Long> {

    /** El pedido de ESE local con esa referencia (la referencia sola no alcanza: multi-tenant). */
    @Query("SELECT p FROM Pedido p WHERE p.mpReferencia = :referencia AND p.local.id = :localId")
    Optional<Pedido> buscarPorReferencia(@Param("referencia") String referencia, @Param("localId") Long localId);

    /**
     * Marca el pedido como pagado solo si todavía no lo estaba. Devuelve 1 si lo marcó y 0 si ya
     * estaba pagado: dos notificaciones simultáneas del mismo pago no avisan dos veces.
     */
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("UPDATE Pedido p SET p.estadoPago = :pagado, p.mpPaymentId = :paymentId, p.pagadoEn = :pagadoEn "
            + "WHERE p.id = :id AND p.estadoPago <> :pagado")
    int marcarPagado(@Param("id") Long id, @Param("paymentId") String paymentId,
                     @Param("pagadoEn") LocalDateTime pagadoEn, @Param("pagado") EstadoPago pagado);
}
