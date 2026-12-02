package com.dioburger.security;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.Duration;

/**
 * Límite de pedidos a {@code POST /api/auth/recuperar} y {@code /restablecer}, con la misma
 * ventana deslizante en memoria que el login ({@link LoginAttemptService}).
 *
 * <p>Cuenta <b>todos</b> los pedidos (no solo los fallidos): así el límite no depende de si el
 * email existe y no sirve para averiguarlo. Dos llaves: (email, IP) para no inundar una casilla,
 * y la IP sola para frenar a quien prueba muchos emails.
 */
@Service
public class RecuperacionRateLimiter {

    private final LoginAttemptService porEmailEIp;
    private final LoginAttemptService porIp;

    @org.springframework.beans.factory.annotation.Autowired
    public RecuperacionRateLimiter(
            @Value("${app.security.recuperar.max-por-email:3}") int maxPorEmail,
            @Value("${app.security.recuperar.max-por-ip:20}") int maxPorIp,
            @Value("${app.security.recuperar.ventana-minutos:15}") int ventanaMinutos) {
        Duration ventana = Duration.ofMinutes(ventanaMinutos);
        this.porEmailEIp = new LoginAttemptService(maxPorEmail, ventana, Clock.systemUTC());
        this.porIp = new LoginAttemptService(maxPorIp, ventana, Clock.systemUTC());
    }

    /**
     * Registra un pedido y dice si se pasó del límite.
     *
     * @param clave email (o "token" para restablecer)
     * @return {@code true} si hay que rechazarlo (429)
     */
    public boolean registrarYVerificarBloqueo(String clave, String ip) {
        String k = clave == null ? "" : clave.trim().toLowerCase();
        if (porEmailEIp.estaBloqueado(k, ip) || porIp.estaBloqueado("*", ip)) {
            return true;
        }
        porEmailEIp.registrarFallo(k, ip);
        porIp.registrarFallo("*", ip);
        return false;
    }
}
