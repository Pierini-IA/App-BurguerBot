package com.dioburger.estados;

import com.dioburger.model.entity.Local;
import com.dioburger.model.enums.EstadoPedido;
import jakarta.persistence.*;
import lombok.*;

import java.time.LocalDateTime;

/**
 * Configuración de una fase del pedido para un local (tabla {@code estados_local}, V21,
 * ADR-017): nombre visible, color, aviso al cliente y si el paso se saltea. La fase es el valor
 * de {@code pedidos.estado}, que no cambia.
 */
@Entity
@Table(name = "estados_local",
        uniqueConstraints = @UniqueConstraint(name = "uq_estados_local_fase", columnNames = {"local_id", "fase"}))
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class EstadoLocal {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "local_id", nullable = false)
    private Local local;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private EstadoPedido fase;

    @Column(nullable = false, length = 30)
    private String nombre;

    @Column(nullable = false, length = 20)
    private String color;

    @Column(name = "aviso_activo", nullable = false)
    private boolean avisoActivo;

    @Column(name = "aviso_texto", length = 300)
    private String avisoTexto;

    @Column(nullable = false)
    private boolean salteado;

    @Column(name = "actualizado_en", nullable = false)
    private LocalDateTime actualizadoEn;

    public ConfigFase aConfig() {
        return new ConfigFase(fase, nombre, color, avisoActivo, avisoTexto, salteado);
    }
}
