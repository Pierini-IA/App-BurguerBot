package com.dioburger.config;

import com.dioburger.security.StompAuthChannelInterceptor;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Configuration;
import org.springframework.lang.NonNull;
import org.springframework.messaging.simp.config.ChannelRegistration;
import org.springframework.messaging.simp.config.MessageBrokerRegistry;
import org.springframework.web.socket.config.annotation.EnableWebSocketMessageBroker;
import org.springframework.web.socket.config.annotation.StompEndpointRegistry;
import org.springframework.web.socket.config.annotation.WebSocketMessageBrokerConfigurer;

import java.util.Arrays;

/**
 * Configuración de WebSocket con STOMP para comunicación en tiempo real.
 * Permite emitir nuevos pedidos a la pantalla de cocina del local.
 *
 * <p>El handshake {@code /ws/**} es público a nivel HTTP (el navegador no puede mandar headers
 * en el upgrade de WebSocket/SockJS); la autenticación y el aislamiento por local se hacen en los
 * frames CONNECT/SUBSCRIBE con {@link StompAuthChannelInterceptor}. Ver ADR-009.
 */
@Configuration
@EnableWebSocketMessageBroker
@RequiredArgsConstructor
public class WebSocketConfig implements WebSocketMessageBrokerConfigurer {

    private final StompAuthChannelInterceptor stompAuthChannelInterceptor;

    /** Mismos orígenes que CORS HTTP (ver {@link SecurityConfig}). */
    @Value("${CORS_ALLOWED_ORIGINS:http://localhost:3000,http://127.0.0.1:3000}")
    private String corsAllowedOrigins;

    /**
     * Configura el broker de mensajes.
     * - /topic: Broker simple para publicar mensajes
     * - /app: Prefijo para mensajes dirigidos a @MessageMapping
     */
    @Override
    public void configureMessageBroker(@NonNull MessageBrokerRegistry config) {
        config.enableSimpleBroker("/topic");
        config.setApplicationDestinationPrefixes("/app");
    }

    /** JWT en CONNECT y tenant en SUBSCRIBE. */
    @Override
    public void configureClientInboundChannel(@NonNull ChannelRegistration registration) {
        registration.interceptors(stompAuthChannelInterceptor);
    }

    /**
     * Registra los endpoints de WebSocket.
     * Los clientes se conectarán a /ws para establecer la conexión WebSocket.
     * SockJS proporciona fallback para navegadores que no soportan WebSocket.
     */
    @Override
    public void registerStompEndpoints(@NonNull StompEndpointRegistry registry) {
        registry.addEndpoint("/ws")
                .setAllowedOrigins(origenesPermitidos())
                .withSockJS();
    }

    private String[] origenesPermitidos() {
        return Arrays.stream(corsAllowedOrigins.split(","))
                .map(String::trim)
                .filter(s -> !s.isEmpty())
                .toArray(String[]::new);
    }
}
