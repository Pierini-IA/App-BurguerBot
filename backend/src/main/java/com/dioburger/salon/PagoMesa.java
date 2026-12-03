package com.dioburger.salon;

import com.dioburger.model.entity.Local;
import com.dioburger.model.enums.MedioPago;
import jakarta.persistence.*;
import lombok.*;

import java.math.BigDecimal;
import java.time.LocalDateTime;

/**
 * Un pago de una cuenta del salón (tabla {@code pagos_mesa}, V27, ADR-023). Cobrar la mesa de
 * una vez deja una fila; dividir la cuenta deja una por parte, todas con el mismo
 * {@link #cuenta}. La propina de la mesa va entera en la fila del pago más grande.
 *
 * <p>Lo escribe solo {@link SalonService#cobrar}; lo leen los reportes (propinas por mozo) y,
 * más adelante, la caja.
 */
@Entity
@Table(name = "pagos_mesa")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class PagoMesa {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "local_id", nullable = false)
    private Local local;

    /** Identifica la cuenta: lo comparten todos los pagos de un mismo cobro. */
    @Column(nullable = false, length = 36)
    private String cuenta;

    @Column(name = "mesa_numero", nullable = false)
    private Integer mesaNumero;

    @Column(name = "cerrada_en", nullable = false)
    private LocalDateTime cerradaEn;

    @Enumerated(EnumType.STRING)
    @Column(name = "medio_pago", nullable = false, length = 20)
    private MedioPago medioPago;

    @Column(nullable = false, precision = 10, scale = 2)
    private BigDecimal monto;

    /** Propina de la mesa entera; solo en la fila del pago más grande, null en el resto. */
    @Column(precision = 10, scale = 2)
    private BigDecimal propina;

    /** Total de la cuenta (suma de las comandas), repetido en cada fila de la cuenta. */
    @Column(name = "total_cuenta", nullable = false, precision = 10, scale = 2)
    private BigDecimal totalCuenta;

    /** Mozo que abrió la mesa ({@code mesas.mozo} al cobrar). */
    @Column(length = 100)
    private String mozo;

    /** Usuario que cobró. */
    @Column(name = "cobrado_por", length = 50)
    private String cobradoPor;
}
