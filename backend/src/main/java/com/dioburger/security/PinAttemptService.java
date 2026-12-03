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
 * Límite de intentos del ingreso con PIN (ADR-023).
 *
 * <p>Antes se contaba solo por local: cualquiera que supiera el teléfono del local (es público)
 * mandaba 5 PIN errados y dejaba a todos los mozos sin entrar. Ahora hay dos capas:
 *
 * <ol>
 *   <li><b>Por origen y local.</b> El origen es el dispositivo vinculado (si manda un token de
 *       dispositivo válido para ese local, ver {@link DispositivoPinService}) o, si no, la IP del
 *       cliente. Con {@code maxIntentos} fallos dentro de la {@code ventana}, ese origen queda
 *       bloqueado para ese local durante {@code bloqueo}. Los demás dispositivos siguen entrando.</li>
 *   <li><b>Freno global por local</b>, separado en dos carriles que no se pisan:
 *       <ul>
 *         <li>orígenes <i>sin vincular</i> (por IP): frena fuerza bruta repartida entre muchas IP.
 *             Un atacante externo solo puede llenar este carril, así que no afecta a los
 *             dispositivos vinculados;</li>
 *         <li>dispositivos <i>vinculados</i>: solo lo llena quien tiene tokens válidos del local
 *             (alguien que ya entró con usuario y contraseña), con un tope más alto.</li>
 *       </ul>
 *       Al juntarse el tope de fallos del carril dentro de la ventana, el carril queda frenado
 *       una espera corta que se duplica cada vez que se repite (hasta un máximo) y vuelve al
 *       inicio tras un rato sin frenos.</li>
 * </ol>
 *
 * <p>El login con usuario y contraseña nunca se ve afectado. En memoria, como
 * {@link LoginAttemptService}: alcanza para una sola instancia.
 */
@Service
public class PinAttemptService {

    /** Por qué se rechaza un intento antes de mirar el PIN. */
    public enum Motivo {
        /** Este dispositivo (o esta IP) se pasó de intentos para ese local. */
        ORIGEN,
        /** El local recibió demasiados fallos en el carril de este origen. */
        LOCAL
    }

    /** Rechazo vigente y cuánto falta para que se levante. */
    public record Bloqueo(Motivo motivo, Duration restante) {
    }

    /**
     * De dónde viene el intento. {@code vinculado} es {@code true} solo si el token de dispositivo
     * se verificó para ese local.
     */
    public record Origen(String clave, boolean vinculado) {
        public static Origen dispositivo(String idDispositivo) {
            return new Origen("d:" + idDispositivo, true);
        }

        public static Origen ip(String ip) {
            return new Origen("ip:" + (ip == null ? "" : ip), false);
        }
    }

    /** Configuración de un carril del freno global. */
    record Freno(int tope, Duration esperaInicial, Duration esperaMaxima) {
    }

    /** Si los mapas crecen más que esto (muchas IP distintas), se limpian las entradas vencidas. */
    private static final int LIMPIAR_DESDE = 10_000;

    private final int maxIntentos;
    private final Duration ventana;
    private final Duration bloqueo;
    private final Freno frenoSinVincular;
    private final Freno frenoVinculados;
    /** Sin frenos durante este tiempo, la espera del carril vuelve a la inicial. */
    private final Duration calma;
    private final Clock clock;

    private final Map<String, EstadoOrigen> origenes = new ConcurrentHashMap<>();
    private final Map<String, EstadoCarril> carriles = new ConcurrentHashMap<>();

    /** Fallos recientes de un origen contra un local y, si está bloqueado, hasta cuándo. */
    private static final class EstadoOrigen {
        final Deque<Instant> fallos = new ArrayDeque<>();
        Instant bloqueadoHasta;
    }

    /** Fallos recientes de un carril del local, freno vigente y cuántas veces se frenó seguido. */
    private static final class EstadoCarril {
        final Deque<Instant> fallos = new ArrayDeque<>();
        Instant frenadoHasta;
        Instant ultimoFreno;
        int nivel;
    }

