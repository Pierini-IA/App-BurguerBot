package com.dioburger.model.entity;

import com.fasterxml.jackson.annotation.JsonIgnore;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import jakarta.persistence.*;
import lombok.*;

import java.time.LocalDateTime;

/**
 * Entidad que representa una mesa en un local.
 * Las mesas pueden unirse para grupos grandes mediante reservas.
 * 
 * @author Dio Burger Team
 * @version 1.0.0
 */
@Entity
@Table(
    name = "mesas",
    uniqueConstraints = @UniqueConstraint(columnNames = {"local_id", "numero"})
)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class Mesa {

    /**
     * Identificador único de la mesa.
     */
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    /**
     * Local al que pertenece esta mesa.
     */
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "local_id", nullable = false)
    @JsonIgnoreProperties({"configuracion", "productos", "ingredientes", "mesas", "hibernateLazyInitializer", "handler"})
    private Local local;

    /**
     * Número de la mesa (único por local).
     */
    @Column(nullable = false)
    private Integer numero;

    /**
     * Capacidad máxima de personas de la mesa.
     */
    @Column(nullable = false)
    private Integer capacidad;

    /**
     * Indica si la mesa está disponible para nuevas reservas.
     */
    @Column(nullable = false)
    @Builder.Default
    private Boolean disponible = true;

    // ===== Sesión del salón (ADR-019). Los cuatro en null = mesa LIBRE. Solo los escribe
    // SalonService: en el JSON de /api/admin/mesas son de solo lectura. =====

    /** Cuándo se abrió la mesa (primera comanda). Null = LIBRE. */
    @Column(name = "abierta_en")
    @JsonProperty(access = JsonProperty.Access.READ_ONLY)
    private LocalDateTime abiertaEn;

    /** Cantidad de comensales sentados. */
    @JsonProperty(access = JsonProperty.Access.READ_ONLY)
    private Integer comensales;

    /** Cuándo pidieron la cuenta. Con valor = CUENTA_PEDIDA; se limpia si se mandan más ítems. */
    @Column(name = "cuenta_pedida_en")
    @JsonProperty(access = JsonProperty.Access.READ_ONLY)
    private LocalDateTime cuentaPedidaEn;

    /** Username del mozo que abrió la mesa. */
    @Column(length = 100)
    @JsonProperty(access = JsonProperty.Access.READ_ONLY)
    private String mozo;

    /** ¿Tiene una sesión de salón abierta (OCUPADA o CUENTA_PEDIDA)? */
    @JsonIgnore
    public boolean estaAbierta() {
        return abiertaEn != null;
    }

    /** Deja la mesa LIBRE (se cobró la cuenta o la sesión se movió a otra mesa). */
    public void liberar() {
        this.abiertaEn = null;
        this.comensales = null;
        this.cuentaPedidaEn = null;
        this.mozo = null;
    }
}
