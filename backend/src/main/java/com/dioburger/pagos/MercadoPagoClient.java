package com.dioburger.pagos;

import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.web.reactive.function.client.WebClient;
import org.springframework.web.reactive.function.client.WebClientResponseException;

import java.time.Duration;
import java.util.Map;

/**
 * Cliente HTTP mínimo de la API de Mercado Pago (ADR-021), con el mismo {@link WebClient} que
 * usan OpenAI y Meta: sin SDK ni dependencias nuevas. Cada llamada usa el access token del
 * local, nunca uno de Platto.
 *
 * <p>La URL base es configurable ({@code app.mercadopago.api-base}) para que los tests apunten
 * a un stub. Lanza {@link MercadoPagoException} si Mercado Pago no responde o rechaza.</p>
 */
@Component
@Slf4j
public class MercadoPagoClient {

    private static final Duration TIMEOUT = Duration.ofSeconds(10);

    private final WebClient webClient;
    private final String apiBase;

    public MercadoPagoClient(WebClient webClient,
                             @Value("${app.mercadopago.api-base:https://api.mercadopago.com}") String apiBase) {
        this.webClient = webClient;
        this.apiBase = apiBase.endsWith("/") ? apiBase.substring(0, apiBase.length() - 1) : apiBase;
    }

    /**
     * {@code POST /checkout/preferences}: crea la preferencia de Checkout Pro.
     *
     * @param idempotencia valor de {@code X-Idempotency-Key}: un reintento con la misma clave no
     *                     crea otra preferencia
     * @return la respuesta (trae {@code id}, {@code init_point} y {@code sandbox_init_point})
     */
    @SuppressWarnings("unchecked")
    public Map<String, Object> crearPreferencia(String accessToken, Map<String, Object> preferencia, String idempotencia) {
        try {
            Map<String, Object> respuesta = webClient.post()
                    .uri(apiBase + "/checkout/preferences")
                    .header("Authorization", "Bearer " + accessToken)
                    .header("X-Idempotency-Key", idempotencia)
                    .bodyValue(preferencia)
                    .retrieve()
                    .bodyToMono(Map.class)
                    .block(TIMEOUT);
            if (respuesta == null) {
                throw new MercadoPagoException("Mercado Pago no devolvió la preferencia");
            }
            return respuesta;
        } catch (WebClientResponseException e) {
            // El cuerpo del error no lleva el token; el status alcanza para el log.
            throw new MercadoPagoException("Mercado Pago rechazó la preferencia (HTTP " + e.getStatusCode().value() + ")");
        } catch (MercadoPagoException e) {
            throw e;
        } catch (Exception e) {
            throw new MercadoPagoException("No se pudo contactar a Mercado Pago: " + e.getMessage());
        }
    }

    /** {@code GET /v1/payments/{id}}: el pago tal como lo tiene Mercado Pago. */
    @SuppressWarnings("unchecked")
    public Map<String, Object> obtenerPago(String accessToken, String paymentId) {
        try {
            Map<String, Object> pago = webClient.get()
                    .uri(apiBase + "/v1/payments/{id}", paymentId)
                    .header("Authorization", "Bearer " + accessToken)
                    .retrieve()
                    .bodyToMono(Map.class)
                    .block(TIMEOUT);
            if (pago == null) {
                throw new MercadoPagoException("Mercado Pago no devolvió el pago " + paymentId);
            }
            return pago;
        } catch (WebClientResponseException e) {
            throw new MercadoPagoException("Mercado Pago no devolvió el pago " + paymentId
                    + " (HTTP " + e.getStatusCode().value() + ")");
        } catch (MercadoPagoException e) {
            throw e;
        } catch (Exception e) {
            throw new MercadoPagoException("No se pudo contactar a Mercado Pago: " + e.getMessage());
        }
    }

    /** Error al hablar con Mercado Pago. El mensaje nunca incluye el token. */
    public static class MercadoPagoException extends RuntimeException {
        public MercadoPagoException(String message) {
            super(message);
        }
    }
}
