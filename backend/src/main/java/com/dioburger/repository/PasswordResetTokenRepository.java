package com.dioburger.repository;

import com.dioburger.model.entity.PasswordResetToken;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.LocalDateTime;
import java.util.Optional;

public interface PasswordResetTokenRepository extends JpaRepository<PasswordResetToken, Long> {

    Optional<PasswordResetToken> findByTokenHash(String tokenHash);

    /**
     * Consume el token de forma atómica: solo una llamada concurrente puede pasar de
     * "sin usar y vigente" a "usado". Devuelve 1 si lo consumió, 0 si ya estaba usado o vencido.
     */
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("""
            UPDATE PasswordResetToken t SET t.usadoEn = :ahora
            WHERE t.id = :id AND t.usadoEn IS NULL AND t.expiraEn > :ahora
            """)
    int consumir(@Param("id") Long id, @Param("ahora") LocalDateTime ahora);

    /** Invalida los tokens anteriores sin usar de un usuario (al pedir uno nuevo). */
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("""
            UPDATE PasswordResetToken t SET t.usadoEn = :ahora
            WHERE t.usuario.id = :usuarioId AND t.usadoEn IS NULL
            """)
    int invalidarVigentes(@Param("usuarioId") Long usuarioId, @Param("ahora") LocalDateTime ahora);
}
