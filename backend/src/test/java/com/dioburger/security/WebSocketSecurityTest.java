package com.dioburger.security;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.lang.NonNull;
import org.springframework.lang.Nullable;
import org.springframework.messaging.converter.StringMessageConverter;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompFrameHandler;
import org.springframework.messaging.simp.stomp.StompHeaders;
import org.springframework.messaging.simp.stomp.StompSession;
import org.springframework.messaging.simp.stomp.StompSessionHandlerAdapter;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.messaging.WebSocketStompClient;
import org.springframework.web.socket.sockjs.client.SockJsClient;
import org.springframework.web.socket.sockjs.client.WebSocketTransport;

import java.lang.reflect.Type;
import java.util.List;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Capa L6 — tiempo real (ADR-009). Servidor real en puerto aleatorio, cliente STOMP sobre SockJS,
 * usuarios y JWT reales del seed (Postgres vía Testcontainers).
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class WebSocketSecurityTest {

    static final String TEL_PALERMO = "+5491187654321";
    static final String TEL_RECOLETA = "+5491198765432";
    static final long TIMEOUT_S = 5;

    @LocalServerPort int port;
    @Autowired JwtTokenProvider jwt;
    @Autowired CustomUserDetailsService userDetailsService;
    @Autowired SimpMessagingTemplate broker;

    WebSocketStompClient stomp;

    @BeforeEach
    void cliente() {
        stomp = new WebSocketStompClient(new SockJsClient(
                List.of(new WebSocketTransport(new StandardWebSocketClient()))));
        stomp.setMessageConverter(new StringMessageConverter());
    }

    @AfterEach
    void cerrar() {
        stomp.stop();
    }

    // ---------- helpers ----------

    String url() {
        return "http://localhost:" + port + "/ws";
    }

    String token(String username) {
        return jwt.generateToken(userDetailsService.loadUserByUsername(username));
    }

    /** Registra los frames ERROR y la caída de la conexión. */
    static class Handler extends StompSessionHandlerAdapter {
        final CompletableFuture<String> error = new CompletableFuture<>();

        @Override
        public void handleFrame(@NonNull StompHeaders headers, @Nullable Object payload) {
            error.complete("ERROR: " + headers.getFirst("message"));
        }

        @Override
        public void handleTransportError(@NonNull StompSession session, @NonNull Throwable ex) {
            error.complete("TRANSPORT: " + ex);
        }

        @Override
        public void handleException(@NonNull StompSession s, @Nullable StompCommand c, @NonNull StompHeaders h,
                                    @NonNull byte[] p, @NonNull Throwable ex) {
            error.complete("EXCEPTION: " + ex);
        }
    }

    CompletableFuture<StompSession> conectar(String bearer, WebSocketHttpHeaders http, Handler handler) {
        StompHeaders connect = new StompHeaders();
        if (bearer != null) {
            connect.add("Authorization", bearer);
        }
        return stomp.connectAsync(url(), http, connect, handler);
    }

    StompSession conectarComo(String username, Handler handler) throws Exception {
        return conectar("Bearer " + token(username), new WebSocketHttpHeaders(), handler)
                .get(TIMEOUT_S, TimeUnit.SECONDS);
    }

    BlockingQueue<String> suscribir(StompSession session, String destino) {
        BlockingQueue<String> recibidos = new LinkedBlockingQueue<>();
        session.subscribe(destino, new StompFrameHandler() {
            @Override
            public @NonNull Type getPayloadType(@NonNull StompHeaders headers) {
                return String.class;
            }

            @Override
            public void handleFrame(@NonNull StompHeaders headers, @Nullable Object payload) {
                recibidos.add((String) payload);
            }
        });
        return recibidos;
    }

    /**
     * Publica hasta que llega (el SUBSCRIBE es asíncrono y el broker simple no manda RECEIPT).
     */
    String publicarHastaRecibir(String destino, BlockingQueue<String> recibidos) throws InterruptedException {
        for (int i = 0; i < 50; i++) {
            broker.convertAndSend(destino, "pedido-" + i);
            String msg = recibidos.poll(100, TimeUnit.MILLISECONDS);
            if (msg != null) {
                return msg;
            }
        }
        return null;
    }

    // ---------- CONNECT ----------

    @Test
    @DisplayName("CONNECT sin token se rechaza")
    void connectSinTokenRechazado() {
        Handler handler = new Handler();
        assertThatThrownBy(() -> conectar(null, new WebSocketHttpHeaders(), handler).get(TIMEOUT_S, TimeUnit.SECONDS))
                .hasMessageContaining("Connection closed");
    }

    @Test
    @DisplayName("CONNECT con token inválido se rechaza")
    void connectTokenInvalidoRechazado() {
        Handler handler = new Handler();
        assertThatThrownBy(() -> conectar("Bearer no.es.un.jwt", new WebSocketHttpHeaders(), handler)
                .get(TIMEOUT_S, TimeUnit.SECONDS))
                .hasMessageContaining("Connection closed");
    }

    @Test
    @DisplayName("Handshake desde un origen no permitido se rechaza; desde el front configurado, no")
    void origenes() throws Exception {
        WebSocketHttpHeaders ajeno = new WebSocketHttpHeaders();
        ajeno.setOrigin("http://evil.example");
        assertThatThrownBy(() -> conectar("Bearer " + token("admin_palermo"), ajeno, new Handler())
                .get(TIMEOUT_S, TimeUnit.SECONDS))
                .hasStackTraceContaining("403");

        WebSocketHttpHeaders front = new WebSocketHttpHeaders();
        front.setOrigin("http://localhost:3000");
        StompSession session = conectar("Bearer " + token("admin_palermo"), front, new Handler())
                .get(TIMEOUT_S, TimeUnit.SECONDS);
        assertThat(session.isConnected()).isTrue();
        session.disconnect();
    }

    // ---------- SUBSCRIBE ----------

    @Test
    @DisplayName("ADMIN de Palermo se suscribe a su topic y recibe los pedidos")
    void adminRecibeSuTopic() throws Exception {
        StompSession session = conectarComo("admin_palermo", new Handler());
        BlockingQueue<String> recibidos = suscribir(session, "/topic/pedidos/" + TEL_PALERMO + "/actualizaciones");

        assertThat(publicarHastaRecibir("/topic/pedidos/" + TEL_PALERMO + "/actualizaciones", recibidos))
                .startsWith("pedido-");
        session.disconnect();
    }

    @Test
    @DisplayName("ADMIN de Palermo no puede suscribirse al topic de Recoleta")
    void adminNoSeSuscribeAOtroLocal() throws Exception {
        Handler handler = new Handler();
        StompSession session = conectarComo("admin_palermo", handler);
        BlockingQueue<String> recibidos = suscribir(session, "/topic/pedidos/" + TEL_RECOLETA);

        assertThat(handler.error.get(TIMEOUT_S, TimeUnit.SECONDS)).isNotBlank();
        broker.convertAndSend("/topic/pedidos/" + TEL_RECOLETA, "secreto");
        assertThat(recibidos.poll(500, TimeUnit.MILLISECONDS)).isNull();
    }

    @Test
    @DisplayName("COCINA de Palermo no puede usar comodines para escuchar todos los locales")
    void comodinRechazado() throws Exception {
        Handler handler = new Handler();
        StompSession session = conectarComo("cocina_palermo", handler);
        BlockingQueue<String> recibidos = suscribir(session, "/topic/pedidos/**");

        assertThat(handler.error.get(TIMEOUT_S, TimeUnit.SECONDS)).isNotBlank();
        broker.convertAndSend("/topic/pedidos/" + TEL_RECOLETA, "secreto");
        assertThat(recibidos.poll(500, TimeUnit.MILLISECONDS)).isNull();
    }

    @Test
    @DisplayName("SUPERADMIN puede suscribirse al topic de cualquier local")
    void superadminSeSuscribeACualquiera() throws Exception {
        StompSession session = conectarComo("superadmin", new Handler());
        BlockingQueue<String> recibidos = suscribir(session, "/topic/pedidos/" + TEL_RECOLETA);

        assertThat(publicarHastaRecibir("/topic/pedidos/" + TEL_RECOLETA, recibidos)).startsWith("pedido-");
        session.disconnect();
    }

    // ---------- Inbox (ADR-013) ----------

    @Test
    @DisplayName("ADMIN de Palermo recibe el topic del inbox de su local")
    void adminRecibeSuInbox() throws Exception {
        StompSession session = conectarComo("admin_palermo", new Handler());
        BlockingQueue<String> recibidos = suscribir(session, "/topic/inbox/" + TEL_PALERMO);

        assertThat(publicarHastaRecibir("/topic/inbox/" + TEL_PALERMO, recibidos)).startsWith("pedido-");
        session.disconnect();
    }

    @Test
    @DisplayName("COCINA no puede suscribirse al inbox aunque sea de su local")
    void cocinaNoVeElInbox() throws Exception {
        Handler handler = new Handler();
        StompSession session = conectarComo("cocina_palermo", handler);
        BlockingQueue<String> recibidos = suscribir(session, "/topic/inbox/" + TEL_PALERMO);

        assertThat(handler.error.get(TIMEOUT_S, TimeUnit.SECONDS)).isNotBlank();
        broker.convertAndSend("/topic/inbox/" + TEL_PALERMO, "secreto");
        assertThat(recibidos.poll(500, TimeUnit.MILLISECONDS)).isNull();
    }

    @Test
    @DisplayName("ADMIN de Palermo no puede suscribirse al inbox de Recoleta")
    void adminNoVeInboxDeOtroLocal() throws Exception {
        Handler handler = new Handler();
        StompSession session = conectarComo("admin_palermo", handler);
        BlockingQueue<String> recibidos = suscribir(session, "/topic/inbox/" + TEL_RECOLETA);

        assertThat(handler.error.get(TIMEOUT_S, TimeUnit.SECONDS)).isNotBlank();
        broker.convertAndSend("/topic/inbox/" + TEL_RECOLETA, "secreto");
        assertThat(recibidos.poll(500, TimeUnit.MILLISECONDS)).isNull();
    }
}
