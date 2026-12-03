package com.dioburger.security;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Límite de intentos del ingreso con PIN (ADR-023). Es por local, no por usuario: un PIN de 4
 * dígitos se adivina probando, así que lo que se cuenta son los fallos contra ese local.
 * Con {@code maxIntentos} fallos dentro de la {@code ventana}, el ingreso con PIN de ese local
 * queda bloqueado durante {@code bloqueo} (el login con usuario y contraseña sigue andando).
 *
 * <p>En memoria, como {@link LoginAttemptService}: alcanza para una sola instancia.
 */
@Service
public class PinAttemptService {

    private final int maxIntentos;
    private final Duration ventana;
    private final Duration bloqueo;
    private final Clock clock;
    private final Map<String, Estado> estados = new ConcurrentHashMap<>();

    /** Fallos recientes de un local y, si está bloqueado, hasta cuándo. */
    private static final class Estado {
        final Deque<Instant> fallos = new ArrayDeque<>();
        Instant bloqueadoHasta;
    }

    @Autowired
    public PinAttemptService(
            @Value("${app.security.pin.max-intentos:5}") int maxIntentos,
            @Value("${app.security.pin.ventana-minutos:10}") int ventanaMinutos,
            @Value("${app.security.pin.bloqueo-minutos:10}") int bloqueoMinutos) {
        this(maxIntentos, Duration.ofMinutes(ventanaMinutos), Duration.ofMinutes(bloqueoMinutos), Clock.systemUTC());
    }

    PinAttemptService(int maxIntentos, Duration ventana, Duration bloqueo, Clock clock) {
        this.maxIntentos = maxIntentos;
        this.ventana = ventana;
        this.bloqueo = bloqueo;
        this.clock = clock;
    }

    private static String clave(String telefonoLocal) {
        return telefonoLocal == null ? "" : telefonoLocal.trim().toLowerCase(Locale.ROOT);
    }

    /** ¿El ingreso con PIN de ese local está bloqueado ahora? */
    public boolean estaBloqueado(String telefonoLocal) {
        Estado estado = estados.get(clave(telefonoLocal));
        if (estado == null) {
            return false;
        }
        synchronized (estado) {
            return estado.bloqueadoHasta != null && clock.instant().isBefore(estado.bloqueadoHasta);
        }
    }

    /** Anota un PIN incorrecto; al llegar al máximo dentro de la ventana, bloquea. */
    public void registrarFallo(String telefonoLocal) {
        Estado estado = estados.computeIfAbsent(clave(telefonoLocal), k -> new Estado());
        synchronized (estado) {
            Instant ahora = clock.instant();
            if (estado.bloqueadoHasta != null && !ahora.isBefore(estado.bloqueadoHasta)) {
                estado.bloqueadoHasta = null;
                estado.fallos.clear();
            }
            Instant limite = ahora.minus(ventana);
            while (!estado.fallos.isEmpty() && estado.fallos.peekFirst().isBefore(limite)) {
                estado.fallos.pollFirst();
            }
            estado.fallos.addLast(ahora);
            if (estado.fallos.size() >= maxIntentos) {
                estado.bloqueadoHasta = ahora.plus(bloqueo);
            }
        }
    }

    /** Un ingreso correcto limpia los fallos del local. */
    public void registrarExito(String telefonoLocal) {
        estados.remove(clave(telefonoLocal));
    }
}
