package com.dioburger.pagos;

import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.Map;
import java.util.concurrent.Executor;

/**
 * Webhook de Mercado Pago (ADR-021): {@code POST /api/webhooks/mercadopago/{telefonoLocal}}.
 * Público como los de Meta (no hay JWT); la URL la arma la preferencia en
 * {@code notification_url}, así que también sirve sin configurar nada en Mercado Pago.
 *
 * <p>Formatos aceptados:</p>
 * <ul>
 *   <li>Webhooks: {@code ?data.id=123&type=payment} y cuerpo
 *       {@code {"type":"payment","action":"payment.updated","data":{"id":"123"}}}.</li>
 *   <li>IPN (viejo): {@code ?topic=payment&id=123}.</li>
 * </ul>
 * Cualquier otro tópico (merchant_order, etc.) se responde 200 y se ignora.
 *
 * <p>Seguridad: si el local cargó la clave secreta se exige {@code x-signature} válido (si no,
 * 401). Con o sin firma, nunca se confía en el cuerpo: el pago se consulta a la API con el
 * token del local, en segundo plano, y se responde 200 enseguida para que Mercado Pago no
 * reintente.</p>
 */
@RestController
@RequestMapping("/api/webhooks/mercadopago")
@Slf4j
public class MercadoPagoWebhookController {

    private final MercadoPagoService mercadoPagoService;
    private final Executor executor;
    private final ObjectMapper objectMapper;

    public MercadoPagoWebhookController(MercadoPagoService mercadoPagoService,
                                        @Qualifier("metaTaskExecutor") Executor executor,
                                        ObjectMapper objectMapper) {
        this.mercadoPagoService = mercadoPagoService;
        this.executor = executor;
        this.objectMapper = objectMapper;
    }

    @PostMapping("/{telefonoLocal}")
    public ResponseEntity<Void> recibir(
            @PathVariable String telefonoLocal,
            @RequestParam(value = "data.id", required = false) String dataIdQuery,
            @RequestParam(value = "type", required = false) String typeQuery,
            @RequestParam(value = "topic", required = false) String topic,
            @RequestParam(value = "id", required = false) String idQuery,
            @RequestHeader(value = "x-signature", required = false) String firma,
            @RequestHeader(value = "x-request-id", required = false) String requestId,
            @RequestBody(required = false) byte[] body) {

        Map<String, Object> payload = parsear(body);
        String tipo = typeQuery != null ? typeQuery : texto(payload.get("type"));
        if (tipo == null) {
            tipo = topic;
        }
        if (!"payment".equals(tipo)) {
            return ResponseEntity.ok().build(); // merchant_order, chargebacks, pruebas...
        }

        String dataIdBody = payload.get("data") instanceof Map<?, ?> data ? texto(data.get("id")) : null;
        String paymentId = primero(dataIdQuery, dataIdBody, idQuery);
        if (paymentId == null) {
            return ResponseEntity.ok().build();
        }

        MercadoPagoService.Verificacion verificacion =
                mercadoPagoService.verificarFirma(telefonoLocal, firma, requestId, dataIdQuery != null ? dataIdQuery : paymentId);
        if (verificacion == MercadoPagoService.Verificacion.SIN_CUENTA) {
            return ResponseEntity.ok().build();
        }
        if (verificacion == MercadoPagoService.Verificacion.INVALIDA) {
            log.warn("❌ Webhook de Mercado Pago con firma inválida (local {})", telefonoLocal);
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }

        try {
            executor.execute(() -> {
                try {
                    MercadoPagoService.ResultadoNotificacion r = mercadoPagoService.procesarPago(telefonoLocal, paymentId);
                    log.info("💳 Notificación de Mercado Pago del pago {} (local {}): {}", paymentId, telefonoLocal, r);
                } catch (Exception e) {
                    log.error("❌ Error procesando el pago {} de Mercado Pago: {}", paymentId, e.getMessage(), e);
                }
            });
        } catch (Exception e) {
            // Pool lleno: 500 para que Mercado Pago reintente más tarde.
            log.error("❌ No se pudo encolar la notificación de Mercado Pago: {}", e.getMessage());
            return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).build();
        }
        return ResponseEntity.ok().build();
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> parsear(byte[] body) {
        if (body == null || body.length == 0) {
            return Map.of();
        }
        try {
            Object valor = objectMapper.readValue(body, Object.class);
            return valor instanceof Map<?, ?> m ? (Map<String, Object>) m : Map.of();
        } catch (Exception e) {
            return Map.of();
        }
    }

    private static String texto(Object valor) {
        return valor == null ? null : String.valueOf(valor);
    }

    private static String primero(String... valores) {
        for (String v : valores) {
            if (v != null && !v.isBlank()) {
                return v.trim();
            }
        }
        return null;
    }
}
