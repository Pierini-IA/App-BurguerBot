package com.dioburger.caja;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface CajaMovimientoRepository extends JpaRepository<CajaMovimiento, Long> {

    /** Movimientos de la caja en el orden en que se cargaron. */
    List<CajaMovimiento> findByCajaOrderByCreadoEnAscIdAsc(Caja caja);
}