    @Autowired
    public PinAttemptService(
            @Value("${app.security.pin.max-intentos:5}") int maxIntentos,
            @Value("${app.security.pin.ventana-minutos:10}") int ventanaMinutos,
            @Value("${app.security.pin.bloqueo-minutos:10}") int bloqueoMinutos,
            @Value("${app.security.pin.local-sin-vincular.tope:10}") int topeSinVincular,
            @Value("${app.security.pin.local-sin-vincular.espera-inicial-segundos:60}") int esperaSinVincular,
            @Value("${app.security.pin.local-sin-vincular.espera-maxima-minutos:60}") int maximaSinVincular,
            @Value("${app.security.pin.local-vinculados.tope:30}") int topeVinculados,
            @Value("${app.security.pin.local-vinculados.espera-inicial-segundos:30}") int esperaVinculados,
            @Value("${app.security.pin.local-vinculados.espera-maxima-minutos:5}") int maximaVinculados,
            @Value("${app.security.pin.calma-minutos:60}") int calmaMinutos) {
        this(maxIntentos, Duration.ofMinutes(ventanaMinutos), Duration.ofMinutes(bloqueoMinutos),
                new Freno(topeSinVincular, Duration.ofSeconds(esperaSinVincular), Duration.ofMinutes(maximaSinVincular)),
                new Freno(topeVinculados, Duration.ofSeconds(esperaVinculados), Duration.ofMinutes(maximaVinculados)),
                Duration.ofMinutes(calmaMinutos), Clock.systemUTC());
    }

    PinAttemptService(int maxIntentos, Duration ventana, Duration bloqueo, Freno frenoSinVincular,
                      Freno frenoVinculados, Duration calma, Clock clock) {
        this.maxIntentos = maxIntentos;
        this.ventana = ventana;
        this.bloqueo = bloqueo;
        this.frenoSinVincular = frenoSinVincular;
        this.frenoVinculados = frenoVinculados;
        this.calma = calma;
        this.clock = clock;
    }

    static String normalizarLocal(String telefonoLocal) {
        return telefonoLocal == null ? "" : telefonoLocal.trim().toLowerCase(Locale.ROOT);
    }

    private static String claveOrigen(String telefonoLocal, Origen origen) {
        return normalizarLocal(telefonoLocal) + "|" + origen.clave();
    }

    private static String claveCarril(String telefonoLocal, Origen origen) {
        return normalizarLocal(telefonoLocal) + "|" + (origen.vinculado() ? "vinculados" : "sin-vincular");
    }

    private Freno freno(Origen origen) {
        return origen.vinculado() ? frenoVinculados : frenoSinVincular;
    }

    /**
     * ¿Hay que rechazar ahora un intento de este origen contra ese local? Primero mira el
     * bloqueo del origen y después el freno del carril.
     *
     * @return el bloqueo vigente, o {@code null} si se puede probar el PIN
     */
    public Bloqueo bloqueoVigente(String telefonoLocal, Origen origen) {
        Instant ahora = clock.instant();
        EstadoOrigen estado = origenes.get(claveOrigen(telefonoLocal, origen));
        if (estado != null) {
            synchronized (estado) {
                if (estado.bloqueadoHasta != null && ahora.isBefore(estado.bloqueadoHasta)) {
                    return new Bloqueo(Motivo.ORIGEN, Duration.between(ahora, estado.bloqueadoHasta));
                }
            }
        }
        EstadoCarril carril = carriles.get(claveCarril(telefonoLocal, origen));
        if (carril != null) {
            synchronized (carril) {
                if (carril.frenadoHasta != null && ahora.isBefore(carril.frenadoHasta)) {
                    return new Bloqueo(Motivo.LOCAL, Duration.between(ahora, carril.frenadoHasta));
                }
            }
        }
        return null;
    }

