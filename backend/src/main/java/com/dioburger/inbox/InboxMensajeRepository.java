package com.dioburger.inbox;

import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.LocalDateTime;
import java.util.List;

/**
 * Mensajes del inbox (ADR-013).
 */
@Repository
public interface InboxMensajeRepository extends JpaRepository<InboxMensaje, Long> {

    /**
     * Últimos mensajes de una conversación, del más nuevo al más viejo (el límite recorta
     * los viejos). Con {@code antesDe} se pagina hacia atrás por id.
     */
    @Query("""
            SELECT m FROM InboxMensaje m
            WHERE m.conversacion.id = :conversacionId
              AND m.local.id = :localId
              AND m.id < :antesDe
            ORDER BY m.id DESC
            """)
    List<InboxMensaje> buscarAnteriores(@Param("conversacionId") Long conversacionId,
                                        @Param("localId") Long localId,
                                        @Param("antesDe") Long antesDe,
                                        Pageable limite);

    long countByConversacionId(Long conversacionId);

    /** Fecha del último mensaje de un autor en la conversación (null si no hay). */
    @Query("SELECT MAX(m.creadoEn) FROM InboxMensaje m WHERE m.conversacion.id = :conversacionId AND m.autor = :autor")
    LocalDateTime ultimoDeAutor(@Param("conversacionId") Long conversacionId, @Param("autor") AutorMensaje autor);
}
