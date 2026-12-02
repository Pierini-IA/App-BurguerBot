package com.dioburger.inbox;

import com.dioburger.channels.ChannelName;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

/**
 * Conversaciones del inbox (ADR-013). Toda búsqueda va acotada por local.
 */
@Repository
public interface InboxConversacionRepository
        extends JpaRepository<InboxConversacion, Long>, JpaSpecificationExecutor<InboxConversacion> {

    /**
     * Crea la conversación si todavía no existe. Con {@code ON CONFLICT DO NOTHING} dos
     * webhooks simultáneos del mismo cliente no chocan contra el índice único.
     *
     * @return 1 si la creó, 0 si ya existía
     */
    @Modifying
    @Query(value = """
            INSERT INTO inbox_conversaciones
                (local_id, canal, cliente_externo_id, cliente_nombre, estado, no_leidos, ultimo_mensaje_en, creada_en)
            VALUES (:localId, :canal, :clienteId, :nombre, 'BOT', 0, :ahora, :ahora)
            ON CONFLICT (local_id, canal, cliente_externo_id) DO NOTHING
            """, nativeQuery = true)
    int crearSiNoExiste(@Param("localId") Long localId,
                        @Param("canal") String canal,
                        @Param("clienteId") String clienteId,
                        @Param("nombre") String nombre,
                        @Param("ahora") LocalDateTime ahora);

    /** Bloquea la fila: serializa los cambios de estado y de contadores de una conversación. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("""
            SELECT c FROM InboxConversacion c
            WHERE c.local.id = :localId AND c.canal = :canal AND c.clienteExternoId = :clienteId
            """)
    Optional<InboxConversacion> buscarParaActualizar(@Param("localId") Long localId,
                                                     @Param("canal") ChannelName canal,
                                                     @Param("clienteId") String clienteId);

    @Query("""
            SELECT c FROM InboxConversacion c
            WHERE c.local.id = :localId AND c.canal = :canal AND c.clienteExternoId = :clienteId
            """)
    Optional<InboxConversacion> buscar(@Param("localId") Long localId,
                                       @Param("canal") ChannelName canal,
                                       @Param("clienteId") String clienteId);

    @Query("SELECT c FROM InboxConversacion c WHERE c.id = :id AND c.local.id = :localId")
    Optional<InboxConversacion> buscarDelLocal(@Param("id") Long id, @Param("localId") Long localId);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT c FROM InboxConversacion c WHERE c.id = :id AND c.local.id = :localId")
    Optional<InboxConversacion> buscarDelLocalParaActualizar(@Param("id") Long id, @Param("localId") Long localId);

    /** Solo para tareas del sistema (devolución automática), que recorren todos los locales. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT c FROM InboxConversacion c WHERE c.id = :id")
    Optional<InboxConversacion> buscarParaActualizarPorId(@Param("id") Long id);

    /**
     * Conversaciones en HUMANO sin actividad del local desde antes de {@code limite} (ADR-015).
     * Actividad = la toma ({@code tomada_en}) o la última respuesta a mano; {@code GREATEST}
     * de Postgres ignora los NULL. Si no hay ninguna de las dos, cuenta la creación.
     */
    @Query(value = """
            SELECT c.id FROM inbox_conversaciones c
            WHERE c.estado = 'HUMANO'
              AND COALESCE(GREATEST(c.tomada_en,
                      (SELECT MAX(m.creado_en) FROM inbox_mensajes m
                       WHERE m.conversacion_id = c.id AND m.autor = 'HUMANO')),
                  c.creada_en) < :limite
            ORDER BY c.id
            """, nativeQuery = true)
    List<Long> idsEnHumanoInactivas(@Param("limite") LocalDateTime limite);
}
