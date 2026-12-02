package com.dioburger.inbox;

import com.dioburger.channels.ChannelName;
import com.dioburger.model.entity.Local;
import com.dioburger.model.entity.Usuario;
import jakarta.persistence.*;
import lombok.*;

import java.time.LocalDateTime;

/**
 * Conversación del inbox: un cliente en un canal de Meta, dentro de un local (ADR-013).
 *
 * <p>Única por (local, canal, cliente). El {@link #estado} decide si responde el bot
 * ({@link EstadoConversacion#BOT}) o una persona desde el panel ({@link EstadoConversacion#HUMANO}).</p>
 */
@Entity
@Table(name = "inbox_conversaciones")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class InboxConversacion {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "local_id", nullable = false)
    private Local local;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 32)
    private ChannelName canal;

    /** WhatsApp: teléfono del cliente. Instagram/Messenger: IGSID/PSID. Comentarios: id del autor en Meta. */
    @Column(name = "cliente_externo_id", nullable = false, length = 128)
    private String clienteExternoId;

    @Column(name = "cliente_nombre", length = 128)
    private String clienteNombre;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 16)
    @Builder.Default
    private EstadoConversacion estado = EstadoConversacion.BOT;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "tomada_por_id")
    private Usuario tomadaPor;

    @Column(name = "tomada_en")
    private LocalDateTime tomadaEn;

    @Column(name = "ultimo_mensaje_texto", length = 500)
    private String ultimoMensajeTexto;

    @Enumerated(EnumType.STRING)
    @Column(name = "ultimo_mensaje_autor", length = 16)
    private AutorMensaje ultimoMensajeAutor;

    @Column(name = "ultimo_mensaje_en", nullable = false)
    private LocalDateTime ultimoMensajeEn;

    /** Último mensaje del cliente: abre la ventana de 24 h de Meta en los chats privados (ADR-015/016). */
    @Column(name = "ultimo_mensaje_cliente_en")
    private LocalDateTime ultimoMensajeClienteEn;

    /** Comentarios: comment_id al que se responde a mano. */
    @Column(name = "ultimo_id_externo_entrante", length = 255)
    private String ultimoIdExternoEntrante;

    @Column(name = "no_leidos", nullable = false)
    @Builder.Default
    private Integer noLeidos = 0;

    @Column(name = "creada_en", nullable = false)
    private LocalDateTime creadaEn;

    @PrePersist
    void alGuardar() {
        LocalDateTime ahora = LocalDateTime.now();
        if (creadaEn == null) {
            creadaEn = ahora;
        }
        if (ultimoMensajeEn == null) {
            ultimoMensajeEn = ahora;
        }
    }
}
