package com.dioburger.channels;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Dedupe de webhooks de Meta por id de mensaje/comentario. Meta reintenta el mismo evento si
 * no recibe 200 a tiempo (o a veces aunque lo reciba): sin esto el bot respondería dos veces
 * y podría crear dos pedidos.
 *
 * <p>En memoria, con vencimiento y tope de tamaño: alcanza para una instancia. Con varias,
 * mover a Redis o a una tabla con índice único.
 */
@Component
public class MensajesProcesados {

    private final Duration ttl;
    private final int maxEntradas;
    private final Clock clock;
    private final LinkedHashMap<String, Instant> vistos = new LinkedHashMap<>();

    @org.springframework.beans.factory.annotation.Autowired
    public MensajesProcesados(@Value("${app.meta.dedupe-horas:24}") int horas) {
        this(Duration.ofHours(horas), 50_000, Clock.systemUTC());
    }

    MensajesProcesados(Duration ttl, int maxEntradas, Clock clock) {
        this.ttl = ttl;
        this.maxEntradas = maxEntradas;
        this.clock = clock;
    }

    /**
     * Registra el id y devuelve {@code true} si es la primera vez que se ve (hay que procesarlo).
     * Un id nulo o vacío no se puede deduplicar: se procesa.
     */
    public synchronized boolean primeraVez(String canal, String id) {
        if (id == null || id.isBlank()) {
            return true;
        }
        Instant ahora = clock.instant();
        purgar(ahora);
        String clave = canal + ":" + id;
        if (vistos.containsKey(clave)) {
            return false;
        }
        vistos.put(clave, ahora);
        return true;
    }

    private void purgar(Instant ahora) {
        Instant limite = ahora.minus(ttl);
        Iterator<Map.Entry<String, Instant>> it = vistos.entrySet().iterator();
        while (it.hasNext()) {
            Map.Entry<String, Instant> e = it.next();
            if (e.getValue().isBefore(limite) || vistos.size() > maxEntradas) {
                it.remove();
            } else {
                break; // orden de inserción: el resto es más nuevo
            }
        }
    }
}
