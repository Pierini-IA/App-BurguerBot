package com.dioburger.pagos;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.Optional;

/** Cuentas de Mercado Pago de los locales (ADR-021). Una por local. */
@Repository
public interface MercadoPagoCuentaRepository extends JpaRepository<MercadoPagoCuenta, Long> {

    Optional<MercadoPagoCuenta> findByLocal_Id(Long localId);
}
