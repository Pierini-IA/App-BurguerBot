package com.dioburger.model.entity;

import com.dioburger.model.enums.FormaMesa;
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

    // ===== Mapa del salón (ADR-024). Solo los escribe PUT /api/admin/mesas/mapa: en el resto del
    // JSON de /api/admin/mesas son de solo lectura. pos_x y pos_y en null = "sin ubicar". =====

    /** Columnas de la grilla lógica del mapa (pos_x va de 0 a COLUMNAS - 1). */
    public static final int MAPA_COLUMNAS = 24;
    /** Filas de la grilla lógica del mapa (pos_y va de 0 a FILAS - 1). */
    public static final int MAPA_FILAS = 16;

    /** Columna en el mapa. */
    @Column(name = "pos_x")
    @JsonProperty(access = JsonProperty.Access.READ_ONLY)
    private Integer posX;

    /** Fila en el mapa. */
    @Column(name = "pos_y")
    @JsonProperty(access = JsonProperty.Access.READ_ONLY)
    private Integer posY;

    /** Forma con la que se dibuja. */
    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    @Builder.Default
    @JsonProperty(access = JsonProperty.Access.READ_ONLY)
    private FormaMesa forma = FormaMesa.CUADRADA;

    /** Sector del salón ("Salón", "Vereda", "Patio"...). Null = sin sector. */
    @Column(length = 40)
    @JsonProperty(access = JsonProperty.Access.READ_ONLY)
    private String sector;

    /** Una mesa sin forma (alta por JSON, builder viejo) se guarda CUADRADA. */
    @PrePersist
    @PreUpdate
    void formaPorDefecto() {
        if (forma == null) {
            forma = FormaMesa.CUADRADA;
        }
    }

    /** ¿Está ubicada en el mapa? */
    @JsonIgnore
    public boolean estaUbicada() {
        return posX != null && posY != null;
    }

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
