package com.dioburger.caja;

import com.dioburger.model.entity.Local;
import jakarta.persistence.*;
import lombok.*;

import java.math.BigDecimal;
import java.time.LocalDateTime;

/**
 * Un turno de caja del local (ADR-022): se abre con un monto inicial y se cierra contando el
 * efectivo. Como mucho hay una abierta por local (índice único parcial en la base).
 *
 * <p>Las ventas no se guardan acá mientras está abierta: se calculan con los pedidos del local
 * en la ventana del turno. Al cerrar, el resumen se congela en las columnas de resumen.
 */
@Entity
@Table(name = "cajas")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class Caja {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "local_id", nullable = false)
    private Local local;

    @Column(name = "abierta_en", nullable = false)
    private LocalDateTime abiertaEn;

    /** Username de quien la abrió. */
    @Column(name = "abierta_por", nullable = false, length = 100)
    private String abiertaPor;

    @Column(name = "monto_inicial", nullable = false, precision = 12, scale = 2)
    private BigDecimal montoInicial;

    // ===== Cierre: todo null mientras está abierta =====

    @Column(name = "cerrada_en")
    private LocalDateTime cerradaEn;

    @Column(name = "cerrada_por", length = 100)
    private String cerradaPor;

    @Column(name = "efectivo_contado", precision = 12, scale = 2)
    private BigDecimal efectivoContado;

    /** efectivo contado − efectivo esperado: negativo = faltante, positivo = sobrante. */
    @Column(precision = 12, scale = 2)
    private BigDecimal diferencia;

    @Column(length = 500)
    private String observaciones;

    // ===== Resumen congelado al cerrar =====

    @Column(name = "total_ventas", precision = 12, scale = 2)
    private BigDecimal totalVentas;

    @Column(precision = 12, scale = 2)
    private BigDecimal propinas;

    @Column(precision = 12, scale = 2)
    private BigDecimal ingresos;

    @Column(precision = 12, scale = 2)
    private BigDecimal egresos;

    @Column(name = "efectivo_esperado", precision = 12, scale = 2)
    private BigDecimal efectivoEsperado;

    /** Cantidad de pedidos que contaron en el turno. */
    private Integer pedidos;

    /** JSON con las ventas por medio de pago ({@link CajaDTO.VentaPorMedio}). */
    @Column(name = "ventas_por_medio", columnDefinition = "TEXT")
    private String ventasPorMedio;

    public boolean estaAbierta() {
        return cerradaEn == null;
    }
}
