package com.dioburger.repository;

import com.dioburger.model.entity.Cliente;
import com.dioburger.model.entity.Local;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

/**
 * Repositorio para la entidad Cliente.
 *
 * <p>El cliente es único por (local, teléfono) (ADR-015): toda búsqueda por teléfono va
 * acompañada del local. No hay búsqueda global por teléfono a propósito: un mismo teléfono puede
 * ser cliente de varios locales y cada local tiene su propia fila.</p>
 *
 * @author Dio Burger Team
 * @version 2.0.0
 */
@Repository
public interface ClienteRepository extends JpaRepository<Cliente, Long> {

    /**
     * Busca el cliente de un local por su teléfono.
     *
     * @param local    local dueño del cliente
     * @param telefono teléfono del cliente
     * @return Optional con el cliente si existe en ese local
     */
    Optional<Cliente> findByLocalAndTelefono(Local local, String telefono);

    /**
     * Verifica si el local ya tiene un cliente con el teléfono dado.
     *
     * @param local    local dueño del cliente
     * @param telefono teléfono del cliente
     * @return true si existe en ese local
     */
    boolean existsByLocalAndTelefono(Local local, String telefono);

    /** Todos los clientes de un local (en cualquier local, el teléfono aparece a lo sumo una vez). */
    List<Cliente> findByLocal(Local local);

    /** Filas con ese teléfono en todos los locales (uso interno y tests de aislamiento). */
    List<Cliente> findAllByTelefono(String telefono);
}
