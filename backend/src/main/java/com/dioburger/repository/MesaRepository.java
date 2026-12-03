package com.dioburger.repository;

import com.dioburger.model.entity.Local;
import com.dioburger.model.entity.Mesa;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

/**
 * Repositorio para la entidad Mesa.
 * Proporciona operaciones CRUD y consultas personalizadas para mesas.
 * 
 * @author Dio Burger Team
 * @version 1.0.0
 */
@Repository
public interface MesaRepository extends JpaRepository<Mesa, Long> {
    
    /**
     * Busca todas las mesas de un local.
     * 
     * @param local local del que se buscan las mesas
     * @return lista de mesas del local
     */
    List<Mesa> findByLocal(Local local);
    
    /**
     * Busca todas las mesas disponibles de un local.
     * 
     * @param local local del que se buscan las mesas
     * @param disponible estado de disponibilidad
     * @return lista de mesas disponibles
     */
    List<Mesa> findByLocalAndDisponible(Local local, Boolean disponible);
    
    /**
     * Busca todas las mesas disponibles (true) de un local.
     * 
     * @param local local del que se buscan las mesas
     * @return lista de mesas disponibles
     */
    List<Mesa> findByLocalAndDisponibleTrue(Local local);
    
    /**
     * Busca una mesa por número en un local específico.
     * 
     * @param numero número de la mesa
     * @param local local de la mesa
     * @return Optional con la mesa si existe
     */
    Optional<Mesa> findByNumeroAndLocal(Integer numero, Local local);

    /** Mesas habilitadas del local ordenadas por número (pantalla del salón, ADR-019). */
    List<Mesa> findByLocalAndDisponibleTrueOrderByNumeroAsc(Local local);

    /**
     * Mesa con lock de escritura ({@code SELECT ... FOR UPDATE}). Serializa las operaciones del
     * salón sobre una misma mesa: dos mozos no pueden abrirla, cobrarla o moverla a la vez.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT m FROM Mesa m WHERE m.id = :id")
    Optional<Mesa> findByIdForUpdate(@Param("id") Long id);
    
    /**
     * Mesas habilitadas ({@code disponible = true}) del local, tomando un lock de escritura
     * ({@code SELECT ... FOR UPDATE}) en orden de id. Serializa la creación de reservas de un
     * mismo local: dos reservas simultáneas no pueden asignar la misma mesa en la misma franja.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT m FROM Mesa m WHERE m.local = :local AND m.disponible = true ORDER BY m.id")
    List<Mesa> findHabilitadasForUpdate(@Param("local") Local local);
}
