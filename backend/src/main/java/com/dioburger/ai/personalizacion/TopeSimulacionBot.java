package com.dioburger.ai.personalizacion;

import com.dioburger.config.ZonaHoraria;
import com.dioburger.exception.LimiteSimulacionException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.time.LocalDate;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Tope diario del simulador del bot por local (ADR-015): cada request de simulación cuenta
 * uno y el contador vuelve a cero a la medianoche argentina ({@link ZonaHoraria}).
 *
 * <p>En memoria, como los rate limits del login y del contacto (ADR-005/014): asume una
 * instancia y se reinicia con el deploy. Alcanza para lo que cuida, que es el gasto de
 * tokens de OpenAI, no la seguridad.</p>
 */
@Component
public class TopeSimulacionBot {

    private final int maxPorDia;
    private final Map<Long, Contador> contadores = new ConcurrentHashMap<>();

    public TopeSimulacionBot(@Value("${app.bot.simulacion.max-por-dia:50}") int maxPorDia) {
        this.maxPorDia = maxPorDia;
    }

    public int maxPorDia() {
        return maxPorDia;
    }

    /**
     * Cuenta una simulación del local para hoy.
     *
     * @return cuántas lleva hoy, contando esta
     * @throws LimiteSimulacionException si ya llegó al tope (esa request no cuenta)
     */
    public int registrar(Long localId) {
        return registrar(localId, ZonaHoraria.hoy());
    }

    /** Igual que {@link #registrar(Long)} con el día explícito (tests). */
    int registrar(Long localId, LocalDate hoy) {
        Contador resultado = contadores.compute(localId, (id, actual) -> {
            int usadas = actual == null || !actual.dia().equals(hoy) ? 0 : actual.usadas();
            if (usadas >= maxPorDia) {
                return new Contador(hoy, usadas, true);
            }
            return new Contador(hoy, usadas + 1, false);
        });
        if (resultado.rechazada()) {
            throw new LimiteSimulacionException("Llegaste al límite diario de " + maxPorDia
                    + " pruebas del simulador. Se renueva a la medianoche (hora argentina).");
        }
        return resultado.usadas();
    }

    /** Cuántas simulaciones lleva el local hoy. */
    public int usadasHoy(Long localId) {
        Contador actual = contadores.get(localId);
        return actual != null && actual.dia().equals(ZonaHoraria.hoy()) ? actual.usadas() : 0;
    }

    private record Contador(LocalDate dia, int usadas, boolean rechazada) {
    }
}
