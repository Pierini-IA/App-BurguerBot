package com.dioburger.model.dto;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalTime;

/**
 * DTO de la configuración operativa del local del usuario autenticado.
 *
 * <p>Usado por {@code GET}/{@code PUT /api/local/mi-local/configuracion}.</p>
 *
 * <p><b>Secretos.</b> Los tokens de la Graph API ({@code waAccessToken},
 * {@code igToken}, {@code fbPageAccessToken}) NO se devuelven en el GET: en su
 * lugar viajan los flags {@code *Configurado}. En el PUT, un token vacío o nulo
 * significa "no cambiar"; solo se reemplaza si llega un valor no vacío.</p>
 *
 * <p>En el PUT, cualquier campo que llegue {@code null} se deja como está
 * (actualización parcial).</p>
 *
 * @author Dio Burger Team
 * @version 1.0.0
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class ConfiguracionLocalDTO {

    // === Horarios e intervalos ===
    private LocalTime horaApertura;
    private LocalTime horaCierre;
    @Min(5) @Max(240)
    private Integer intervaloMinutosPedidos;
    @Min(1) @Max(1000)
    private Integer maxPedidosPorIntervalo;
    private LocalTime horaAperturaReservas;
    private LocalTime horaCierreReservas;
    @Min(5) @Max(240)
    private Integer intervaloMinutosReservas;
    @Min(1) @Max(1000)
    private Integer maxReservasPorIntervalo;
    @Min(0) @Max(1440)
    private Integer minutosAnticipacionCancelacion;

    /** Minutos que una reserva ocupa sus mesas (ADR-015). */
    @Min(15) @Max(480)
    private Integer duracionReservaMinutos;

    // === Resúmenes por email (ADR-015) ===
    private Boolean resumenDiarioActivo;
    private Boolean resumenSemanalActivo;

    // === Modalidades ===
    private Boolean permiteDelivery;
    private Boolean permiteTakeAway;
    private Boolean permiteReservas;

    // === Impresión y webhooks ===
    private Boolean impresionActiva;

    /** Interruptor del bot (pausado = no responde). */
    private Boolean botActivo;
    @Size(max = 500)
    private String urlWebhookImpresora;
    @Size(max = 500)
    private String urlWebhookNotificaciones;
    @Size(max = 500)
    private String urlWebhookAsignacionDelivery;

    // === Meta: datos no secretos ===
    @Size(max = 100)
    private String waPhoneId;
    @Size(max = 100)
    private String fbPageId;
    /** ID de la cuenta profesional de Instagram (Instagram Direct, ADR-016). */
    @Size(max = 100)
    private String igAccountId;

    // === Canales de pedido por Meta además de WhatsApp (ADR-016) ===
    private Boolean instagramDmActivo;
    private Boolean messengerActivo;

    // === Meta: secretos (solo escritura; vacío = no cambiar) ===
    @Size(max = 500)
    private String waAccessToken;
    @Size(max = 500)
    private String igToken;
    @Size(max = 500)
    private String fbPageAccessToken;

    // === Meta: flags de solo lectura (se ignoran en el PUT) ===
    private Boolean waConfigurado;
    private Boolean igConfigurado;
    private Boolean fbConfigurado;
}