    /** Anota un PIN incorrecto en el origen y en el carril del local. */
    public void registrarFallo(String telefonoLocal, Origen origen) {
        Instant ahora = clock.instant();
        limpiarSiHaceFalta(ahora);

        EstadoOrigen estado = origenes.computeIfAbsent(claveOrigen(telefonoLocal, origen), k -> new EstadoOrigen());
        synchronized (estado) {
            if (estado.bloqueadoHasta != null && !ahora.isBefore(estado.bloqueadoHasta)) {
                estado.bloqueadoHasta = null;
                estado.fallos.clear();
            }
            purgar(estado.fallos, ahora);
            estado.fallos.addLast(ahora);
            if (estado.fallos.size() >= maxIntentos) {
                estado.bloqueadoHasta = ahora.plus(bloqueo);
            }
        }

        Freno config = freno(origen);
        EstadoCarril carril = carriles.computeIfAbsent(claveCarril(telefonoLocal, origen), k -> new EstadoCarril());
        synchronized (carril) {
            if (carril.frenadoHasta != null && ahora.isBefore(carril.frenadoHasta)) {
                return; // ya frenado: no hace falta contar más
            }
            if (carril.ultimoFreno != null && !ahora.isBefore(carril.ultimoFreno.plus(calma))) {
                carril.nivel = 0;
            }
            purgar(carril.fallos, ahora);
            carril.fallos.addLast(ahora);
            if (carril.fallos.size() >= config.tope()) {
                carril.frenadoHasta = ahora.plus(espera(config, carril.nivel));
                carril.ultimoFreno = ahora;
                carril.nivel++;
                carril.fallos.clear();
            }
        }
    }

    /** Un ingreso correcto limpia los fallos de ese origen (no los del carril del local). */
    public void registrarExito(String telefonoLocal, Origen origen) {
        origenes.remove(claveOrigen(telefonoLocal, origen));
    }

    /** Borra todo el estado (para tests). */
    void reiniciar() {
        origenes.clear();
        carriles.clear();
    }

    /** Espera del freno en el nivel dado: la inicial duplicada {@code nivel} veces, con tope. */
    static Duration espera(Freno config, int nivel) {
        Duration espera = config.esperaInicial();
        for (int i = 0; i < nivel && espera.compareTo(config.esperaMaxima()) < 0; i++) {
            espera = espera.multipliedBy(2);
        }
        return espera.compareTo(config.esperaMaxima()) > 0 ? config.esperaMaxima() : espera;
    }

    private void purgar(Deque<Instant> fallos, Instant ahora) {
        Instant limite = ahora.minus(ventana);
        while (!fallos.isEmpty() && fallos.peekFirst().isBefore(limite)) {
            fallos.pollFirst();
        }
    }

    /** Evita que un barrido con muchas IP haga crecer los mapas sin límite. */
    private void limpiarSiHaceFalta(Instant ahora) {
        if (origenes.size() > LIMPIAR_DESDE) {
            Instant limite = ahora.minus(ventana);
            origenes.entrySet().removeIf(e -> {
                EstadoOrigen s = e.getValue();
                synchronized (s) {
                    boolean bloqueado = s.bloqueadoHasta != null && ahora.isBefore(s.bloqueadoHasta);
                    return !bloqueado && (s.fallos.isEmpty() || s.fallos.peekLast().isBefore(limite));
                }
            });
        }
        if (carriles.size() > LIMPIAR_DESDE) {
            carriles.entrySet().removeIf(e -> {
                EstadoCarril c = e.getValue();
                synchronized (c) {
                    boolean frenado = c.frenadoHasta != null && ahora.isBefore(c.frenadoHasta);
                    boolean enCalma = c.ultimoFreno == null || !ahora.isBefore(c.ultimoFreno.plus(calma));
                    return !frenado && enCalma && (c.fallos.isEmpty() || c.fallos.peekLast().isBefore(ahora.minus(ventana)));
                }
            });
        }
    }
}
