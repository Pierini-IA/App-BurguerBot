package com.dioburger.repository;

import com.dioburger.model.entity.Ingrediente;
import com.dioburger.model.entity.Local;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

/**
 * Repositorio para la entidad Ingrediente.
 * Proporciona operaciones CRUD y consultas personalizadas para ingredientes.
 * 
 * @author Dio Burger Team
 * @version 1.0.0
 */
@Repository
public interface IngredienteRepository extends JpaRepository<Ingrediente, Long> {
    
    /**
     * Busca todos los ingredientes de un local.
     * 
     * @param local local del que se buscan los ingredientes
     * @return lista de ingredientes del local
     */
    List<Ingrediente> findByLocal(Local local);
    
    /**
     * Busca un ingrediente por nombre en un local específico.
     * 
     * @param nombre nombre del ingrediente
     * @param local local del ingrediente
     * @return Optional con el ingrediente si existe
     */
    Optional<Ingrediente> findByNombreAndLocal(String nombre, Local local);

    /**
     * Lee y bloquea ({@code SELECT ... FOR UPDATE}) los ingredientes indicados hasta el fin de la
     * transacción. Lo usa {@code StockService} antes de validar y descontar/restaurar stock, para
     * que dos pedidos simultáneos no lean el mismo stock y lo dejen negativo (ADR-008).
     *
     * <p>Ordena por id: todas las transacciones toman los locks en el mismo orden y así no se
     * produce deadlock entre dos pedidos que comparten varios ingredientes.
     *
     * @param ids ids de los ingredientes a bloquear
     * @return ingredientes bloqueados, ordenados por id
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select i from Ingrediente i where i.id in :ids order by i.id")
    List<Ingrediente> findAllByIdForUpdate(@Param("ids") Collection<Long> ids);
}
