package com.dioburger.caja;

import jakarta.persistence.*;
import lombok.*;

import java.math.BigDecimal;
import java.time.LocalDateTime;

/**
 * Movimiento manual de efectivo de una caja (ADR-022): un INGRESO (cambio, aporte) o un EGRESO
 * (pago a un proveedor, retiro). Las ventas no son movimientos: salen de los pedidos.
 */
@Entity
@Table(name = "caja_movimientos")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class CajaMovimiento {

    public enum Tipo {
        INGRESO, EGRESO
    }

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "caja_id", nullable = false)
    private Caja caja;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 10)
    private Tipo tipo;

    /** Siempre positivo; el tipo dice si suma o resta. */
    @Column(nullable = false, precision = 12, scale = 2)
    private BigDecimal monto;

    @Column(nullable = false, length = 200)
    private String concepto;

    @Column(name = "creado_en", nullable = false)
    private LocalDateTime creadoEn;

    @Column(name = "creado_por", nullable = false, length = 100)
    private String creadoPor;
}
