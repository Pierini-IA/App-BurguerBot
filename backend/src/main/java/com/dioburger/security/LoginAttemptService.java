package com.dioburger.security;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Limita intentos fallidos de login por (usuario, IP) en una ventana deslizante.
 *
 * <p>En memoria: alcanza para una sola instancia (el deploy actual). Con varias instancias
 * habría que moverlo a Redis.
 */
@Service
public class LoginAttemptService {

    private final int maxIntentos;
    private final Duration ventana;
    private final Clock clock;
    private final Map<String, Deque<Instant>> fallos = new ConcurrentHashMap<>();

    @org.springframework.beans.factory.annotation.Autowired
    public LoginAttemptService(
            @Value("${app.security.login.max-intentos:5}") int maxIntentos,
            @Value("${app.security.login.ventana-minutos:15}") int ventanaMinutos) {
        this(maxIntentos, Duration.ofMinutes(ventanaMinutos), Clock.systemUTC());
    }

    LoginAttemptService(int maxIntentos, Duration ventana, Clock clock) {
        this.maxIntentos = maxIntentos;
        this.ventana = ventana;
        this.clock = clock;
    }

    private static String clave(String username, String ip) {
        return (username == null ? "" : username.toLowerCase()) + "|" + ip;
    }

    public boolean estaBloqueado(String username, String ip) {
        Deque<Instant> intentos = fallos.get(clave(username, ip));
        if (intentos == null) {
            return false;
        }
        synchronized (intentos) {
            purgar(intentos);
            return intentos.size() >= maxIntentos;
        }
    }

    public void registrarFallo(String username, String ip) {
        Deque<Instant> intentos = fallos.computeIfAbsent(clave(username, ip), k -> new ArrayDeque<>());
        synchronized (intentos) {
            purgar(intentos);
            intentos.addLast(clock.instant());
        }
    }

    public void registrarExito(String username, String ip) {
        fallos.remove(clave(username, ip));
    }

    private void purgar(Deque<Instant> intentos) {
        Instant limite = clock.instant().minus(ventana);
        while (!intentos.isEmpty() && intentos.peekFirst().isBefore(limite)) {
            intentos.pollFirst();
        }
    }
}
