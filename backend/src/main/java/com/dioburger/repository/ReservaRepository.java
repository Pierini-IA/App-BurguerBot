package com.dioburger.repository;

import com.dioburger.model.entity.Cliente;
import com.dioburger.model.entity.Local;
import com.dioburger.model.entity.Reserva;
import com.dioburger.model.enums.EstadoReserva;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.LocalDateTime;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.Set;

/**
 * Repositorio de reservas. Desde V15 la reserva guarda su {@code local}: todas las consultas
 * por local filtran por esa columna (antes se hacía JOIN con las mesas y se repetían filas).
 *
 * @author Dio Burger Team
 * @version 2.0.0
 */
@Repository
public interface ReservaRepository extends JpaRepository<Reserva, Long> {

    /** Estados que ocupan mesa: cuentan para solapamiento y cupo por intervalo. */
    Set<EstadoReserva> ESTADOS_ACTIVOS = Set.of(EstadoReserva.CONFIRMADA, EstadoReserva.OCUPADA);

    /**
     * Busca una reserva por su request ID (idempotencia).
     */
    Optional<Reserva> findByRequestId(String requestId);

    /**
     * Busca todas las reservas de un cliente.
     */
    List<Reserva> findByCliente(Cliente cliente);

    /**
     * Busca todas las reservas en un estado específico.
     */
    List<Reserva> findByEstado(EstadoReserva estado);

    /**
     * Reserva por id dentro de un local (vacío si no existe o es de otro local).
     */
    Optional<Reserva> findByIdAndLocal(Long id, Local local);

    /**
     * Reservas de un local con hora en {@code [desde, hasta)}, ordenadas por hora.
     */
    @Query("SELECT r FROM Reserva r " +
           "WHERE r.local = :local AND r.horaReserva >= :desde AND r.horaReserva < :hasta " +
           "ORDER BY r.horaReserva ASC, r.id ASC")
    List<Reserva> findDelLocalEntre(
        @Param("local") Local local,
        @Param("desde") LocalDateTime desde,
        @Param("hasta") LocalDateTime hasta
    );

    /**
     * Ids de las mesas del local ocupadas por alguna reserva activa cuya hora de inicio cae en
     * el intervalo abierto {@code (desde, hasta)}. Con duración fija {@code d}, dos reservas que
     * empiezan en {@code h1} y {@code h2} se solapan si y solo si {@code |h1 - h2| < d}; el
     * llamador pasa {@code desde = h - d} y {@code hasta = h + d}.
     */
    @Query("SELECT DISTINCT m.id FROM Reserva r JOIN r.mesas m " +
           "WHERE r.local = :local AND r.estado IN :estados " +
           "AND r.horaReserva > :desde AND r.horaReserva < :hasta")
    Set<Long> findMesasOcupadasEntre(
        @Param("local") Local local,
        @Param("estados") Collection<EstadoReserva> estados,
        @Param("desde") LocalDateTime desde,
        @Param("hasta") LocalDateTime hasta
    );

    /**
     * Cantidad de reservas activas del local que empiezan en {@code [desde, hasta)}
     * (cupo {@code maxReservasPorIntervalo} de un turno).
     */
    @Query("SELECT COUNT(r) FROM Reserva r " +
           "WHERE r.local = :local AND r.estado IN :estados " +
           "AND r.horaReserva >= :desde AND r.horaReserva < :hasta")
    long countActivasEnTurno(
        @Param("local") Local local,
        @Param("estados") Collection<EstadoReserva> estados,
        @Param("desde") LocalDateTime desde,
        @Param("hasta") LocalDateTime hasta
    );

    /**
     * Verifica si existe una reserva con el requestId dado.
     */
    boolean existsByRequestId(String requestId);
}
