package com.dioburger.security;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.Duration;

/**
 * Límite de envíos del formulario de contacto público ({@code POST /api/public/contacto},
 * ADR-014), con la misma ventana deslizante en memoria que el login y "recuperar contraseña".
 *
 * <p>Dos llaves: la IP (frena a quien manda en ráfaga) y el email del remitente sin importar la
 * IP (cada envío le manda un acuse a esa dirección: sin este tope se podría usar el formulario
 * para llenarle la casilla a un tercero). Cuenta todos los envíos, válidos o del honeypot.
 */
@Service
public class ContactoRateLimiter {

    private final LoginAttemptService porIp;
    private final LoginAttemptService porEmail;

    @Autowired
    public ContactoRateLimiter(
            @Value("${app.security.contacto.max-por-ip:5}") int maxPorIp,
            @Value("${app.security.contacto.max-por-email:3}") int maxPorEmail,
            @Value("${app.security.contacto.ventana-minutos:60}") int ventanaMinutos) {
        Duration ventana = Duration.ofMinutes(ventanaMinutos);
        this.porIp = new LoginAttemptService(maxPorIp, ventana, Clock.systemUTC());
        this.porEmail = new LoginAttemptService(maxPorEmail, ventana, Clock.systemUTC());
    }

    /**
     * Registra un envío y dice si se pasó del límite.
     *
     * @return {@code true} si hay que rechazarlo (429)
     */
    public boolean registrarYVerificarBloqueo(String email, String ip) {
        String e = email == null ? "" : email.trim().toLowerCase();
        if (porIp.estaBloqueado("*", ip) || porEmail.estaBloqueado(e, "*")) {
            return true;
        }
        porIp.registrarFallo("*", ip);
        porEmail.registrarFallo(e, "*");
        return false;
    }
}
