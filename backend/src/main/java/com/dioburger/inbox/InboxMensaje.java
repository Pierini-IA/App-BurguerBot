package com.dioburger.inbox;

import com.dioburger.model.entity.Local;
import com.dioburger.model.entity.Usuario;
import jakarta.persistence.*;
import lombok.*;

import java.time.LocalDateTime;

/**
 * Un mensaje del inbox: lo que escribió el cliente, lo que contestó el bot o lo que
 * respondió una persona desde el panel (ADR-013).
 */
@Entity
@Table(name = "inbox_mensajes")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class InboxMensaje {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "conversacion_id", nullable = false)
    private InboxConversacion conversacion;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "local_id", nullable = false)
    private Local local;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 16)
    private DireccionMensaje direccion;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 16)
    private AutorMensaje autor;

    @Column(nullable = false, columnDefinition = "TEXT")
    private String texto;

    @Column(name = "id_externo", length = 255)
    private String idExterno;

    /** Quién respondió a mano (solo autor HUMANO). */
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "usuario_id")
    private Usuario usuario;

    /** Solo salientes: si Meta aceptó el envío (ADR-015). Entrantes y de sistema: null. */
    @Enumerated(EnumType.STRING)
    @Column(name = "estado_envio", length = 16)
    private EstadoEnvio estadoEnvio;

    @Column(name = "creado_en", nullable = false)
    private LocalDateTime creadoEn;

    @PrePersist
    void alGuardar() {
        if (creadoEn == null) {
            creadoEn = LocalDateTime.now();
        }
    }
}
