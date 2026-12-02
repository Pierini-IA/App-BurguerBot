package com.dioburger.mail;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

public interface EmailEnvioRepository extends JpaRepository<EmailEnvio, Long> {

    Optional<EmailEnvio> findByDedupeKey(String dedupeKey);

    List<EmailEnvio> findByDestinatarioOrderByIdAsc(String destinatario);

    /**
     * Candidatos a reintento: FALLIDO bajo el tope, o PENDIENTE "colgado" (la app se cayó entre
     * el registro y el envío). Solo los que guardan cuerpo: los sensibles no se reintentan.
     */
    @Query("""
            SELECT e FROM EmailEnvio e
            WHERE e.cuerpoHtml IS NOT NULL
              AND e.intentos < :maxIntentos
              AND (e.estado = com.dioburger.mail.EstadoEmail.FALLIDO
                   OR (e.estado = com.dioburger.mail.EstadoEmail.PENDIENTE AND e.creadoEn < :pendienteAntesDe))
            ORDER BY e.id
            """)
    List<EmailEnvio> findParaReintentar(@Param("maxIntentos") int maxIntentos,
                                        @Param("pendienteAntesDe") LocalDateTime pendienteAntesDe);
}
