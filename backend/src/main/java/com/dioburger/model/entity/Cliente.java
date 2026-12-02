package com.dioburger.model.entity;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.persistence.*;
import lombok.*;

/**
 * Entidad que representa un cliente de un local.
 *
 * <p>El cliente es único por <b>(local, teléfono)</b>, no global (ADR-015, migración V17): el
 * mismo teléfono que le compra a dos locales son dos clientes, cada uno con el nombre que cargó
 * ese local. Así un local nunca ve ni modifica datos que cargó otro.</p>
 *
 * @author Dio Burger Team
 * @version 2.0.0
 */
@Entity
@Table(name = "clientes",
        uniqueConstraints = @UniqueConstraint(name = "uk_clientes_local_telefono", columnNames = {"local_id", "telefono"}))
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class Cliente {

    /**
     * Identificador único del cliente.
     */
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    /**
     * Local al que pertenece el cliente. No se serializa: el cliente viaja dentro de pedidos y
     * reservas que ya son del local (y el proxy lazy rompería el JSON).
     */
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "local_id", nullable = false)
    @JsonIgnore
    private Local local;

    /**
     * Nombre del cliente.
     */
    @Column(nullable = false)
    private String nombre;

    /**
     * Teléfono del cliente (único dentro del local).
     * Se usa para identificar al cliente en pedidos y reservas.
     */
    @Column(nullable = false)
    private String telefono;
}
