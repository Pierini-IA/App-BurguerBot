package com.dioburger.security;

import com.dioburger.model.entity.Local;
import com.dioburger.model.enums.Rol;
import com.dioburger.repository.LocalRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.lang.NonNull;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.MessageDeliveryException;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.ChannelInterceptor;
import org.springframework.messaging.support.MessageHeaderAccessor;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.stereotype.Component;

import java.security.Principal;

/**
 * Autenticación y aislamiento multi-tenant del canal STOMP (ver docs/DECISIONS.md, ADR-009).
 *
 * <ul>
 *   <li><b>CONNECT</b>: exige el header nativo {@code Authorization: Bearer <jwt>}. Se valida con
 *       {@link JwtTokenProvider} y se carga el {@link UsuarioPrincipal}, que queda como usuario de
 *       la sesión WebSocket. Sin token o inválido → ERROR y se cierra la conexión.</li>
 *   <li><b>SUBSCRIBE</b>: solo a {@code /topic/pedidos/{telefonoLocal}[/...]} y, para ADMIN y
 *       SUPERADMIN, a {@code /topic/inbox/{telefonoLocal}} (ADR-013: lleva texto de los clientes,
 *       MOSTRADOR y COCINA no lo ven). Un usuario de local
 *       únicamente a los topics de SU local; SUPERADMIN a cualquiera. Comodines de Ant
 *       ({@code *}, {@code ?}, {@code {}}) se rechazan para roles de local: el broker simple los
 *       interpreta como patrones y permitirían escuchar varios locales.</li>
 *   <li><b>SEND</b>: no hay {@code @MessageMapping}; el cliente solo escucha. Se rechaza.</li>
 * </ul>
 *
 * <p>Lanzar una excepción en {@code preSend} hace que Spring responda un frame ERROR y cierre
 * la sesión, así que el frame rechazado nunca llega al broker.
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class StompAuthChannelInterceptor implements ChannelInterceptor {

    static final String PREFIJO_PEDIDOS = "/topic/pedidos/";
    static final String PREFIJO_INBOX = "/topic/inbox/";

    private final JwtTokenProvider jwtTokenProvider;
    private final UserDetailsService userDetailsService;
    private final LocalRepository localRepository;

    @Override
    public Message<?> preSend(@NonNull Message<?> message, @NonNull MessageChannel channel) {
        StompHeaderAccessor accessor = MessageHeaderAccessor.getAccessor(message, StompHeaderAccessor.class);
        if (accessor == null || accessor.getCommand() == null) {
            return message; // heartbeats y mensajes internos
        }

        StompCommand command = accessor.getCommand();
        if (command == StompCommand.CONNECT) {
            accessor.setUser(autenticar(accessor));
        } else if (command == StompCommand.SUBSCRIBE) {
            autorizarSuscripcion(usuarioDeSesion(accessor.getUser()), accessor.getDestination());
        } else if (command == StompCommand.SEND) {
            throw new MessageDeliveryException("El canal de pedidos es de solo lectura");
        }
        return message;
    }

    private UsernamePasswordAuthenticationToken autenticar(StompHeaderAccessor accessor) {
        String header = accessor.getFirstNativeHeader("Authorization");
        if (header == null || !header.startsWith("Bearer ")) {
            log.warn("🚫 CONNECT STOMP sin token");
            throw new MessageDeliveryException("Falta el token de autenticación");
        }
        String token = header.substring(7).trim();
        if (!Boolean.TRUE.equals(jwtTokenProvider.validateToken(token))) {
            log.warn("🚫 CONNECT STOMP con token inválido o vencido");
            throw new MessageDeliveryException("Token inválido");
        }

        UserDetails userDetails;
        try {
            userDetails = userDetailsService.loadUserByUsername(jwtTokenProvider.extractUsername(token));
        } catch (Exception e) {
            throw new MessageDeliveryException("Usuario inexistente");
        }
        if (!Boolean.TRUE.equals(jwtTokenProvider.validateToken(token, userDetails))
                || !(userDetails instanceof UsuarioPrincipal)) {
            throw new MessageDeliveryException("Token inválido");
        }
        return new UsernamePasswordAuthenticationToken(userDetails, null, userDetails.getAuthorities());
    }

    private UsuarioPrincipal usuarioDeSesion(Principal user) {
        if (user instanceof UsernamePasswordAuthenticationToken auth
                && auth.getPrincipal() instanceof UsuarioPrincipal principal) {
            return principal;
        }
        throw new MessageDeliveryException("No autenticado");
    }

    /** Package-private para poder testearlo sin levantar el broker. */
    void autorizarSuscripcion(UsuarioPrincipal usuario, String destino) {
        String prefijo;
        if (destino != null && destino.startsWith(PREFIJO_PEDIDOS)) {
            prefijo = PREFIJO_PEDIDOS;
        } else if (destino != null && destino.startsWith(PREFIJO_INBOX)) {
            // El inbox muestra conversaciones con clientes: solo ADMIN o SUPERADMIN (ADR-013).
            if (usuario.rol() != Rol.ROLE_ADMIN && !usuario.esSuperadmin()) {
                throw new MessageDeliveryException("El inbox es solo para administradores");
            }
            prefijo = PREFIJO_INBOX;
        } else {
            throw new MessageDeliveryException("Destino no permitido: " + destino);
        }
        if (usuario.esSuperadmin()) {
            return;
        }

        if (destino.matches(".*[*?{}].*") || destino.contains("..")) {
            throw new MessageDeliveryException("Destino no permitido: " + destino);
        }
        String resto = destino.substring(prefijo.length());
        int barra = resto.indexOf('/');
        String telefono = barra >= 0 ? resto.substring(0, barra) : resto;

        if (usuario.localId() == null) {
            throw new MessageDeliveryException("El usuario no tiene un local asignado");
        }
        String telefonoPropio = localRepository.findById(usuario.localId())
                .map(Local::getTelefono)
                .orElseThrow(() -> new MessageDeliveryException("El local del usuario ya no existe"));

        if (!telefonoPropio.equals(telefono)) {
            log.warn("🚫 Intento cross-tenant por WebSocket: usuario {} (local {}) quiso suscribirse a {}",
                    usuario.username(), telefonoPropio, destino);
            throw new MessageDeliveryException("No tenés acceso a ese local");
        }
    }
}
