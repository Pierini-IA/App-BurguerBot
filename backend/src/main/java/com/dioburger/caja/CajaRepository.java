package com.dioburger.caja;

import com.dioburger.model.entity.Local;
import com.dioburger.model.enums.EstadoPago;
import com.dioburger.model.enums.EstadoPedido;
import com.dioburger.model.enums.Modalidad;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

/** Cajas del local y la consulta de ventas del turno (ADR-022). */
@Repository
public interface CajaRepository extends JpaRepository<Caja, Long> {

    /** La caja abierta del local, si hay. */
    @Query("SELECT c FROM Caja c WHERE c.local = :local AND c.cerradaEn IS NULL")
    Optional<Caja> findAbierta(@Param("local") Local local);

    /** La caja abierta del local con lock de escritura (movimientos y cierre). */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT c FROM Caja c WHERE c.local = :local AND c.cerradaEn IS NULL")
    Optional<Caja> findAbiertaForUpdate(@Param("local") Local local);

    /** Cajas cerradas del local abiertas en el rango, la más nueva primero. */
    @Query("SELECT c FROM Caja c WHERE c.local = :local AND c.cerradaEn IS NOT NULL " +
           "AND c.abiertaEn >= :desde AND c.abiertaEn < :hasta ORDER BY c.abiertaEn DESC, c.id DESC")
    List<Caja> findCerradas(@Param("local") Local local,
                            @Param("desde") LocalDateTime desde,
                            @Param("hasta") LocalDateTime hasta);

    /**
     * Ventas del turno agrupadas por medio de pago: {@code [medioPago, cantidad, sum(total), sum(propina)]}.
     *
     * <p>Cuentan los pedidos del local no cancelados y sin pago rechazado cuyo momento de pago cae
     * en {@code [desde, hasta]}:
     * <ul>
     *   <li>SALON: cuando se cobró la cuenta ({@code cuentaCerradaEn}); una comanda abierta no cuenta.</li>
     *   <li>DELIVERY y RETIRAR: cuando se registró el pedido ({@code horaPedido}); no hay otra
     *       marca de cuándo se pagó o entregó.</li>
     * </ul>
     */
    @Query("SELECT p.medioPago, COUNT(p), SUM(p.total), SUM(p.propina) FROM Pedido p " +
           "WHERE p.local = :local AND p.estado <> :cancelado AND p.estadoPago <> :rechazado " +
           "AND ((p.modalidad = :salon AND p.cuentaCerradaEn >= :desde AND p.cuentaCerradaEn <= :hasta) " +
           "  OR (p.modalidad <> :salon AND p.horaPedido >= :desde AND p.horaPedido <= :hasta)) " +
           "GROUP BY p.medioPago")
    List<Object[]> ventasPorMedio(@Param("local") Local local,
                                  @Param("desde") LocalDateTime desde,
                                  @Param("hasta") LocalDateTime hasta,
                                  @Param("cancelado") EstadoPedido cancelado,
                                  @Param("rechazado") EstadoPago rechazado,
                                  @Param("salon") Modalidad salon);
}
