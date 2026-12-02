package com.dioburger.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.MediaType;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;

/**
 * Protege la API genérica del bot ({@code /api/bot/**}) con una API key compartida en el
 * header {@value #HEADER}. Sin key configurada ({@code BOT_API_KEY} vacía) la API queda
 * cerrada: nunca se abre "por defecto".
 *
 * <p>No es un {@code @Component} a propósito: Spring Boot registraría el filtro también en
 * la cadena de servlets para todas las rutas. Lo arma {@code SecurityConfig}.
 */
@Slf4j
public class BotApiKeyFilter extends OncePerRequestFilter {

    public static final String HEADER = "X-Bot-Api-Key";
    private static final String PREFIJO = "/api/bot/";

    private final byte[] apiKey;

    public BotApiKeyFilter(String apiKey) {
        this.apiKey = apiKey == null || apiKey.isBlank() ? null : apiKey.getBytes(StandardCharsets.UTF_8);
        if (this.apiKey == null) {
            log.warn("BOT_API_KEY no configurada: /api/bot/** va a rechazar todas las requests");
        }
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return !request.getRequestURI().startsWith(PREFIJO);
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String recibida = request.getHeader(HEADER);
        if (apiKey == null || recibida == null
                || !MessageDigest.isEqual(apiKey, recibida.getBytes(StandardCharsets.UTF_8))) {
            response.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
            response.setContentType(MediaType.APPLICATION_JSON_VALUE);
            response.getWriter().write("{\"status\":401,\"error\":\"API key del bot inválida o ausente\"}");
            return;
        }
        chain.doFilter(request, response);
    }
}
