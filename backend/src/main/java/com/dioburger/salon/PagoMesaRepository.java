package com.dioburger.salon;

import com.dioburger.model.entity.Local;
import org.springframework.data.jpa.repository.JpaRepository;

import java.time.LocalDateTime;
import java.util.List;

public interface PagoMesaRepository extends JpaRepository<PagoMesa, Long> {

    /** Pagos de las cuentas cerradas en {@code [desde, hasta)}, de la más vieja a la más nueva. */
    List<PagoMesa> findByLocalAndCerradaEnGreaterThanEqualAndCerradaEnLessThanOrderByCerradaEnAscIdAsc(
            Local local, LocalDateTime desde, LocalDateTime hasta);

    /** Pagos de una cuenta (un cobro). */
    List<PagoMesa> findByCuentaOrderByIdAsc(String cuenta);
}
