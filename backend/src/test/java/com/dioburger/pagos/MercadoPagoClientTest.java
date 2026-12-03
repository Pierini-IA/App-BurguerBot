package com.dioburger.pagos;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.web.reactive.function.client.ClientRequest;
import org.springframework.web.reactive.function.client.ClientResponse;
import org.springframework.web.reactive.function.client.WebClient;
import reactor.core.publisher.Mono;

import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Cliente de Mercado Pago contra un stub de WebClient (sin red): URL base configurable, token
 * del local en el header y errores que no filtran el token.
 */
@DisplayName("MercadoPagoClient - llamadas HTTP (stub)")
class MercadoPagoClientTest {

    static final String TOKEN = "APP_USR-0000000000000000-000000-token-de-prueba";

    private MercadoPagoClient cliente(HttpStatus status, String json, AtomicReference<ClientRequest> pedido) {
        WebClient webClient = WebClient.builder()
                .exchangeFunction(req -> {
                    pedido.set(req);
                    return Mono.just(ClientResponse.create(status)
                            .header(HttpHeaders.CONTENT_TYPE, "application/json")
                            .body(json)
                            .build());
                })
                .build();
        return new MercadoPagoClient(webClient, "http://mp.stub/");
    }

    @Test
    @DisplayName("crearPreferencia: POST a {api-base}/checkout/preferences con el token y la clave de idempotencia")
    void crearPreferencia() {
        AtomicReference<ClientRequest> req = new AtomicReference<>();
        MercadoPagoClient c = cliente(HttpStatus.CREATED,
                "{\"id\":\"pref-1\",\"init_point\":\"https://www.mercadopago.com.ar/checkout/v1/redirect?pref_id=pref-1\"}", req);

        Map<String, Object> r = c.crearPreferencia(TOKEN, Map.of("items", java.util.List.of()), "platto-abc");

        assertThat(r).containsEntry("id", "pref-1");
        assertThat(req.get().method()).isEqualTo(HttpMethod.POST);
        assertThat(req.get().url().toString()).isEqualTo("http://mp.stub/checkout/preferences");
        assertThat(req.get().headers().getFirst("Authorization")).isEqualTo("Bearer " + TOKEN);
        assertThat(req.get().headers().getFirst("X-Idempotency-Key")).isEqualTo("platto-abc");
    }

    @Test
    @DisplayName("obtenerPago: GET a {api-base}/v1/payments/{id}")
    void obtenerPago() {
        AtomicReference<ClientRequest> req = new AtomicReference<>();
        MercadoPagoClient c = cliente(HttpStatus.OK, "{\"id\":123,\"status\":\"approved\"}", req);

        Map<String, Object> pago = c.obtenerPago(TOKEN, "123");

        assertThat(pago).containsEntry("status", "approved");
        assertThat(req.get().method()).isEqualTo(HttpMethod.GET);
        assertThat(req.get().url().toString()).isEqualTo("http://mp.stub/v1/payments/123");
    }

    @Test
    @DisplayName("Si Mercado Pago rechaza → MercadoPagoException con el status y sin el token")
    void rechazo() {
        MercadoPagoClient c = cliente(HttpStatus.UNAUTHORIZED, "{\"message\":\"invalid access token\"}", new AtomicReference<>());

        assertThatThrownBy(() -> c.crearPreferencia(TOKEN, Map.of(), "k"))
                .isInstanceOf(MercadoPagoClient.MercadoPagoException.class)
                .hasMessageContaining("401")
                .hasMessageNotContaining(TOKEN);
    }
}
