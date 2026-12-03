package com.dioburger.pagos;

import com.dioburger.model.entity.Local;
import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.persistence.*;
import lombok.*;

import java.time.LocalDateTime;

/**
 * Cuenta de Mercado Pago de un local (ADR-021). Se guarda como las credenciales de Meta: en la
 * base y nunca hacia afuera. La entidad no se serializa nunca (los endpoints devuelven
 * {@link MercadoPagoDTO.Conexion}); los secretos además llevan {@link JsonIgnore} por las dudas.
 */
@Entity
@Table(name = "mercado_pago_cuentas")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class MercadoPagoCuenta {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @OneToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "local_id", unique = true, nullable = false)
    @JsonIgnore
    private Local local;

    /** Access token de producción del local (Tus integraciones › Credenciales de producción). */
    @Column(name = "access_token", nullable = false, length = 500)
    @JsonIgnore
    private String accessToken;

    /** Clave secreta de los webhooks; null = no se valida la firma x-signature. */
    @Column(name = "webhook_secret", length = 500)
    @JsonIgnore
    private String webhookSecret;

    /** Si el bot ofrece Mercado Pago. Apagado = la cuenta queda guardada pero no se usa. */
    @Column(nullable = false)
    @Builder.Default
    private Boolean activo = true;

    @Column(name = "actualizado_en", nullable = false)
    private LocalDateTime actualizadoEn;

    /** Conectada y prendida. */
    public boolean estaActiva() {
        return Boolean.TRUE.equals(activo) && accessToken != null && !accessToken.isBlank();
    }
}
