package com.dioburger.model.entity;

import com.dioburger.model.enums.*;
import com.fasterxml.jackson.annotation.JsonIgnore;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import jakarta.persistence.*;
import lombok.*;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

/**
 * Entidad que representa un pedido realizado por un cliente.
 * Los pedidos pueden originarse desde el bot (WhatsApp) o desde el panel del local.
 * Soporta asignación automática de repartidores para pedidos DELIVERY.
 * 
 * @author Dio Burger Team
 * @version 2.0.0
 */
@Entity
@Table(name = "pedidos")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
@JsonIgnoreProperties({"hibernateLazyInitializer", "handler"})
public class Pedido {

    /**
     * Identificador único del pedido.
     */
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    /**
     * Local al que pertenece este pedido.
     */
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "local_id", nullable = false)
    @JsonIgnoreProperties({"configuracion", "productos", "ingredientes", "mesas", "hibernateLazyInitializer", "handler"})
    private Local local;

    /**
     * Cliente que realizó el pedido.
     */
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "cliente_id", nullable = false)
    private Cliente cliente;

    /**
     * Modalidad del pedido (DELIVERY, RETIRAR o SALON).
     */
    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private Modalidad modalidad;

    /**
     * Estado del pedido (PENDIENTE, CONFIRMADO, EN_PREPARACION, LISTO, EN_CAMINO, ENTREGADO, CANCELADO).
     */
    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    @Builder.Default
    private EstadoPedido estado = EstadoPedido.PENDIENTE;

    /**
     * Medio de pago utilizado (EFECTIVO, TRANSFERENCIA, TARJETA_DEBITO, TARJETA_CREDITO, QR).
     */
    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private MedioPago medioPago;

    /**
     * Estado del pago (PENDIENTE, PAGADO, RECHAZADO).
     */
    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    @Builder.Default
    private EstadoPago estadoPago = EstadoPago.PENDIENTE;

    /**
     * Origen del pedido (BOT o LOCAL).
     */
    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private OrigenPedido origenPedido;

    /**
     * Canal por el que pidió el cliente (WHATSAPP, INSTAGRAM_DM o MESSENGER; ADR-017). Los avisos
     * de cambio de estado salen por acá. Null = cargado en el panel o el mostrador. El id del
     * cliente en ese canal es {@code cliente.telefono} (IGSID/PSID en Instagram/Messenger).
     */
    @Enumerated(EnumType.STRING)
    @Column(length = 20)
    private com.dioburger.channels.ChannelName canal;

    /**
     * Monto total del pedido: ítems (precio cobrado + extras) + {@link #costoEnvio}.
     */
    @Column(precision = 10, scale = 2)
    private BigDecimal total;

    /**
     * Costo de envío sumado al total (ADR-015). Solo DELIVERY: sale del {@code costoEnvio} de la
     * personalización del bot del local al crear el pedido; 0 = sin costo. Se guarda acá para que
     * tickets y reportes no dependan de la configuración actual.
     */
    @Column(name = "costo_envio", nullable = false, precision = 10, scale = 2)
    @Builder.Default
    private BigDecimal costoEnvio = BigDecimal.ZERO;

    /**
     * Dirección de envío (solo si modalidad es DELIVERY).
     */
    @Column(length = 500)
    private String direccionEnvio;

    /**
     * Fecha y hora en que se realizó el pedido.
     */
    @Column(nullable = false)
    private LocalDateTime horaPedido;

    /**
     * Para cuándo lo quiere el cliente, si lo pidió "para más tarde" (H3, ADR-017). Solo de la
     * jornada de hoy; {@code null} = lo antes posible. {@link #horaPedido} sigue siendo el momento
     * en que se registró el pedido.
     */
    @Column(name = "hora_programada")
    private LocalDateTime horaProgramada;

    /**
     * ID de la petición (idempotencia).
     * Evita duplicación de pedidos en caso de reintentos.
     */
    @Column(unique = true, nullable = false)
    private String requestId;

    /**
     * ID del repartidor asignado (viene de n8n).
     * Solo aplica para pedidos DELIVERY.
     */
    @Column(name = "repartidor_id", length = 100)
    private String repartidorId;

    /**
     * Nombre del repartidor asignado.
     */
    @Column(name = "repartidor_nombre", length = 200)
    private String repartidorNombre;

    /**
     * Teléfono del repartidor para contacto directo.
     */
    @Column(name = "repartidor_telefono", length = 20)
    private String repartidorTelefono;

    /**
     * Momento en que se asignó el repartidor automáticamente.
     */
    @Column(name = "hora_asignacion_repartidor")
    private LocalDateTime horaAsignacionRepartidor;

    /**
     * URL para trackear el pedido en tiempo real.
     * Proporcionada por el sistema de delivery de n8n.
     */
    @Column(name = "url_tracking_delivery", length = 500)
    private String urlTrackingDelivery;

    /**
     * Items del pedido (productos y cantidades).
     */
    @OneToMany(mappedBy = "pedido", cascade = CascadeType.ALL, orphanRemoval = true)
    @Builder.Default
    private List<PedidoItem> items = new ArrayList<>();

    // ===== Salón (ADR-019): un pedido SALON es una comanda de una mesa =====

    /** Mesa de la comanda. Null = no es un pedido de salón. */
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "mesa_id")
    @JsonIgnore
    private Mesa mesa;

    /** Cuándo se cobró la cuenta de la mesa. Null = comanda abierta (suma a la cuenta). */
    @Column(name = "cuenta_cerrada_en")
    private LocalDateTime cuentaCerradaEn;

    /** Propina de la cuenta; se guarda en la comanda más reciente. No forma parte del total. */
    @Column(precision = 10, scale = 2)
    private BigDecimal propina;

    // ===== Mercado Pago (ADR-021): link de pago por el chat =====

    /**
     * external_reference de la preferencia: aleatoria y única (no es el id del pedido). Con ella
     * el webhook encuentra el pedido. No se serializa.
     */
    @Column(name = "mp_referencia", length = 64)
    @JsonIgnore
    private String mpReferencia;

    /** Id de la preferencia de Checkout Pro creada para este pedido. */
    @Column(name = "mp_preference_id", length = 100)
    private String mpPreferenceId;

    /** Id del pago aprobado en Mercado Pago. Null = todavía no se pagó por Mercado Pago. */
    @Column(name = "mp_payment_id", length = 50)
    private String mpPaymentId;

    /** Link de pago (init_point) que el bot le mandó al cliente. */
    @Column(name = "link_pago", columnDefinition = "TEXT")
    private String linkPago;

    /** Cuándo Mercado Pago aprobó el pago. */
    @Column(name = "pagado_en")
    private LocalDateTime pagadoEn;

    /** Número de mesa para los tableros (cocina y mostrador); null si no es de salón. */
    @JsonProperty(value = "mesaNumero", access = JsonProperty.Access.READ_ONLY)
    public Integer getMesaNumero() {
        return mesa != null ? mesa.getNumero() : null;
    }
}
